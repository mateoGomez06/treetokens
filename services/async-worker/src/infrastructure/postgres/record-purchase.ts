import type { PoolClient } from 'pg';

import type { RecordPurchaseInput } from '../../application/ports/compensation.repository';

interface PurchasedRow {
  readonly merchant_id: string;
  readonly external_order_id: string;
  readonly bonos_quantity: number;
  readonly cost_merchant_cop: string;
}

/**
 * Completes the order and books the merchant debit. Runs inside the caller's transaction
 * so that neither can exist without the other. The trigger trg_apply_ledger_entry computes
 * the balance and uq_ledger_debit_per_order rejects a second debit.
 */
export async function recordPurchaseAndDebit(
  client: PoolClient,
  input: RecordPurchaseInput,
): Promise<void> {
  const { purchase } = input;
  const updated = await client.query<PurchasedRow>(
    `
      UPDATE compensations
      SET status = 'COMPLETED',
          climatetrade_tx_id = $2,
          climatetrade_tx_hashes = $3::jsonb,
          climatetrade_cost_amount = $4,
          climatetrade_cost_currency = $5,
          certificate_url = $6,
          kg_co2_offset = $7,
          fx_rate = $8,
          step_attempts = 0,
          next_attempt_at = NULL,
          last_error = NULL
      WHERE id = $1
        AND climatetrade_tx_id IS NULL
        AND purchase_requested_at IS NOT NULL
        AND is_test = false
      RETURNING merchant_id, external_order_id, bonos_quantity, cost_merchant_cop
    `,
    [
      input.compensationId,
      purchase.txId,
      JSON.stringify(purchase.txHashes),
      purchase.costAmount,
      purchase.costCurrency,
      purchase.certificateUrl,
      input.kgCo2,
      input.fxRate,
    ],
  );

  const order = updated.rows[0];
  if (order === undefined) {
    throw new Error(`Compensation ${input.compensationId} cannot take a purchase: already recorded`);
  }

  // The ledger only admits amounts greater than 0, so a free rate books no debit.
  if (order.cost_merchant_cop === '0') {
    return;
  }

  await client.query(
    `
      INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id, metadata)
      VALUES ($1, 'DEBIT_OFFSET', $2, $3, $4::jsonb)
    `,
    [
      order.merchant_id,
      order.cost_merchant_cop,
      input.compensationId,
      JSON.stringify({
        external_order_id: order.external_order_id,
        bonos_quantity: order.bonos_quantity,
        kg_co2_offset: input.kgCo2,
        climatetrade_tx_id: purchase.txId,
      }),
    ],
  );
}
