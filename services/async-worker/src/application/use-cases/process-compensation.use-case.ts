import type { ReservedCompensation } from '../../domain/entities/compensation';
import { ERROR_CODES } from '../../domain/entities/dlq-event';
import type { PurchaseRecord, PurchaseRequest, PurchaseResult } from '../../domain/entities/purchase';
import { describeError } from '../../domain/error-detail';
import { calculateKgCo2, meetsMinimumPurchase } from '../../domain/offset-calculator';
import { type ProcessingStep, resolveProcessingStep } from '../../domain/processing-step';
import {
  hasAttemptsLeft,
  MAX_ATTEMPTS_PER_STEP,
  PURCHASE_SETTLE_MS,
  retryDelayMs,
} from '../../domain/retry-policy';
import type { CarbonOffsetProvider } from '../ports/carbon-offset-provider';
import type { Clock } from '../ports/clock';
import type { CompensationRepository } from '../ports/compensation.repository';
import { ExternalServiceError } from '../ports/external-service.error';
import type { FxRateProvider } from '../ports/fx-rate-provider';
import type { Logger } from '../ports/logger';
import type { Mailer } from '../ports/mailer';
import { buildCertificateEmail } from '../templates/certificate-email';

/**
 * Certificate and email only start within this time, so that a request that spent a
 * minute buying still ends before its 120 s limit. The next sweep does the rest.
 */
const LATEST_STEP_START_MS = 75_000;

export type ProcessOutcome =
  | 'COMPLETED'
  /** Work remains and the sweep will pick it up. */
  | 'RESCHEDULED'
  | 'FAILED'
  /** Busy, waiting for its next attempt, or already finished. */
  | 'SKIPPED'
  | 'NOT_FOUND';

type StepResult =
  | { readonly kind: 'ADVANCED'; readonly order: ReservedCompensation }
  | { readonly kind: 'STOPPED'; readonly outcome: ProcessOutcome };

interface Failure {
  readonly step: ProcessingStep;
  readonly attempt: number;
  readonly errorCode: string;
  readonly detail: string;
  /** True only when it is certain that nothing was bought. */
  readonly clearPurchaseMark?: boolean;
}

export interface ProcessCompensationDeps {
  readonly repository: CompensationRepository;
  readonly offsetProvider: CarbonOffsetProvider;
  readonly mailer: Mailer;
  readonly fxRateProvider: FxRateProvider;
  readonly clock: Clock;
  readonly random: () => number;
  readonly logger: Logger;
  /** STA test inbox: the only address this service ever hands to a third party. */
  readonly emailRedirectTo: string;
}

function stopped(outcome: ProcessOutcome): StepResult {
  return { kind: 'STOPPED', outcome };
}

export class ProcessCompensationUseCase {
  private readonly deps: ProcessCompensationDeps;

  public constructor(deps: ProcessCompensationDeps) {
    this.deps = deps;
  }

  public async execute(compensationId: string): Promise<ProcessOutcome> {
    const order = await this.deps.repository.claimById(compensationId);
    if (order === null) {
      return (await this.deps.repository.exists(compensationId)) ? 'SKIPPED' : 'NOT_FOUND';
    }
    return this.processReserved(order);
  }

  /** Runs every step the order still needs, resuming from the data already stored. */
  public async processReserved(reserved: ReservedCompensation): Promise<ProcessOutcome> {
    if (reserved.isTest) {
      const kgCo2 = calculateKgCo2(reserved.bonosQuantity);
      await this.deps.repository.completeTestOrder(reserved, kgCo2);
      return 'COMPLETED';
    }

    const startedAt = this.deps.clock.now().getTime();
    let order = reserved;
    for (;;) {
      const step = resolveProcessingStep(order);
      if (step === 'FINISHED') {
        this.deps.logger.info({ compensation_id: order.id }, 'Compensation completed');
        return 'COMPLETED';
      }

      const elapsed = this.deps.clock.now().getTime() - startedAt;
      if (elapsed > LATEST_STEP_START_MS) {
        await this.deps.repository.release(order);
        return 'RESCHEDULED';
      }

      const result = await this.runStep(step, order);
      if (result.kind === 'STOPPED') {
        return result.outcome;
      }
      order = result.order;
    }
  }

