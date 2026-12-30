# Quickstart & Verification Guide: PostgreSQL 18 Persistence Layer

**Feature**: `001-postgres-database-schema`  
**Target Engine**: PostgreSQL 18  
**Tools**: `psql` (CLI) and pgAdmin 4 (GUI)  
**Date**: 2026-09-24  
**Status**: Ratified Guide (Updated with COP Integer & Privacy Directives)  

---

## 1. Prerequisites

Before running the deployment scripts, ensure the following environment requirements are met:
- **Database Engine**: PostgreSQL 18 (e.g., local install, Cloud SQL, or Docker container).
- **Client Tools**: `psql` CLI utility or pgAdmin 4 (v8+).
- **Permissions**: Database user with `CREATEDB` and superuser or extension provisioning privileges (`pgcrypto`).

---

## 2. Environment Setup

### 2.1 Database Creation (CLI)
```bash
# Connect to PostgreSQL cluster and create database
psql -U postgres -h localhost -p 5432 -c "CREATE DATABASE treetokens_db WITH ENCODING 'UTF8';"
```

### 2.2 Script Locations
The deployment and verification scripts are located in:
```text
database/
├── ddl.sql       # Schema, extensions, enums, triggers, and views
├── seed.sql      # Canonical initial test and catalog dataset
└── verify.sql    # Automated test queries proving constraints and triggers
```

---

## 3. Deployment Workflow

### 3.1 Option A: Deployment via `psql` (Command Line)

Execute the scripts in strict sequence against `treetokens_db`:

```bash
# 1. Compile Schema DDL
psql -U postgres -h localhost -p 5432 -d treetokens_db -f database/ddl.sql

# 2. Populate Seed Catalog & Test Data
psql -U postgres -h localhost -p 5432 -d treetokens_db -f database/seed.sql

# 3. Run Automated Validation & Invariant Tests
psql -U postgres -h localhost -p 5432 -d treetokens_db -f database/verify.sql
```

### 3.2 Option B: Deployment via pgAdmin 4 (Graphical Tool)

1. **Connect to Server**: Open pgAdmin 4 and connect to your PostgreSQL 18 server.
2. **Create Database**:
   - Right-click **Databases** → **Create** → **Database...**
   - Database name: `treetokens_db`, Encoding: `UTF8`. Click **Save**.
3. **Open Query Tool**:
   - Right-click `treetokens_db` → select **Query Tool**.
4. **Execute `ddl.sql`**:
   - Click the folder icon (**Open File**), select `database/ddl.sql`.
   - Click the **Execute/Refresh (F5)** button. Verify output: *Query returned successfully in < 5 secs*.
5. **Execute `seed.sql`**:
   - Open `database/seed.sql` in Query Tool.
   - Press **F5**. Verify output: *Query returned successfully*.
6. **Execute `verify.sql`**:
   - Open `database/verify.sql` in Query Tool.
   - Press **F5**. Inspect query results tabs confirming all checks pass.

---

## 4. Runnable Verification Scenarios

### Scenario 1: Extension & Table Provisioning Verification (US-1 / SC-001)
**Command**:
```sql
SELECT 
    extname 
FROM pg_extension 
WHERE extname = 'pgcrypto';

SELECT 
    table_name 
FROM information_schema.tables 
WHERE table_schema = 'public' 
ORDER BY table_name;
```
**Expected Outcome**:
- `pgcrypto` is returned.
- Exactly 7 tables returned (no `compensation_items`): `compensations`, `dlq_events`, `merchant_api_keys`, `merchant_ledger`, `merchants`, `projects`, `users`.

---

### Scenario 2: Seed Catalog Verification (US-1 Scenario 2)
**Command**:
```sql
SELECT code, name, billing_currency, cost_per_offset_cop, current_balance_cop, status FROM merchants;
SELECT climatetrade_project_id, vintage_year, name, price_per_ton, price_currency, is_active FROM projects;
SELECT email, role, is_active FROM users;
```
**Expected Outcome**:
- Merchant `tienda-demo` exists with `cost_per_offset_cop = 500`, `current_balance_cop = 0` and `status = 'ACTIVE'`.
- Project `774` present with 4 rows (vintage years 2019 to 2022); only 2019 has `is_active = true`.
- User `admin@savingtheamazon.org` present with `role = 'SUPERADMIN'`.

---

### Scenario 3: Idempotencia y Privacidad en Compensaciones (US-2 / SC-003)
**Command**:
```sql
-- Attempt duplicate insert with same merchant_id and external_order_id without cart line items
DO $$
DECLARE
    v_merchant_id uuid;
    v_project_id uuid;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';
    SELECT id INTO v_project_id FROM projects LIMIT 1;

    -- First insertion (order-level only, no item breakdown)
    INSERT INTO compensations (
        merchant_id, external_order_id, project_id, amount_customer_cop, 
        cost_merchant_cop, kg_co2_offset, customer_email, payload_hash, request_payload
    ) VALUES (
        v_merchant_id, 'ORD-TEST-DUPLICATE-001', v_project_id, 1000, 
        500, 25.5, 'buyer@test.com', 'hash_sample_abc123', '{"order_id": "ORD-TEST-DUPLICATE-001"}'::jsonb
    );

    -- Second insertion (must fail with unique violation)
    INSERT INTO compensations (
        merchant_id, external_order_id, project_id, amount_customer_cop, 
        cost_merchant_cop, kg_co2_offset, customer_email, payload_hash, request_payload
    ) VALUES (
        v_merchant_id, 'ORD-TEST-DUPLICATE-001', v_project_id, 1000, 
        500, 25.5, 'buyer@test.com', 'hash_sample_abc123', '{"order_id": "ORD-TEST-DUPLICATE-001"}'::jsonb
    );
END $$;
```
**Expected Outcome**:
- PostgreSQL aborts with `ERROR: duplicate key value violates unique constraint "uq_merchant_order"`.

