import type { Compensation } from '../../domain/entities/compensation';
import { resolveProcessingStep } from '../../domain/processing-step';
import type { DlqEventRepository, UncertainPurchaseOutcome } from '../ports/dlq-event.repository';

/** The message is shown to the operator as is. */
export class ReprocessRejectedError extends Error {
  public constructor(message: string) {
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
        'El operador no existe, está inactivo o no tiene rol SUPERADMIN o STA_OPERATOR.',
      );
    }

    const event = await this.dlqEvents.findEvent(input.dlqEventId);
    if (event === null) {
      throw new ReprocessRejectedError('El evento de contingencia no existe.');
    }
    if (event.isResolved) {
      throw new ReprocessRejectedError('El evento ya está resuelto. No se hizo ningún cambio.');
    }

    const order =
      event.compensationId === null
        ? null
        : await this.dlqEvents.findCompensation(event.compensationId);
    if (order === null) {
      throw new ReprocessRejectedError(
        `El evento ${event.errorCode} no corresponde a ninguna orden: no hay nada que reprocesar.`,
      );
    }
    this.assertInContingency(order);
    this.assertOutcome(order, input.outcome);

    const reopened = await this.dlqEvents.reopen({
      dlqEventId: event.id,
      operatorId,
      compensationId: order.id,
      outcome: input.outcome,
    });
    if (!reopened) {
      throw new ReprocessRejectedError('Otra persona resolvió el evento antes. No se hizo ningún cambio.');
    }
    return { compensationId: order.id, externalOrderId: order.externalOrderId };
  }

  private assertInContingency(order: Compensation): void {
    const isFailed = order.status === 'FAILED' || order.emailStatus === 'FAILED';
    if (!isFailed || resolveProcessingStep(order) !== 'FINISHED') {
      throw new ReprocessRejectedError('La orden ya no está en contingencia. No se hizo ningún cambio.');
    }
  }

  private assertOutcome(order: Compensation, outcome: UncertainPurchaseOutcome | null): void {
    if (hasUncertainPurchase(order) && outcome === null) {
      throw new ReprocessRejectedError(
        'No se sabe si esta orden se compró. Revísala en ClimateTrade y repite el comando con ' +
          '--outcome purchased o --outcome not-purchased.',
      );
    }
    if (!hasUncertainPurchase(order) && outcome !== null) {
      throw new ReprocessRejectedError(
        'Esta orden no tiene una compra incierta: repite el comando sin --outcome.',
      );
    }
  }
}