  private async runStep(
    step: Exclude<ProcessingStep, 'FINISHED'>,
    order: ReservedCompensation,
  ): Promise<StepResult> {
    if (step === 'UNCERTAIN_PURCHASE') {
      const remainingMs = this.remainingSettleMs(order);
      if (remainingMs > 0) {
        await this.deps.repository.postpone(order, remainingMs);
        return stopped('RESCHEDULED');
      }
    }

    const attempt = await this.deps.repository.beginAttempt(order);
    if (attempt === null) {
      return stopped('SKIPPED');
    }
    // Every attempt was spent but none reported a result: the process died in all of them.
    if (attempt > MAX_ATTEMPTS_PER_STEP) {
      return this.sendToContingency(order, {
        step,
        attempt: MAX_ATTEMPTS_PER_STEP,
        errorCode:
          step === 'UNCERTAIN_PURCHASE'
            ? ERROR_CODES.PURCHASE_OUTCOME_UNKNOWN
            : ERROR_CODES.PROCESSING_INTERRUPTED,
        detail: 'The worker stopped before finishing its last attempt',
      });
    }

    switch (step) {
      case 'PURCHASE':
        return this.buy(order, attempt);
      case 'UNCERTAIN_PURCHASE':
        return this.checkUncertainPurchase(order, attempt);
      case 'CERTIFICATE':
        return this.fetchCertificate(order, attempt);
      case 'EMAIL':
        return this.sendEmail(order, attempt);
    }
  }

  // --------------------------------------------------------------------------
  // Purchase and debit
  // --------------------------------------------------------------------------

  private async buy(order: ReservedCompensation, attempt: number): Promise<StepResult> {
    const { repository, fxRateProvider } = this.deps;
    const step = 'PURCHASE';
    const kgCo2 = calculateKgCo2(order.bonosQuantity);

    if (!meetsMinimumPurchase(kgCo2, order.project.minPurchaseKgCo2)) {
      return this.sendToContingency(order, {
        step,
        attempt,
        errorCode: ERROR_CODES.BELOW_MIN_PURCHASE,
        detail: `${kgCo2} kg is below the project minimum of ${order.project.minPurchaseKgCo2} kg`,
      });
    }

    // Fetched before buying: a missing rate must not leave a purchase half recorded.
    const fxRate = await fxRateProvider.getCopPerUsd();
    if (fxRate === null) {
      return this.retryOrFail(order, {
        step,
        attempt,
        errorCode: ERROR_CODES.FX_RATE_UNAVAILABLE,
        detail: 'No TRM from the last 5 days is available',
      });
    }

    if (!(await repository.markPurchaseRequested(order, kgCo2, fxRate))) {
      return stopped('SKIPPED');
    }

    const result = await this.requestPurchase(this.buildPurchaseRequest(order, kgCo2));
    switch (result.kind) {
      case 'PURCHASED':
        return this.recordPurchase(order, result.purchase, kgCo2, fxRate);
      case 'NOT_PURCHASED': {
        const failure = { ...result, step, attempt, clearPurchaseMark: true } as const;
        return result.retryable
          ? this.retryOrFail(order, failure)
          : this.sendToContingency(order, failure);
      }
      case 'UNKNOWN':
        return this.handleUnknownPurchase(order, attempt, result);
    }
  }

  /** An unexpected exception says nothing about the purchase, so it counts as uncertain. */
  private async requestPurchase(request: PurchaseRequest): Promise<PurchaseResult> {
    try {
      return await this.deps.offsetProvider.purchase(request);
    } catch (error: unknown) {
      return {
        kind: 'UNKNOWN',
        errorCode: ERROR_CODES.CLIMATETRADE_INVALID_RESPONSE,
        detail: describeError(error),
      };
    }
  }

  private async handleUnknownPurchase(
    order: ReservedCompensation,
    attempt: number,
    result: Extract<PurchaseResult, { kind: 'UNKNOWN' }>,
  ): Promise<StepResult> {
    const failure: Failure = {
      step: 'UNCERTAIN_PURCHASE',
      attempt,
      errorCode: ERROR_CODES.PURCHASE_OUTCOME_UNKNOWN,
      detail: `${result.errorCode}: ${result.detail}`,
    };
    return this.retryOrFail(order, failure, PURCHASE_SETTLE_MS);
  }

