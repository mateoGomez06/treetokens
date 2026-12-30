# Database Schema Contract: Persistence Layer Interfaces

**Feature**: `001-postgres-database-schema`  
**Consumer Roles**: Ingestion Gateway, Async Worker, Admin Dashboard  
**Date**: 2026-09-24  
**Status**: Ratified Contract (Updated with COP Integer & Privacy Directives)  

---

## 1. Overview & Service Boundaries

This contract establishes the operational expectations, query patterns, and safety invariants exposed by the PostgreSQL 18 persistence layer to all consuming microservices.

```
┌─────────────────────────────────┐      ┌─────────────────────────────────┐
│     Ingestion API Gateway       │      │       Async Order Worker        │
└────────────────┬────────────────┘      └────────────────┬────────────────┘
                 │                                        │
      (HMAC Auth, Idempotency,                (ClimateTrade TX update,
       Insert PENDING, Read Balance)           Insert Ledger, DLQ write)
                 │                                        │
                 ▼                                        ▼
    ════════════════════════════════════════════════════════════════════
                     PostgreSQL 18 Persistence Engine
    ════════════════════════════════════════════════════════════════════
                                 ▲
                                 │
                   (Auditing, Key Rotation, RBAC,
                    DLQ resolution, Balance Views)
                                 │
                 ┌───────────────┴────────────────┐
                 │        Admin Dashboard         │
                 └────────────────────────────────┘
```

---

## 2. Ingestion Gateway Interface Contract

### 2.1 Consumer Requirement: HMAC API Key Authentication
- **Operation**: Given `X-API-Key` from incoming request header, fetch merchant status and encrypted secret.
- **Contract SQL**:
  ```sql
  SELECT 
      m.id AS merchant_id,
      m.status AS merchant_status,
      m.billing_currency,
      m.cost_per_offset_cop,
      m.current_balance_cop,
      k.secret_key_encrypted
  FROM merchant_api_keys k
  INNER JOIN merchants m ON k.merchant_id = m.id
  WHERE k.api_key = :api_key
    AND k.is_active = true
    AND (k.expires_at IS NULL OR k.expires_at > clock_timestamp());
  ```
- **SLA Expectation**: Execution time $\le 2\text{ ms}$ via index `idx_merchant_api_keys_lookup`.
- **Validation Rule**: If `merchant_status != 'ACTIVE'`, gateway rejects with `403 Forbidden`.

### 2.2 Consumer Requirement: Multi-Tier Idempotency Check & Order Insert
- **Operation**: Check existing `(merchant_id, external_order_id)`. If present, compare `payload_hash`. If absent, insert new compensation in state `PENDING`.
- **Data Minimization Guarantee**: No cart line item details (SKUs, item lists) are received or persisted. Only order-level metadata is passed.
- **Contract SQL Pattern (Atomic Upsert / Check)**:
  ```sql
  -- Step 1: Idempotency check query
  SELECT 
      id,
      status,
      payload_hash,
      created_at
  FROM compensations
  WHERE merchant_id = :merchant_id
    AND external_order_id = :external_order_id;
  ```
  - **Outcome A (Record exists, `payload_hash` matches incoming SHA-256)**: Return HTTP `200 OK` with existing order reference.
  - **Outcome B (Record exists, `payload_hash` differs)**: Abort and return HTTP `409 Conflict`.
  - **Outcome C (Record does not exist)**:
  ```sql
  INSERT INTO compensations (
      merchant_id,
      external_order_id,
      project_id,
      amount_customer_cop,
      cost_merchant_cop,
      currency,
      fx_rate,
      kg_co2_offset,
      status,
      email_status,
      customer_email,
      customer_name,
      payload_hash,
      request_payload
  ) VALUES (
      :merchant_id,
      :external_order_id,
      :project_id,
      :amount_customer_cop,
      :cost_merchant_cop,
      :currency,
      :fx_rate,
      :kg_co2_offset,
      'PENDING',
      'PENDING',
      :customer_email,
      :customer_name,
      :payload_hash,
      :request_payload::jsonb
  ) RETURNING id, status, created_at;
  ```

---

## 3. Async Worker Interface Contract

The current contract lives in spec 003: [data-model.md, section 4](../../003-async-worker/data-model.md). Summary of what the schema expects:

