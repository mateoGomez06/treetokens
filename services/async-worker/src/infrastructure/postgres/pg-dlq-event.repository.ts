import type { Pool, PoolClient } from 'pg';

import type {
  DlqEventRepository,
  InvalidNoticeInput,
  ReopenInput,
} from '../../application/ports/dlq-event.repository';
import type { Compensation } from '../../domain/entities/compensation';
import { type DlqEvent, ERROR_CODES } from '../../domain/entities/dlq-event';
import { calculateKgCo2 } from '../../domain/offset-calculator';
import { COMPENSATION_COLUMNS, type CompensationRow, mapCompensationRow } from './compensation-row';
import { runInTransaction } from './pool';
import { recordPurchaseAndDebit } from './record-purchase';

const MAX_RAW_BODY_LENGTH = 10_000;

interface DlqEventRow {
  readonly id: string;
  readonly error_code: string;
  readonly is_resolved: boolean;
  readonly compensation_id: string | null;
}

interface UncertainRow {
  readonly bonos_quantity: number;
  readonly fx_rate: string | null;
}

export class PgDlqEventRepository implements DlqEventRepository {
  private readonly pool: Pool;

  public constructor(pool: Pool) {
    this.pool = pool;
  }

  public async recordInvalidNotice(input: InvalidNoticeInput): Promise<void> {
    const payload = {
      message_id: input.messageId,
      raw_body: input.rawBody.slice(0, MAX_RAW_BODY_LENGTH),
    };
    await this.pool.query(
      `
        INSERT INTO dlq_events (payload_raw, error_code, error_stack)
        SELECT $1::jsonb, $2::text, $3
        WHERE $4::text IS NULL OR NOT EXISTS (
          SELECT 1 FROM dlq_events
          WHERE error_code = $2::text AND payload_raw->>'message_id' = $4::text
        )
      `,
      [JSON.stringify(payload), ERROR_CODES.INVALID_EVENT, input.reason, input.messageId],
    );
  }

  public async findEvent(dlqEventId: string): Promise<DlqEvent | null> {
    const result = await this.pool.query<DlqEventRow>(
      `
        SELECT id, error_code, is_resolved, payload_raw->>'compensation_id' AS compensation_id
        FROM dlq_events
        WHERE id = $1
      `,
      [dlqEventId],
    );
    const row = result.rows[0];
    return row === undefined
      ? null
      : {
          id: row.id,
          errorCode: row.error_code,
          isResolved: row.is_resolved,
          compensationId: row.compensation_id,
        };
  }

  public async findCompensation(compensationId: string): Promise<Compensation | null> {
    const result = await this.pool.query<CompensationRow>(
      `
        SELECT ${COMPENSATION_COLUMNS}
        FROM compensations c
        INNER JOIN projects p ON p.id = c.project_id
        WHERE c.id = $1
      `,
      [compensationId],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapCompensationRow(row);
  }

  public async isPurchaseRecorded(txId: string): Promise<boolean> {
    const result = await this.pool.query(
      'SELECT 1 FROM compensations WHERE climatetrade_tx_id = $1 LIMIT 1',
      [txId],
    );
    return result.rows.length > 0;
  }

  public async findAuthorizedOperatorId(email: string): Promise<string | null> {
    const result = await this.pool.query<{ id: string }>(
      `
        SELECT id
        FROM users
        WHERE lower(email) = lower($1)
          AND is_active = true
          AND role IN ('SUPERADMIN', 'STA_OPERATOR')
      `,
      [email],
    );
    return result.rows[0]?.id ?? null;
  }

  public async reopen(input: ReopenInput): Promise<boolean> {
    return runInTransaction(this.pool, async (client) => {
      const resolved = await client.query(
        `
          UPDATE dlq_events
          SET is_resolved = true, resolved_at = clock_timestamp(), resolved_by = $2
          WHERE id = $1 AND is_resolved = false
        `,
        [input.dlqEventId, input.operatorId],
      );
      if (resolved.rowCount !== 1) {
        return false;
      }

      if (input.outcome?.kind === 'PURCHASED') {
        await this.recordConfirmedPurchase(client, input.compensationId, input.outcome.purchase);
      } else {
        await this.returnToWorker(client, input.compensationId, input.outcome !== null);
      }
      await this.recordAudit(client, input);
      return true;
    });
  }

  private async recordAudit(client: PoolClient, input: ReopenInput): Promise<void> {
    const { outcome } = input;
    const changes = {
      compensation_id: input.compensationId,
      outcome: outcome?.kind ?? null,
      ...(outcome?.kind === 'PURCHASED' && {
        climatetrade_tx_id: outcome.purchase.txId,
        cost_amount: outcome.purchase.costAmount,
        cost_currency: outcome.purchase.costCurrency,
      }),
    };
    await client.query(
      `
        INSERT INTO admin_audit_log (user_id, action, entity_type, entity_id, changes)
        VALUES ($1, 'dlq.reprocessed', 'dlq_event', $2, $3::jsonb)
      `,
      [input.operatorId, input.dlqEventId, JSON.stringify(changes)],
    );
  }

  private async recordConfirmedPurchase(
    client: PoolClient,
    compensationId: string,
    purchase: Parameters<typeof recordPurchaseAndDebit>[1]['purchase'],
  ): Promise<void> {
    const result = await client.query<UncertainRow>(
      `
        SELECT bonos_quantity, fx_rate
        FROM compensations
        WHERE id = $1 AND status = 'FAILED'
        FOR UPDATE
      `,
      [compensationId],
    );
    const order = result.rows[0];
    if (order === undefined) {
      throw new Error(`Compensation ${compensationId} is not in contingency`);
    }
    await recordPurchaseAndDebit(client, {
      compensationId,
      purchase,
      kgCo2: calculateKgCo2(order.bonos_quantity),
      fxRate: order.fx_rate === null ? null : Number(order.fx_rate),
    });
  }

  private async returnToWorker(
    client: PoolClient,
    compensationId: string,
    confirmedNotPurchased: boolean,
  ): Promise<void> {
    // The last condition keeps an uncertain purchase out unless the operator confirmed it never happened.
    const result = await client.query(
      `
        UPDATE compensations
        SET status = CASE WHEN status = 'FAILED' THEN 'PENDING'::compensation_status ELSE status END,
            email_status = CASE WHEN email_status = 'FAILED' THEN 'PENDING'::email_status ELSE email_status END,
            purchase_requested_at = CASE WHEN $2 THEN NULL ELSE purchase_requested_at END,
            kg_co2_offset = CASE WHEN $2 THEN NULL ELSE kg_co2_offset END,
            fx_rate = CASE WHEN $2 THEN NULL ELSE fx_rate END,
            step_attempts = 0,
            next_attempt_at = NULL,
            locked_until = NULL
        WHERE id = $1
          AND (status = 'FAILED' OR email_status = 'FAILED')
          AND ($2 OR purchase_requested_at IS NULL OR climatetrade_tx_id IS NOT NULL)
          AND NOT ($2 AND climatetrade_tx_id IS NOT NULL)
      `,
      [compensationId, confirmedNotPurchased],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Compensation ${compensationId} is not in contingency`);
    }
  }
}