  /** Law II: never buys again before confirming that the earlier purchase does not exist. */
  private async checkUncertainPurchase(
    order: ReservedCompensation,
    attempt: number,
  ): Promise<StepResult> {
    const { offsetProvider, repository } = this.deps;
    const step = 'UNCERTAIN_PURCHASE';
    const kgCo2 = calculateKgCo2(order.bonosQuantity);
    const requestedAt = order.purchaseRequestedAt ?? this.deps.clock.now();

    let lookup;
    try {
      lookup = await offsetProvider.findPurchase(
        this.buildPurchaseRequest(order, kgCo2),
        requestedAt,
      );
    } catch (error: unknown) {
      return this.retryOrFail(order, {
        step,
        attempt,
        errorCode: ERROR_CODES.PURCHASE_OUTCOME_UNKNOWN,
        detail: `Lookup failed: ${this.describeFailure(error)}`,
      });
    }

    switch (lookup.kind) {
      case 'FOUND':
        return this.recordPurchase(order, lookup.purchase, kgCo2, order.fxRate);
      case 'UNSUPPORTED':
        return this.sendToContingency(order, {
          step,
          attempt,
          errorCode: ERROR_CODES.PURCHASE_OUTCOME_UNKNOWN,
          detail: 'ClimateTrade could not confirm whether the purchase exists: review it by hand',
        });
      case 'NOT_FOUND':
        if (!(await repository.clearPurchaseMark(order))) {
          return stopped('SKIPPED');
        }
        return this.buy({ ...order, purchaseRequestedAt: null, fxRate: null }, attempt);
    }
  }

  private async recordPurchase(
    order: ReservedCompensation,
    purchase: PurchaseRecord,
    kgCo2: number,
    fxRate: number | null,
  ): Promise<StepResult> {
    try {
      await this.deps.repository.recordPurchase({
        compensationId: order.id,
        purchase,
        kgCo2,
        fxRate,
      });
    } catch (error: unknown) {
      // The purchase exists but was not stored. Its data goes to the log so that an
      // operator can register it with `reprocess --outcome purchased`.
      this.deps.logger.error(
        {
          alert: true,
          compensation_id: order.id,
          climatetrade_tx_id: purchase.txId,
          cost_amount: purchase.costAmount,
          cost_currency: purchase.costCurrency,
          certificate_url: purchase.certificateUrl,
          reason: describeError(error),
        },
        'Purchase made but not recorded',
      );
      throw error;
    }

    this.deps.logger.info(
      { compensation_id: order.id, climatetrade_tx_id: purchase.txId, kg_co2: kgCo2 },
      'Purchase and debit recorded',
    );
    return {
      kind: 'ADVANCED',
      order: {
        ...order,
        status: 'COMPLETED',
        climatetradeTxId: purchase.txId,
        certificateUrl: purchase.certificateUrl,
        kgCo2Offset: kgCo2,
        fxRate,
      },
    };
  }

  private buildPurchaseRequest(order: ReservedCompensation, kgCo2: number): PurchaseRequest {
    return {
      reference: order.id,
      projectId: order.project.climatetradeProjectId,
      vintageYear: order.project.vintageYear,
      kgCo2,
      certificateLanguage: order.certificateLanguage,
      customer: {
        firstName: order.customerFirstName,
        lastName: order.customerLastName,
        email: this.deps.emailRedirectTo,
      },
    };
  }

  private remainingSettleMs(order: ReservedCompensation): number {
    if (order.purchaseRequestedAt === null) {
      return 0;
    }
    const elapsed = this.deps.clock.now().getTime() - order.purchaseRequestedAt.getTime();
    return PURCHASE_SETTLE_MS - elapsed;
  }

  // --------------------------------------------------------------------------
  // Certificate and email: never touch the purchase or the debit
  // --------------------------------------------------------------------------

  private async fetchCertificate(
    order: ReservedCompensation,
    attempt: number,
  ): Promise<StepResult> {
    const step = 'CERTIFICATE';
    let certificateUrl: string | null;
    try {
      certificateUrl = await this.deps.offsetProvider.fetchCertificateUrl(
        order.climatetradeTxId ?? '',
      );
    } catch (error: unknown) {
      return this.retryOrFail(order, { step, attempt, ...this.toFailure(error) });
    }

    if (certificateUrl === null) {
      return this.retryOrFail(order, {
        step,
        attempt,
        errorCode: ERROR_CODES.CERTIFICATE_NOT_AVAILABLE,
        detail: 'The purchase is recorded but its certificate is not ready',
      });
    }
    if (!(await this.deps.repository.recordCertificate(order, certificateUrl))) {
      return stopped('SKIPPED');
    }
    return { kind: 'ADVANCED', order: { ...order, certificateUrl } };
  }