### 3.1 Consumer Requirement: Step-Granular Idempotency
- The worker reserves the order by setting `locked_until` in an atomic `UPDATE`. An order that is reserved, or whose `next_attempt_at` is in the future, MUST NOT be processed.
- `purchase_requested_at` MUST be committed before calling ClimateTrade.
- **Invariant**: If `climatetrade_tx_id` is NOT NULL, the worker MUST skip the purchase.
- **Invariant**: If `purchase_requested_at` is NOT NULL and `climatetrade_tx_id` is NULL, the outcome is unknown. The worker MUST NOT buy again before confirming that the earlier purchase does not exist.

### 3.2 Consumer Requirement: Purchase Completion & Ledger Insertion (Rolling Debt)
In a single transaction, with no external calls inside:
- **Contract SQL**:
  ```sql
  BEGIN;

  -- 1. Complete the compensation. It must affect exactly 1 row.
  UPDATE compensations
  SET status = 'COMPLETED',
      climatetrade_tx_id = :climatetrade_tx_id,
      certificate_url = :certificate_url
  WHERE id = :compensation_id
    AND climatetrade_tx_id IS NULL;

  -- 2. Insert the immutable ledger entry, unless cost_merchant_cop is 0.
  -- Trigger trg_apply_ledger_entry computes the balance.
  INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id, metadata)
  VALUES (
      :merchant_id,
      'DEBIT_OFFSET',
      :cost_merchant_cop,
      :compensation_id::text,
      :metadata
  );

  COMMIT;
  ```
- `reference_id` is the compensation id, so `uq_ledger_debit_per_order` rejects a second debit for the same order.

### 3.3 Consumer Requirement: Monthly Invoice Payment Settlement (Rolling Debt)
When a merchant settles their monthly invoice:
- **Contract SQL**:
  ```sql
  -- Inserts credit reducing accumulated debt by the paid invoice amount.
  -- Remaining unbilled debt from the new month remains untouched as rolling balance.
  INSERT INTO merchant_ledger (
      merchant_id,
      entry_type,
      amount_cop,
      currency,
      resulting_balance_cop,
      reference_id,
      metadata
  ) VALUES (
      :merchant_id,
      'CREDIT_PAYMENT',
      :paid_amount_cop,
      'COP',
      :current_debt_cop - :paid_amount_cop,
      :invoice_id,
      jsonb_build_object('payment_reference', :payment_ref, 'channel', :payment_channel)
  );
  ```

### 3.4 Consumer Requirement: DLQ Persistence
When Pub/Sub retry count exceeds policy threshold:
- **Contract SQL**:
  ```sql
  INSERT INTO dlq_events (
      merchant_id,
      order_id,
      payload_raw,
      error_code,
      error_stack,
      retry_count,
      is_resolved
  ) VALUES (
      :merchant_id,
      :order_id,
      :payload_raw::jsonb,
      :error_code,
      :error_stack,
      :retry_count,
      false
  );
  ```

---

## 4. Admin Dashboard Interface Contract

### 4.1 Consumer Requirement: Balance Audit & Statement
- **Contract View**:
  ```sql
  SELECT * FROM v_merchant_balance_audit WHERE discrepancy_cop != 0;
  ```
- **Expectation**: View must return 0 rows under normal operations. Any row indicates an audit alarm.

### 4.2 Consumer Requirement: API Key Rotation
- **Contract Pattern**:
  ```sql
  BEGIN;
  -- Deactivate previous key
  UPDATE merchant_api_keys
  SET is_active = false,
      updated_at = clock_timestamp()
  WHERE merchant_id = :merchant_id AND is_active = true;
  
  -- Insert newly generated key
  INSERT INTO merchant_api_keys (
      merchant_id,
      api_key,
      secret_key_encrypted
  ) VALUES (
      :merchant_id,
      :new_api_key,
      :new_secret_key_encrypted
  );
  COMMIT;
  ```

### 4.3 Consumer Requirement: DLQ Incident Resolution
- **Contract SQL**:
  ```sql
  UPDATE dlq_events
  SET is_resolved = true,
      resolved_at = clock_timestamp(),
      resolved_by = :user_id,
      updated_at = clock_timestamp()
  WHERE id = :dlq_event_id;
  ```
