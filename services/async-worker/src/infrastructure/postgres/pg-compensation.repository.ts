import type { Pool } from 'pg';

import type {
  CompensationRepository,
  ContingencyInput,
  RecordPurchaseInput,
  ScheduleRetryInput,
} from '../../application/ports/compensation.repository';
import type { Reservation, ReservedCompensation } from '../../domain/entities/compensation';
import {
  COMPENSATION_COLUMNS,
  mapReservedRow,
  type ReservedCompensationRow,
} from './compensation-row';
import { runInTransaction } from './pool';
import { recordPurchaseAndDebit } from './record-purchase';

/** Longer than the longest request (120 s), so two processes can never hold the same order. */
const RESERVATION_INTERVAL = "INTERVAL '3 minutes'";

/** Head start given to the Pub/Sub notice before the sweep takes a new order. */
const NEW_ORDER_GRACE_INTERVAL = "INTERVAL '60 seconds'";

/** Must match the predicate of idx_compensations_worker_due. */
const HAS_PENDING_WORK = `(
  status IN ('PENDING', 'PROCESSING')
  OR (status = 'COMPLETED' AND email_status = 'PENDING' AND is_test = false)
)`;

const IS_AVAILABLE = `
  (locked_until IS NULL OR locked_until < clock_timestamp())
  AND (next_attempt_at IS NULL OR next_attempt_at <= clock_timestamp())
  AND ${HAS_PENDING_WORK}
`;

const RESERVE = `
  SET locked_until = clock_timestamp() + ${RESERVATION_INTERVAL},
      status = CASE WHEN status = 'PENDING' THEN 'PROCESSING'::compensation_status ELSE status END
`;

const SELECT_RESERVED = `
  SELECT ${COMPENSATION_COLUMNS}, c.locked_until::text AS reservation_token
  FROM reserved c
  INNER JOIN projects p ON p.id = c.project_id
`;

const HOLDS_RESERVATION = 'id = $1 AND locked_until = $2::timestamptz';

const MILLISECOND = "INTERVAL '1 millisecond'";

export class PgCompensationRepository implements CompensationRepository {
  private readonly pool: Pool;

  public constructor(pool: Pool) {
    this.pool = pool;
  }

  public async exists(compensationId: string): Promise<boolean> {
    const result = await this.pool.query('SELECT 1 FROM compensations WHERE id = $1', [
      compensationId,
    ]);
    return result.rows.length > 0;
  }