  private async sendEmail(order: ReservedCompensation, attempt: number): Promise<StepResult> {
    const { mailer, repository, emailRedirectTo } = this.deps;
    const step = 'EMAIL';

    try {
      // An earlier attempt may have delivered the email without us getting the answer.
      const alreadySent =
        attempt === 1 ? null : await mailer.findSentMessageId(order.id, emailRedirectTo);
      if (alreadySent !== null) {
        await repository.recordEmailSent(order.id, alreadySent);
        return { kind: 'ADVANCED', order: { ...order, emailStatus: 'SENT' } };
      }
    } catch (error: unknown) {
      return this.retryOrFail(order, { step, attempt, ...this.toFailure(error) });
    }

    const result = await mailer.send({
      reference: order.id,
      to: emailRedirectTo,
      ...buildCertificateEmail({
        customerFirstName: order.customerFirstName,
        customerLastName: order.customerLastName,
        kgCo2: order.kgCo2Offset ?? calculateKgCo2(order.bonosQuantity),
        certificateUrl: order.certificateUrl ?? '',
        language: order.certificateLanguage,
      }),
    });

    if (result.kind === 'SENT') {
      await repository.recordEmailSent(order.id, result.messageId);
      return { kind: 'ADVANCED', order: { ...order, emailStatus: 'SENT' } };
    }
    const failure = { ...result, step, attempt } as const;
    return result.retryable
      ? this.retryOrFail(order, failure)
      : this.sendToContingency(order, failure);
  }

  // --------------------------------------------------------------------------
  // Failures
  // --------------------------------------------------------------------------

  private async retryOrFail(
    order: ReservedCompensation,
    failure: Failure,
    minDelayMs = 0,
  ): Promise<StepResult> {
    if (!hasAttemptsLeft(failure.attempt)) {
      return this.sendToContingency(order, failure);
    }

    const delayMs = Math.max(retryDelayMs(failure.attempt, this.deps.random), minDelayMs);
    await this.deps.repository.scheduleRetry(order, {
      delayMs,
      lastError: `${failure.errorCode}: ${failure.detail}`,
      clearPurchaseMark: failure.clearPurchaseMark ?? false,
    });
    this.deps.logger.warn(
      { ...this.failureFields(order, failure), retry_in_ms: delayMs },
      'Step failed, retry scheduled',
    );
    return stopped('RESCHEDULED');
  }

  private async sendToContingency(
    order: ReservedCompensation,
    failure: Failure,
  ): Promise<StepResult> {
    await this.deps.repository.sendToContingency(order, {
      step: failure.step,
      errorCode: failure.errorCode,
      detail: failure.detail,
      attempts: failure.attempt,
      clearPurchaseMark: failure.clearPurchaseMark ?? false,
    });
    this.deps.logger.error(this.failureFields(order, failure), 'Compensation sent to contingency');
    return stopped('FAILED');
  }

  /** The detail is stored in the database but not logged: it comes from third parties. */
  private failureFields(
    order: ReservedCompensation,
    failure: Failure,
  ): Readonly<Record<string, unknown>> {
    const isCredentialProblem = /_HTTP_40[13]$/.test(failure.errorCode);
    return {
      compensation_id: order.id,
      step: failure.step,
      attempt: failure.attempt,
      error_code: failure.errorCode,
      ...(isCredentialProblem ? { alert: true } : {}),
    };
  }

  private toFailure(error: unknown): Pick<Failure, 'errorCode' | 'detail'> {
    // Anything else is a bug or a database failure, not an answer from a third party.
    if (!(error instanceof ExternalServiceError)) {
      throw error;
    }
    return { errorCode: error.code, detail: describeError(error) };
  }

  private describeFailure(error: unknown): string {
    const { errorCode, detail } = this.toFailure(error);
    return `${errorCode}: ${detail}`;
  }
}
