import type {
  CompensationRepository,
  ContingencyInput,
  RecordPurchaseInput,
  ScheduleRetryInput,
} from '../../../src/application/ports/compensation.repository';
import type { Compensation, Reservation, ReservedCompensation } from '../../../src/domain/entities/compensation';
import { resolveProcessingStep } from '../../../src/domain/processing-step';
import type { FakeClock } from './fake-clock';

const RESERVATION_MS = 180_000;

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

export interface StoredOrder extends Mutable<Compensation> {
  stepAttempts: number;
  retryCount: number;
  nextAttemptAt: Date | null;
  lockedUntil: Date | null;
  reservationToken: string;
  lastError: string | null;
  brevoMessageId: string | null;
}

/** Same rules as PgCompensationRepository, driven by a fake clock. */
export class InMemoryCompensationRepository implements CompensationRepository {
  public readonly orders = new Map<string, StoredOrder>();
  public readonly debits: { readonly compensationId: string; readonly amountCop: number }[] = [];
  public readonly contingencies: (ContingencyInput & { readonly compensationId: string })[] = [];
  /** When set, recording a purchase fails with this error. */
  public recordPurchaseError: Error | null = null;
  private tokenCounter = 0;

  public constructor(private readonly clock: FakeClock) {}

  public add(order: Compensation): StoredOrder {
    const stored: StoredOrder = {
      ...order,
      stepAttempts: 0,
      retryCount: 0,
      nextAttemptAt: null,
      lockedUntil: null,
      reservationToken: '',
      lastError: null,
      brevoMessageId: null,
    };
    this.orders.set(order.id, stored);
    return stored;
  }

  public async exists(id: string): Promise<boolean> {
    return this.orders.has(id);
  }

  public async claimById(id: string): Promise<ReservedCompensation | null> {
    const order = this.orders.get(id);
    const now = this.clock.now();
    if (
      order === undefined ||
      (order.lockedUntil !== null && order.lockedUntil > now) ||
      (order.nextAttemptAt !== null && order.nextAttemptAt > now) ||
      resolveProcessingStep(order) === 'FINISHED'
    ) {
      return null;
    }
    this.tokenCounter += 1;
    order.reservationToken = `token-${this.tokenCounter}`;
    order.lockedUntil = new Date(now.getTime() + RESERVATION_MS);
    order.status = order.status === 'PENDING' ? 'PROCESSING' : order.status;
    return { ...order };
  }

  public async claimDue(limit: number): Promise<readonly ReservedCompensation[]> {
    const claimed: ReservedCompensation[] = [];
    for (const id of this.orders.keys()) {
      const order = claimed.length < limit ? await this.claimById(id) : null;
      if (order !== null) {
        claimed.push(order);
      }
    }
    return claimed;
  }

  public async release(reservation: Reservation): Promise<void> {
    this.update(reservation, (order) => {
      order.lockedUntil = null;
    });
  }

  public async postpone(reservation: Reservation, delayMs: number): Promise<void> {
    this.update(reservation, (order) => {
      order.lockedUntil = null;
      order.nextAttemptAt = this.after(delayMs);
    });
  }

  public async beginAttempt(reservation: Reservation): Promise<number | null> {
    const updated = this.update(reservation, (order) => {
      order.stepAttempts += 1;
    });
    return updated ? this.get(reservation.id).stepAttempts : null;
  }

  public async completeTestOrder(reservation: Reservation, kgCo2: number): Promise<void> {
    this.update(reservation, (order) => {
      order.status = 'COMPLETED';
      order.kgCo2Offset = kgCo2;
      order.lockedUntil = null;
    });
  }

  public async markPurchaseRequested(
    reservation: Reservation,
    kgCo2: number,
    fxRate: number,
  ): Promise<boolean> {
    return this.update(reservation, (order) => {
      order.purchaseRequestedAt = this.clock.now();
      order.kgCo2Offset = kgCo2;
      order.fxRate = fxRate;
    });
  }

  public async clearPurchaseMark(reservation: Reservation): Promise<boolean> {
    return this.update(reservation, (order) => {
      this.clearMark(order);
    });
  }

  public async recordPurchase(input: RecordPurchaseInput): Promise<void> {
    if (this.recordPurchaseError !== null) {
      throw this.recordPurchaseError;
    }
    const order = this.get(input.compensationId);
    if (order.climatetradeTxId !== null) {
      throw new Error('Purchase already recorded');
    }
    order.status = 'COMPLETED';
    order.climatetradeTxId = input.purchase.txId;
    order.certificateUrl = input.purchase.certificateUrl;
    order.kgCo2Offset = input.kgCo2;
    order.fxRate = input.fxRate;
    order.stepAttempts = 0;
    if (order.costMerchantCop > 0) {
      this.debits.push({ compensationId: order.id, amountCop: order.costMerchantCop });
    }
  }

  public async recordCertificate(reservation: Reservation, url: string): Promise<boolean> {
    return this.update(reservation, (order) => {
      order.certificateUrl = url;
      order.stepAttempts = 0;
    });
  }

  public async recordEmailSent(id: string, messageId: string | null): Promise<void> {
    const order = this.get(id);
    order.emailStatus = 'SENT';
    order.brevoMessageId = messageId;
    order.lockedUntil = null;
  }

  public async scheduleRetry(reservation: Reservation, input: ScheduleRetryInput): Promise<void> {
    this.update(reservation, (order) => {
      order.nextAttemptAt = this.after(input.delayMs);
      order.lastError = input.lastError;
      order.retryCount += 1;
      order.lockedUntil = null;
      if (input.clearPurchaseMark) {
        this.clearMark(order);
      }
    });
  }

  public async sendToContingency(reservation: Reservation, input: ContingencyInput): Promise<void> {
    this.update(reservation, (order) => {
      if (input.step === 'PURCHASE' || input.step === 'UNCERTAIN_PURCHASE') {
        order.status = 'FAILED';
      } else {
        order.emailStatus = 'FAILED';
      }
      order.lockedUntil = null;
      order.nextAttemptAt = null;
      if (input.clearPurchaseMark) {
        this.clearMark(order);
      }
      this.contingencies.push({ ...input, compensationId: order.id });
    });
  }

  public get(id: string): StoredOrder {
    const order = this.orders.get(id);
    if (order === undefined) {
      throw new Error(`Unknown order ${id}`);
    }
    return order;
  }

  private clearMark(order: StoredOrder): void {
    order.purchaseRequestedAt = null;
    order.kgCo2Offset = null;
    order.fxRate = null;
  }

  private after(delayMs: number): Date {
    return new Date(this.clock.now().getTime() + delayMs);
  }

  private update(reservation: Reservation, change: (order: StoredOrder) => void): boolean {
    const order = this.orders.get(reservation.id);
    if (
      order === undefined ||
      order.lockedUntil === null ||
      order.reservationToken !== reservation.reservationToken
    ) {
      return false;
    }
    change(order);
    return true;
  }
}