  public async claimById(compensationId: string): Promise<ReservedCompensation | null> {
    const result = await this.pool.query<ReservedCompensationRow>(
      `
        WITH reserved AS (
          UPDATE compensations ${RESERVE}
          WHERE id = $1 AND ${IS_AVAILABLE}
          RETURNING *
        )
        ${SELECT_RESERVED}
      `,
      [compensationId],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapReservedRow(row);
  }

  public async claimDue(limit: number): Promise<readonly ReservedCompensation[]> {
    const result = await this.pool.query<ReservedCompensationRow>(
      `
        WITH due AS MATERIALIZED (
          SELECT id
          FROM compensations
          WHERE ${IS_AVAILABLE}
            AND (
              status <> 'PENDING'
              OR created_at < clock_timestamp() - ${NEW_ORDER_GRACE_INTERVAL}
            )
          ORDER BY next_attempt_at, created_at
          LIMIT $1
          FOR UPDATE SKIP LOCKED
        ),
        reserved AS (
          UPDATE compensations ${RESERVE}
          WHERE id IN (SELECT id FROM due)
          RETURNING *
        )
        ${SELECT_RESERVED}
      `,
      [limit],
    );
    return result.rows.map(mapReservedRow);
  }

  public async release(reservation: Reservation): Promise<void> {
    await this.updateReserved(reservation, 'locked_until = NULL');
  }

  public async postpone(reservation: Reservation, delayMs: number): Promise<void> {
    await this.updateReserved(
      reservation,
      `locked_until = NULL, next_attempt_at = clock_timestamp() + $3 * ${MILLISECOND}`,
      [delayMs],
    );
  }

  public async beginAttempt(reservation: Reservation): Promise<number | null> {
    const result = await this.pool.query<{ step_attempts: number }>(
      `
        UPDATE compensations
        SET step_attempts = step_attempts + 1
        WHERE ${HOLDS_RESERVATION}
        RETURNING step_attempts
      `,
      [reservation.id, reservation.reservationToken],
    );
    return result.rows[0]?.step_attempts ?? null;
  }

  public async completeTestOrder(reservation: Reservation, kgCo2: number): Promise<void> {
    await this.updateReserved(
      reservation,
      `status = 'COMPLETED', kg_co2_offset = $3, locked_until = NULL,
       next_attempt_at = NULL, last_error = NULL`,
      [kgCo2],
    );
  }

  public async markPurchaseRequested(
    reservation: Reservation,
    kgCo2: number,
    fxRate: number,
  ): Promise<boolean> {
    return this.updateReserved(
      reservation,
      'purchase_requested_at = clock_timestamp(), kg_co2_offset = $3, fx_rate = $4',
      [kgCo2, fxRate],
    );
  }

  public async clearPurchaseMark(reservation: Reservation): Promise<boolean> {
    return this.updateReserved(
      reservation,
      'purchase_requested_at = NULL, kg_co2_offset = NULL, fx_rate = NULL',
    );
  }

  public async recordPurchase(input: RecordPurchaseInput): Promise<void> {
    await runInTransaction(this.pool, (client) => recordPurchaseAndDebit(client, input));
  }

  public async recordCertificate(
    reservation: Reservation,
    certificateUrl: string,
  ): Promise<boolean> {
    return this.updateReserved(
      reservation,
      'certificate_url = $3, step_attempts = 0, last_error = NULL',
      [certificateUrl],
    );
  }

  // The email already left, so it is recorded even if the reservation expired meanwhile.
  public async recordEmailSent(compensationId: string, messageId: string | null): Promise<void> {
    await this.pool.query(
      `
        UPDATE compensations
        SET email_status = 'SENT',
            brevo_message_id = left($2, 100),
            step_attempts = 0,
            next_attempt_at = NULL,
            locked_until = NULL,
            last_error = NULL
        WHERE id = $1 AND email_status <> 'SENT'
      `,
      [compensationId, messageId],
    );
  }

  public async scheduleRetry(reservation: Reservation, input: ScheduleRetryInput): Promise<void> {
    await this.updateReserved(
      reservation,
      `
        next_attempt_at = clock_timestamp() + $3 * ${MILLISECOND},
        last_error = $4,
        retry_count = retry_count + 1,
        locked_until = NULL,
        purchase_requested_at = CASE WHEN $5 THEN NULL ELSE purchase_requested_at END,
        kg_co2_offset = CASE WHEN $5 THEN NULL ELSE kg_co2_offset END,
        fx_rate = CASE WHEN $5 THEN NULL ELSE fx_rate END
      `,
      [input.delayMs, input.lastError, input.clearPurchaseMark],
    );
  }

  public async sendToContingency(reservation: Reservation, input: ContingencyInput): Promise<void> {
    const failedBeforePurchase = input.step === 'PURCHASE' || input.step === 'UNCERTAIN_PURCHASE';
    // A single statement: the failure and its event are stored together or not at all.
    await this.pool.query(
      `
        WITH failed AS (
          UPDATE compensations
          SET status = CASE WHEN $3 THEN 'FAILED'::compensation_status ELSE status END,
              email_status = CASE WHEN $3 THEN email_status ELSE 'FAILED'::email_status END,
              purchase_requested_at = CASE WHEN $4 THEN NULL ELSE purchase_requested_at END,
              kg_co2_offset = CASE WHEN $4 THEN NULL ELSE kg_co2_offset END,
              fx_rate = CASE WHEN $4 THEN NULL ELSE fx_rate END,
              next_attempt_at = NULL,
              locked_until = NULL,
              last_error = $6::text || ': ' || $7::text
          WHERE ${HOLDS_RESERVATION}
          RETURNING id, merchant_id, external_order_id, request_payload
        )
        INSERT INTO dlq_events (
          merchant_id, order_id, payload_raw, error_code, error_stack, retry_count
        )
        SELECT
          merchant_id,
          external_order_id,
          jsonb_build_object('compensation_id', id, 'step', $5::text, 'request', request_payload),
          $6::text,
          $7::text,
          $8
        FROM failed
      `,
      [
        reservation.id,
        reservation.reservationToken,
        failedBeforePurchase,
        input.clearPurchaseMark,
        input.step,
        input.errorCode,
        input.detail,
        input.attempts,
      ],
    );
  }

  /** `assignments` starts its own parameters at $3. Returns false when the reservation was lost. */
  private async updateReserved(
    reservation: Reservation,
    assignments: string,
    params: readonly unknown[] = [],
  ): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE compensations SET ${assignments} WHERE ${HOLDS_RESERVATION}`,
      [reservation.id, reservation.reservationToken, ...params],
    );
    return result.rowCount === 1;
  }
}
