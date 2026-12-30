import type { Compensation } from '../../domain/entities/compensation';
import { resolveProcessingStep } from '../../domain/processing-step';
import type { DlqEventRepository, UncertainPurchaseOutcome } from '../ports/dlq-event.repository';

export type ReprocessRejection =
  | 'OPERATOR_NOT_AUTHORIZED'
  | 'EVENT_NOT_FOUND'
  | 'ALREADY_RESOLVED'
  | 'EVENT_WITHOUT_ORDER'
  | 'NOT_IN_CONTINGENCY'
  | 'OUTCOME_REQUIRED'
  | 'OUTCOME_NOT_EXPECTED'
  | 'PURCHASE_ALREADY_USED';

/** The console shows the message as is. The panel uses the code and has its own texts. */
export class ReprocessRejectedError extends Error {
  public constructor(
    public readonly code: ReprocessRejection,
    message: string,
  ) {
    super(message);
    this.name = 'ReprocessRejectedError';
  }
}

export interface ReprocessDlqEventInput {
  readonly dlqEventId: string;
  readonly operatorEmail: string;
  readonly outcome: UncertainPurchaseOutcome | null;
}

export interface ReprocessDlqEventResult {
  readonly compensationId: string;
  readonly externalOrderId: string;
}

function hasUncertainPurchase(order: Compensation): boolean {
  return order.purchaseRequestedAt !== null && order.climatetradeTxId === null;
}

/** Returns an order to the worker, which resumes it from the step that failed. */
export class ReprocessDlqEventUseCase {
  private readonly dlqEvents: DlqEventRepository;

  public constructor(dlqEvents: DlqEventRepository) {
    this.dlqEvents = dlqEvents;
  }

  public async execute(input: ReprocessDlqEventInput): Promise<ReprocessDlqEventResult> {
    const operatorId = await this.dlqEvents.findAuthorizedOperatorId(input.operatorEmail);
    if (operatorId === null) {
      throw new ReprocessRejectedError(
        'OPERATOR_NOT_AUTHORIZED',
        'El operador no existe, está inactivo o no tiene rol SUPERADMIN o STA_OPERATOR.',
      );
    }

    const event = await this.dlqEvents.findEvent(input.dlqEventId);
    if (event === null) {
      throw new ReprocessRejectedError('EVENT_NOT_FOUND', 'El evento de contingencia no existe.');
    }
    if (event.isResolved) {
      throw new ReprocessRejectedError(
        'ALREADY_RESOLVED',
        'El evento ya está resuelto. No se hizo ningún cambio.',
      );
    }

    const order =
      event.compensationId === null
        ? null
        : await this.dlqEvents.findCompensation(event.compensationId);
    if (order === null) {
      throw new ReprocessRejectedError(
        'EVENT_WITHOUT_ORDER',
        `El evento ${event.errorCode} no corresponde a ninguna orden: no hay nada que reprocesar.`,
      );
    }
    this.assertInContingency(order);
    this.assertOutcome(order, input.outcome);
    await this.assertUnusedPurchase(input.outcome);

    const reopened = await this.dlqEvents.reopen({
      dlqEventId: event.id,
      operatorId,
      compensationId: order.id,
      outcome: input.outcome,
    });
    if (!reopened) {
      throw new ReprocessRejectedError(
        'ALREADY_RESOLVED',
        'Otra persona resolvió el evento antes. No se hizo ningún cambio.',
      );
    }
    return { compensationId: order.id, externalOrderId: order.externalOrderId };
  }

  private assertInContingency(order: Compensation): void {
    const isFailed = order.status === 'FAILED' || order.emailStatus === 'FAILED';
    if (!isFailed || resolveProcessingStep(order) !== 'FINISHED') {
      throw new ReprocessRejectedError(
        'NOT_IN_CONTINGENCY',
        'La orden ya no está en contingencia. No se hizo ningún cambio.',
      );
    }
  }

  private assertOutcome(order: Compensation, outcome: UncertainPurchaseOutcome | null): void {
    if (hasUncertainPurchase(order) && outcome === null) {
      throw new ReprocessRejectedError(
        'OUTCOME_REQUIRED',
        'No se sabe si esta orden se compró. Revísala en ClimateTrade y repite el comando con ' +
          '--outcome purchased o --outcome not-purchased.',
      );
    }
    if (!hasUncertainPurchase(order) && outcome !== null) {
      throw new ReprocessRejectedError(
        'OUTCOME_NOT_EXPECTED',
        'Esta orden no tiene una compra incierta: repite el comando sin --outcome.',
      );
    }
  }

  /** Purchases look alike in ClimateTrade: a reference copied from another order charges for nothing. */
  private async assertUnusedPurchase(outcome: UncertainPurchaseOutcome | null): Promise<void> {
    if (outcome?.kind === 'PURCHASED' && (await this.dlqEvents.isPurchaseRecorded(outcome.purchase.txId))) {
      throw new ReprocessRejectedError(
        'PURCHASE_ALREADY_USED',
        'Esa referencia de compra ya pertenece a otra orden. Revísala en ClimateTrade.',
      );
    }
  }
}