---

### Scenario 4: Immutable Ledger Trigger Verification (US-3 / SC-002)
**Command**:
```sql
DO $$
DECLARE
    v_merchant_id uuid;
    v_ledger_id uuid;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';

    -- Insert valid ledger entry
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, resulting_balance_cop, reference_id
    ) VALUES (
        v_merchant_id, 'DEBIT_OFFSET', 500, 500, 'REF-TEST-001'
    ) RETURNING id INTO v_ledger_id;

    -- Attempt illegal UPDATE
    UPDATE merchant_ledger SET amount_cop = 999 WHERE id = v_ledger_id;
END $$;
```
**Expected Outcome**:
- PostgreSQL aborts with `ERROR: Financial Ledger Violation: UPDATE and DELETE operations on merchant_ledger are strictly prohibited by Constitutional Law I.`

---

### Scenario 5: Merchant Balance Auto-Synchronization & Rolling Debt (US-3 / FR-003)
**Command**:
```sql
DO $$
DECLARE
    v_merchant_id uuid;
    v_initial_bal bigint;
    v_mid_bal bigint;
    v_final_bal bigint;
BEGIN
    SELECT id, current_balance_cop INTO v_merchant_id, v_initial_bal FROM merchants WHERE code = 'tienda-demo';

    -- Step 1: Accumulate debit for September (5000 COP)
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, resulting_balance_cop, reference_id
    ) VALUES (
        v_merchant_id, 'DEBIT_OFFSET', 5000, v_initial_bal + 5000, 'INV-SEP-2026'
    );

    -- Step 2: Accumulate new debit in October before payment (4000 COP)
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, resulting_balance_cop, reference_id
    ) VALUES (
        v_merchant_id, 'DEBIT_OFFSET', 4000, v_initial_bal + 5000 + 4000, 'ORD-OCT-001'
    );

    SELECT current_balance_cop INTO v_mid_bal FROM merchants WHERE id = v_merchant_id;
    IF v_mid_bal != v_initial_bal + 9000 THEN
        RAISE EXCEPTION 'Rolling balance accumulation failed: expected %, got %', v_initial_bal + 9000, v_mid_bal;
    END IF;

    -- Step 3: Settle September invoice (5000 COP credit payment)
    INSERT INTO merchant_ledger (
        merchant_id, entry_type, amount_cop, resulting_balance_cop, reference_id
    ) VALUES (
        v_merchant_id, 'CREDIT_PAYMENT', 5000, v_mid_bal - 5000, 'INV-SEP-2026'
    );

    SELECT current_balance_cop INTO v_final_bal FROM merchants WHERE id = v_merchant_id;
    -- Balance must be exactly 4000 COP (October unbilled debt rolling forward)
    IF v_final_bal != v_initial_bal + 4000 THEN
        RAISE EXCEPTION 'Rolling debt settlement failed: expected %, got %', v_initial_bal + 4000, v_final_bal;
    END IF;
END $$;
```
**Expected Outcome**:
- `merchants.current_balance_cop` reflects the rolling balance of 4000 COP without arbitrary reset to 0.

---

### Scenario 6: Referential Integrity Deletion Protection Verification (US-3 / FR-013)
**Command**:
```sql
DO $$
DECLARE
    v_merchant_id uuid;
BEGIN
    SELECT id INTO v_merchant_id FROM merchants WHERE code = 'tienda-demo';
    -- Attempt to hard-delete merchant that has ledger/compensations
    DELETE FROM merchants WHERE id = v_merchant_id;
END $$;
```
**Expected Outcome**:
- PostgreSQL aborts with `ERROR: update or delete on table "merchants" violates foreign key constraint ... on table "merchant_ledger"`.

---

### Scenario 7: Balance Performance Lookup Benchmark (SC-004)
**Command**:
```sql
EXPLAIN ANALYZE
SELECT 
    m.code,
    m.current_balance_cop,
    l.id,
    l.entry_type,
    l.amount_cop,
    l.created_at
FROM merchants m
LEFT JOIN merchant_ledger l ON m.id = l.merchant_id
WHERE m.code = 'tienda-demo'
ORDER BY l.created_at DESC
LIMIT 50;
```
**Expected Outcome**:
- Execution time is strictly below **10 ms** utilizing Index Scans (`idx_merchants_code` and `idx_merchant_ledger_timeline`).
