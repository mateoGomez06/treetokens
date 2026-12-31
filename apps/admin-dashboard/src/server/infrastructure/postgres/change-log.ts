import type { PoolClient } from 'pg';

export interface RecordedChange {
  readonly userId: string;
  readonly action:
    | 'api_key.renewed'
    | 'dlq.closed'
    | 'ledger.adjustment'
    | 'ledger.payment'
    | 'merchant.created'
    | 'merchant.status'
    | 'merchant.updated';
  readonly entityType: 'api_key' | 'dlq_event' | 'ledger' | 'merchant';
  readonly entityId: string;
  /** Never secrets, data of buyers or free text about them. */
  readonly changes: Readonly<Record<string, unknown>>;
}

/** Runs inside the transaction of the change: neither can exist without the other. */
export async function recordChange(client: PoolClient, change: RecordedChange): Promise<void> {
  await client.query(
    `INSERT INTO admin_audit_log (user_id, action, entity_type, entity_id, changes)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [
      change.userId,
      change.action,
      change.entityType,
      change.entityId,
      JSON.stringify(change.changes),
    ],
  );
}
