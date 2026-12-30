# Data Model: PostgreSQL Database Schema & Persistence Layer

**Feature**: `001-postgres-database-schema`  
**Database Engine**: PostgreSQL 18  
**Date**: 2026-09-24  
**Status**: Ratified Design (Updated with COP Integer & Privacy Directives)  

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    merchants ||--o{ merchant_api_keys : "possesses"
    merchants ||--o{ compensations : "submits"
    merchants ||--o{ merchant_ledger : "accumulates"
    merchants ||--o{ dlq_events : "references"
    merchants ||--o{ users : "governs"
    projects ||--o{ compensations : "funds"
    users ||--o{ dlq_events : "resolves"

    merchants {
        uuid id PK "DEFAULT uuidv7()"
        varchar code UK "Slug/code"
        varchar name "Business name"
        varchar contact_email "Billing contact"
        varchar billing_currency "ISO-4217, default 'COP'"
        bigint cost_per_offset_cop "Agreed unit tariff per offset in COP"
        bigint current_balance_cop "Cached debt balance in COP (trigger updated)"
        merchant_status status "ACTIVE | INACTIVE | SUSPENDED"
        text webhook_url "Notification endpoint"
        timestamptz created_at "clock_timestamp()"
        timestamptz updated_at "clock_timestamp()"
    }

    merchant_api_keys {
        uuid id PK "DEFAULT uuidv7()"
        uuid merchant_id FK "REFERENCES merchants(id) ON DELETE RESTRICT"
        varchar api_key UK "Public key identifier (sta_live_ / sta_test_)"
        text secret_key_encrypted "KMS AES-256-GCM ciphertext"
        timestamptz expires_at "Expiration timestamp"
        boolean is_active "Default true"
        boolean is_test "Sandbox flag: false (live), true (test)"
        timestamptz created_at "clock_timestamp()"
        timestamptz updated_at "clock_timestamp()"
    }

    projects {
        uuid id PK "DEFAULT uuidv7()"
        integer climatetrade_project_id "UK(climatetrade_project_id, vintage_year)"
        varchar name "Project name"
        text description "Project scope/Amazon biome"
        varchar region "Geographic location"
        numeric price_per_ton "Price per tCO2 in price_currency"
        varchar price_currency "USD | EUR (default 'USD')"
        boolean is_vintage "Default false"
        integer vintage_year "Vintage year (nullable)"
        integer min_purchase_kg_co2 "Min purchase in kg CO2 (default 1)"
        numeric available_tons_co2 "Inventory balance"
        boolean is_active "Default true"
        timestamptz created_at "clock_timestamp()"
        timestamptz updated_at "clock_timestamp()"
    }

    compensations {
        uuid id PK "DEFAULT uuidv7()"
        uuid merchant_id FK "REFERENCES merchants(id) ON DELETE RESTRICT"
        varchar external_order_id "Merchant order reference"
        uuid project_id FK "REFERENCES projects(id) ON DELETE RESTRICT"
        integer bonos_quantity "Number of carbon bonds (>= 1, default 1)"
        bigint amount_customer_cop "Charged to retail buyer in COP"
        bigint cost_merchant_cop "Billed to merchant in COP"
        varchar currency "ISO-4217, default 'COP'"
        numeric fx_rate "FX conversion factor (NULL while PENDING)"
        numeric kg_co2_offset "Calculated CO2 mitigation in kg (NULL while PENDING)"
        compensation_status status "PENDING | PROCESSING | COMPLETED | FAILED"
        email_status email_status "PENDING | SENT | FAILED"
        varchar customer_email "Buyer certificate delivery email"
        varchar customer_first_name "Buyer first name (ticket_data)"
        varchar customer_last_name "Buyer last name (ticket_data)"
        varchar certificate_language "es | en (default 'es')"
        varchar payload_hash "SHA-256 canonical payload digest"
        jsonb request_payload "Complete raw JSON body (order metadata)"
        boolean is_test "Sandbox flag: true (simulated, no billing)"
        varchar climatetrade_tx_id "ClimateTrade transaction ID"
        jsonb climatetrade_tx_hashes "ClimateTrade blockchain tx hashes"
        numeric climatetrade_cost_amount "Actual ClimateTrade settlement cost"
        varchar climatetrade_cost_currency "Currency of ClimateTrade cost"
        text certificate_url "Public verification URL"
        varchar brevo_message_id "Brevo email dispatch ID"
        integer retry_count "Worker retry counter (>= 0, default 0)"
        text last_error "Last async processing error"
        timestamptz published_at "Outbox confirmation timestamp (NULL = pending publish)"
        timestamptz purchase_requested_at "Set before calling ClimateTrade (spec 003)"
        integer step_attempts "Attempts of the current worker step (>= 0, default 0)"
        timestamptz next_attempt_at "Earliest time of the next attempt"
        timestamptz locked_until "Temporary reservation by a worker process"
        timestamptz created_at "clock_timestamp()"
        timestamptz updated_at "clock_timestamp()"
    }

    merchant_ledger {
        uuid id PK "DEFAULT uuidv7()"
        uuid merchant_id FK "REFERENCES merchants(id) ON DELETE RESTRICT"
        ledger_entry_type entry_type "DEBIT_OFFSET | CREDIT_PAYMENT | ADJUSTMENT"
        bigint amount_cop "Positive integer amount in COP"
        varchar currency "ISO-4217, default 'COP'"
        bigint resulting_balance_cop "Atomic rolling debt in COP (DEFAULT 0, computed by BEFORE INSERT trigger)"
        varchar reference_id "Order ID or invoice transaction ID"
        jsonb metadata "Cryptographic & audit metadata (e.g. direction for ADJUSTMENT)"
        timestamptz created_at "clock_timestamp()"
    }

    dlq_events {
        uuid id PK "DEFAULT uuidv7()"
        uuid merchant_id FK "REFERENCES merchants(id) ON DELETE SET NULL"
        varchar order_id "Related external order ID"
        jsonb payload_raw "Unprocessed event payload"
        varchar error_code "Error classifier string"
        text error_stack "Full traceback"
        integer retry_count "Exhausted retry attempts"
        boolean is_resolved "Default false"
        timestamptz resolved_at "Timestamp when reconciled"
        uuid resolved_by FK "REFERENCES users(id) ON DELETE SET NULL"
        timestamptz created_at "clock_timestamp()"
        timestamptz updated_at "clock_timestamp()"
    }

    users {
        uuid id PK "DEFAULT uuidv7()"
        varchar email UK "User login email"
        varchar password_hash "Bcrypt hash via pgcrypto"
        user_role role "SUPERADMIN | STA_OPERATOR | MERCHANT_ADMIN | MERCHANT_VIEWER"
        uuid merchant_id FK "REFERENCES merchants(id) ON DELETE RESTRICT"
        boolean is_active "Default true"
        timestamptz created_at "clock_timestamp()"
        timestamptz updated_at "clock_timestamp()"
    }
```

---

## 2. Enumerated Types (Domain ENUMs)

```sql
CREATE TYPE merchant_status AS ENUM (
    'ACTIVE',
    'INACTIVE',
    'SUSPENDED'
);

CREATE TYPE compensation_status AS ENUM (
    'PENDING',
    'PROCESSING',
    'COMPLETED',
    'FAILED'
);

CREATE TYPE email_status AS ENUM (
    'PENDING',
    'SENT',
    'FAILED'
);

CREATE TYPE ledger_entry_type AS ENUM (
    'DEBIT_OFFSET',
    'CREDIT_PAYMENT',
    'ADJUSTMENT'
);

CREATE TYPE user_role AS ENUM (
    'SUPERADMIN',
    'STA_OPERATOR',
    'MERCHANT_ADMIN',
    'MERCHANT_VIEWER'
);
```

---

## 3. Detailed Entity Schema Definitions

### 3.1 `merchants`
Stores the commercial partner profile, negotiated offset tariff in COP, billing currency, and fast-read cached debt balance.
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `code`: `UNIQUE NOT NULL`
  - `billing_currency`: `VARCHAR(3) NOT NULL DEFAULT 'COP'`
  - `cost_per_offset_cop`: `BIGINT NOT NULL CHECK (cost_per_offset_cop >= 0)` (e.g. 500 COP)
  - `current_balance_cop`: `BIGINT NOT NULL DEFAULT 0` (Updated exclusively by atomic `BEFORE INSERT` database trigger `trg_apply_ledger_entry` with row-level `FOR UPDATE` locking)
  - `status`: `merchant_status NOT NULL DEFAULT 'ACTIVE'`

### 3.2 `merchant_api_keys`
Cryptographic credentials issued to merchants for HMAC-SHA256 request authentication.
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `merchant_id`: `FOREIGN KEY REFERENCES merchants(id) ON DELETE RESTRICT`
  - `api_key`: `UNIQUE NOT NULL` (Prefijo `sta_live_` para producción, `sta_test_` para sandbox)
  - `secret_key_encrypted`: `NOT NULL` (ciphertext generated at application tier via Cloud KMS)
  - `is_active`: `BOOLEAN NOT NULL DEFAULT true`
  - `is_test`: `BOOLEAN NOT NULL DEFAULT false` (True para llaves de prueba sandbox)

### 3.3 `projects`
Official certified climate mitigation projects in the Amazon managed by Saving The Amazon and registered in ClimateTrade (aligned with ClimateTrade API Swagger v1).
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `climatetrade_project_id`: `INTEGER NOT NULL`
  - `uq_projects_climatetrade_vintage`: `UNIQUE NULLS NOT DISTINCT (climatetrade_project_id, vintage_year)` (one row per vintage year)
  - `chk_projects_vintage_year`: `CHECK (is_vintage = (vintage_year IS NOT NULL))`
  - `price_per_ton`: `NUMERIC(10, 2) NOT NULL CHECK (price_per_ton > 0)`
  - `price_currency`: `VARCHAR(3) NOT NULL DEFAULT 'USD' CHECK (price_currency IN ('USD', 'EUR'))`
  - `is_vintage`: `BOOLEAN NOT NULL DEFAULT false`
  - `vintage_year`: `INTEGER NULL`
  - `min_purchase_kg_co2`: `INTEGER NOT NULL DEFAULT 1 CHECK (min_purchase_kg_co2 >= 1)`
  - `available_tons_co2`: `NUMERIC(12, 4) NOT NULL CHECK (available_tons_co2 >= 0)`
  - `is_active`: `BOOLEAN NOT NULL DEFAULT true`

### 3.4 `compensations`
Core transactional table registering retail micro-donations and carbon offset certificate procurement.
- **Data Minimization Guarantee**: Does NOT receive or persist individual shopping cart line items (SKUs, titles, item quantities).
- **Sandbox Support**: Compensaciones con `is_test = true` son transacciones de prueba que no compran en ClimateTrade ni generan deuda contable en facturación. Un mismo `external_order_id` puede coexistir entre Sandbox (`is_test = true`) y Producción (`is_test = false`).
- **Decoupled Ingestion (Law III)**: En la ingesta inicial (`status = 'PENDING'`), `fx_rate` y `kg_co2_offset` permanecen `NULL` hasta que el Worker asíncrono consulte tasas FX y ejecute la liquidación con ClimateTrade.
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `merchant_id`: `FOREIGN KEY REFERENCES merchants(id) ON DELETE RESTRICT`
  - `project_id`: `FOREIGN KEY REFERENCES projects(id) ON DELETE RESTRICT`
  - `uq_merchant_order`: `UNIQUE (merchant_id, is_test, external_order_id)`
  - `bonos_quantity`: `INTEGER NOT NULL DEFAULT 1 CHECK (bonos_quantity >= 1)`
  - `amount_customer_cop`: `BIGINT NOT NULL CHECK (amount_customer_cop >= 0)`
  - `cost_merchant_cop`: `BIGINT NOT NULL CHECK (cost_merchant_cop >= 0)`
  - `fx_rate`: `NUMERIC(12, 6) NULL`
  - `kg_co2_offset`: `NUMERIC(12, 4) NULL CHECK (kg_co2_offset IS NULL OR kg_co2_offset > 0)`
  - `customer_first_name`: `VARCHAR(120) NOT NULL` (para `ticket_data` de ClimateTrade)
  - `customer_last_name`: `VARCHAR(120) NOT NULL` (para `ticket_data` de ClimateTrade)
  - `certificate_language`: `VARCHAR(2) NOT NULL DEFAULT 'es' CHECK (certificate_language IN ('es', 'en'))`
  - `payload_hash`: `VARCHAR(64) NOT NULL` (SHA-256 for idempotency validation)
  - `request_payload`: `JSONB NOT NULL` (Original order-level request body for forensic audit)
  - `is_test`: `BOOLEAN NOT NULL DEFAULT false` (Bandera de modo sandbox/pruebas)
  - `climatetrade_tx_hashes`: `JSONB NULL` (Hashes blockchain / trazabilidad de ClimateTrade)
  - `climatetrade_cost_amount`: `NUMERIC(12, 4) NULL` (Costo real cobrado por ClimateTrade)
  - `climatetrade_cost_currency`: `VARCHAR(3) NULL` (Divisa del costo real en ClimateTrade)
  - `retry_count`: `INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0)`
  - `last_error`: `TEXT NULL`
  - `published_at`: `TIMESTAMPTZ NULL` (Patrón Outbox: marca temporal en que la API de Ingesta confirmó la publicación en la cola/Pub/Sub; `NULL` indica pendiente de re-publicación por reintento o Sweeper)
  - Columnas de control del Worker, agregadas por la spec 003 y explicadas en su [data-model.md](../003-async-worker/data-model.md):
    - `purchase_requested_at`: `TIMESTAMPTZ NULL`
    - `step_attempts`: `INTEGER NOT NULL DEFAULT 0 CHECK (step_attempts >= 0)`
    - `next_attempt_at`: `TIMESTAMPTZ NULL`
    - `locked_until`: `TIMESTAMPTZ NULL`

### 3.5 `merchant_ledger`
Strictly immutable, append-only financial accounting ledger implementing rolling debt (*saldo rodante*) with pessimistic concurrency serialization and anti-double-charge protection.
- **Accounting Rules**:
  - `DEBIT_OFFSET`: Increases merchant debt when a carbon offset is emitted (`+amount_cop`).
  - `CREDIT_PAYMENT`: Decreases merchant debt when monthly invoice payment is received with invoice `reference_id` (`-amount_cop`).
  - `ADJUSTMENT`: Manual audit adjustment stored as positive `amount_cop`; direction governed by `COALESCE(metadata->>'direction', 'DEBIT')` (`'CREDIT'` subtracts `-amount_cop`, otherwise adds `+amount_cop`).
- **Rolling Debt Logic**:
  - End of month invoice generated for accumulated debt (e.g. Sept 30 for $5.000 COP).
  - New offsets emitted early next month increase debt (e.g. Oct 1-2 for $4.000 COP, total debt $9.000 COP).
  - When payment of Sept invoice is recorded (`CREDIT_PAYMENT` for $5.000 COP), resulting balance becomes $4.000 COP (rolling debt preserved, never reset to 0).
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `merchant_id`: `FOREIGN KEY REFERENCES merchants(id) ON DELETE RESTRICT`
  - `amount_cop`: `BIGINT NOT NULL CHECK (amount_cop > 0)` (Always positive integer; direction governed by `entry_type` / `metadata->>'direction'`)
  - `resulting_balance_cop`: `BIGINT NOT NULL DEFAULT 0` (Atomically computed and overwritten by `trg_apply_ledger_entry`)
  - Partial Unique Index `uq_ledger_debit_per_order`: `UNIQUE (merchant_id, reference_id) WHERE entry_type = 'DEBIT_OFFSET'` — mathematically prevents double-charging the same order to a merchant.
  - Trigger `trg_immutable_merchant_ledger`: `BEFORE UPDATE OR DELETE` — prohibits all `UPDATE` and `DELETE` commands.
  - Trigger `trg_apply_ledger_entry`: `BEFORE INSERT` — locks `merchants` row with `FOR UPDATE`, atomically computes `NEW.resulting_balance_cop`, and updates `merchants.current_balance_cop` in the same transaction.

### 3.6 `dlq_events`
Dead letter repository capturing unprocessable or exhausted asynchronous tasks.
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `merchant_id`: `FOREIGN KEY REFERENCES merchants(id) ON DELETE SET NULL`
  - `resolved_by`: `FOREIGN KEY REFERENCES users(id) ON DELETE SET NULL`
  - `payload_raw`: `JSONB NOT NULL`
  - `retry_count`: `CHECK (retry_count >= 0)`

### 3.7 `users`
Backoffice administrative and merchant portal operators governed by Role-Based Access Control (RBAC).
- **Constraints**:
  - `id`: `PRIMARY KEY DEFAULT uuidv7()`
  - `email`: `UNIQUE NOT NULL`
  - `password_hash`: `VARCHAR(255) NOT NULL`
  - `merchant_id`: `FOREIGN KEY REFERENCES merchants(id) ON DELETE RESTRICT` (Optional, NULL for STA operators)
  - `is_active`: `BOOLEAN NOT NULL DEFAULT true`

---

## 4. State Machines & Lifecycle Transitions

### 4.1 Compensation State Machine (`compensation_status`)

```mermaid
stateDiagram-v2
    [*] --> PENDING: API Ingestion Gateway (HTTP 202 Accepted)
    PENDING --> PROCESSING: Async Worker reserves the order (Pub/Sub notice or sweep)
    PENDING --> COMPLETED: Sandbox order simulated (is_test)
    PROCESSING --> COMPLETED: ClimateTrade purchase confirmed and debit booked
    PROCESSING --> FAILED: Exhausted retries (Routed to DLQ)
    FAILED --> PENDING: Operator reprocesses the DLQ event
    FAILED --> COMPLETED: Operator confirms that the purchase exists
    COMPLETED --> [*]
```

### 4.2 Email Notification State Machine (`email_status`)

```mermaid
stateDiagram-v2
    [*] --> PENDING: Initialized with compensation
    PENDING --> SENT: Brevo SMTP/API returns 200 message_id
    PENDING --> FAILED: Brevo bounce or communication error
    FAILED --> PENDING: Operator reprocesses the DLQ event
    SENT --> [*]
```

---

## 5. Performance Indexing Matrix

| Table | Index Name | Columns / Type | Purpose |
|---|---|---|---|
| `merchants` | `idx_merchants_code` | `code` (B-Tree) | Gateway lookup by client code |
| `merchants` | `idx_merchants_status` | `status` (B-Tree) | Status filtering |
| `merchant_api_keys` | `idx_merchant_api_keys_lookup` | `api_key, is_active, is_test` (B-Tree) | Ingestion HMAC authentication (< 2ms) with sandbox awareness |
| `projects` | `idx_projects_climatetrade` | `climatetrade_project_id` (B-Tree) | ClimateTrade sync lookup |
| `compensations` | `idx_compensations_idempotency` | `merchant_id, is_test, external_order_id` (B-Tree + `uq_merchant_order` UNIQUE) | Layer 1 sandbox-safe idempotency uniqueness |
| `compensations` | `idx_compensations_merchant_created` | `merchant_id, created_at DESC` (B-Tree) | Portal transaction listing |
| `compensations` | `idx_compensations_merchant_test` | `merchant_id, is_test, created_at DESC` (B-Tree) | Sandbox vs live portal filtering |
| `compensations` | `idx_compensations_status` | `status` (B-Tree) | Worker queue polling / filtering |
| `compensations` | `idx_compensations_payload_hash` | `payload_hash` (B-Tree) | Idempotency hash verification |
| `compensations` | `idx_compensations_unpublished` | `created_at ASC WHERE status = 'PENDING' AND published_at IS NULL` (Partial B-Tree) | Outbox Sweeper detection of unpublished PENDING orders |
| `compensations` | `idx_compensations_worker_due` | `next_attempt_at, created_at WHERE status IN ('PENDING', 'PROCESSING') OR (status = 'COMPLETED' AND email_status = 'PENDING' AND is_test = false)` (Partial B-Tree) | Worker sweep of orders with pending work |
| `merchant_ledger` | `idx_merchant_ledger_timeline` | `merchant_id, created_at DESC` (B-Tree) | Ledger audit & rolling debt statement generation |
| `merchant_ledger` | `uq_ledger_debit_per_order` | `merchant_id, reference_id WHERE entry_type = 'DEBIT_OFFSET'` (Partial Unique B-Tree) | Mathematical anti-double-charge guarantee per order |
| `dlq_events` | `idx_dlq_events_unresolved` | `is_resolved, created_at DESC` (B-Tree) | Operator DLQ dashboard alert query |
| `users` | `idx_users_email` | `email` (B-Tree) | Authentication lookup |

---

## 6. Trigger Functions & Enforcement Logic

### 6.1 Automatic Timestamp Update: `fn_set_updated_at()`
```sql
CREATE OR REPLACE FUNCTION fn_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = clock_timestamp();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

### 6.2 Immutable Ledger Enforcement: `fn_protect_immutable_ledger()`
```sql
CREATE OR REPLACE FUNCTION fn_protect_immutable_ledger()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Financial Ledger Violation: UPDATE and DELETE operations on merchant_ledger are strictly prohibited by Constitutional Law I.'
        USING ERRCODE = 'integrity_constraint_violation';
END;
$$ LANGUAGE plpgsql;
```

### 6.3 Atomic Ledger Entry & Balance Sync: `fn_apply_ledger_entry()` (`BEFORE INSERT`)
```sql
CREATE OR REPLACE FUNCTION fn_apply_ledger_entry()
RETURNS TRIGGER AS $$
DECLARE
    v_current_balance BIGINT;
    v_delta BIGINT;
BEGIN
    SELECT current_balance_cop
    INTO v_current_balance
    FROM merchants
    WHERE id = NEW.merchant_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Merchant % not found while applying ledger entry.', NEW.merchant_id
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF NEW.entry_type = 'DEBIT_OFFSET' THEN
        v_delta := NEW.amount_cop;
    ELSIF NEW.entry_type = 'CREDIT_PAYMENT' THEN
        v_delta := -NEW.amount_cop;
    ELSIF NEW.entry_type = 'ADJUSTMENT' THEN
        IF COALESCE(NEW.metadata->>'direction', 'DEBIT') = 'CREDIT' THEN
            v_delta := -NEW.amount_cop;
        ELSE
            v_delta := NEW.amount_cop;
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported ledger_entry_type: %', NEW.entry_type;
    END IF;

    NEW.resulting_balance_cop := v_current_balance + v_delta;

    UPDATE merchants
    SET current_balance_cop = NEW.resulting_balance_cop,
        updated_at = clock_timestamp()
    WHERE id = NEW.merchant_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

---

## 7. Audit & Reconciliation Views

### 7.1 `v_merchant_balance_audit`
Validates that cached `merchants.current_balance_cop` equals the calculated rolling sum of ledger movements (including signed `ADJUSTMENT` direction via `metadata->>'direction'`):
```sql
CREATE OR REPLACE VIEW v_merchant_balance_audit AS
SELECT 
    m.id AS merchant_id,
    m.code AS merchant_code,
    m.name AS merchant_name,
    m.current_balance_cop AS cached_balance_cop,
    COALESCE(SUM(
        CASE 
            WHEN l.entry_type = 'DEBIT_OFFSET' THEN l.amount_cop
            WHEN l.entry_type = 'CREDIT_PAYMENT' THEN -l.amount_cop
            WHEN l.entry_type = 'ADJUSTMENT' THEN
                CASE
                    WHEN COALESCE(l.metadata->>'direction', 'DEBIT') = 'CREDIT' THEN -l.amount_cop
                    ELSE l.amount_cop
                END
            ELSE 0
        END
    ), 0) AS calculated_balance_cop,
    (m.current_balance_cop - COALESCE(SUM(
        CASE 
            WHEN l.entry_type = 'DEBIT_OFFSET' THEN l.amount_cop
            WHEN l.entry_type = 'CREDIT_PAYMENT' THEN -l.amount_cop
            WHEN l.entry_type = 'ADJUSTMENT' THEN
                CASE
                    WHEN COALESCE(l.metadata->>'direction', 'DEBIT') = 'CREDIT' THEN -l.amount_cop
                    ELSE l.amount_cop
                END
            ELSE 0
        END
    ), 0)) AS discrepancy_cop
FROM merchants m
LEFT JOIN merchant_ledger l ON m.id = l.merchant_id
GROUP BY m.id, m.code, m.name, m.current_balance_cop;
```
