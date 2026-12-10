# Research & Technical Decisions: PostgreSQL Database Schema & Persistence Layer

**Feature**: `001-postgres-database-schema`  
**Date**: 2026-09-24  
**Status**: Ratified (Updated with COP Integer, Privacy & Rolling Debt Directives)  

---

## 1. Primary Key Strategy: Native `uuidv7()` vs `uuid-ossp` / `gen_random_uuid()`

### Decision
Adopt PostgreSQL 18 native `uuidv7()` as the default primary key generation function (`DEFAULT uuidv7()`) for all 7 domain and transactional entities (`merchants`, `merchant_api_keys`, `projects`, `compensations`, `merchant_ledger`, `dlq_events`, `users`). Drop requirement for `uuid-ossp` extension, retaining `pgcrypto` solely for password hashing and cryptographic helpers.

### Rationale
- **Temporal Monotonicity**: UUIDv7 embeds a 48-bit millisecond timestamp in the high bits, guaranteeing time-ordered values.
- **Index Locality & Performance**: Unlike random UUIDv4 (`gen_random_uuid()`), which causes random page splits and B-Tree fragmentation under high write loads, UUIDv7 writes sequentially into leaf pages, drastically reducing WAL volume and page write amplification.
- **Constitutional Compliance**: Section 2 (Ley I, Art. 2) explicitly dictates `ledger_id (UUIDv7)`. Adopting it globally unifies primary key handling.
- **Native Engine Feature**: PostgreSQL 17/18 introduces `uuidv7()` into the engine core, rendering external extensions like `uuid-ossp` obsolete for ID generation.

---

## 2. Immutable Ledger Protection Pattern: Trigger vs Rule vs Table Privileges

### Decision
Implement a PL/pgSQL function (`fn_protect_immutable_ledger()`) bound to a `BEFORE UPDATE OR DELETE` trigger on `merchant_ledger` that unconditionally raises a `RESTRICTIVE EXCEPTION`:
```sql
RAISE EXCEPTION 'Financial Ledger Violation: UPDATE and DELETE operations on merchant_ledger are strictly prohibited by Constitutional Law I.'
    USING ERRCODE = 'integrity_constraint_violation';
```

### Rationale
- **Defense in Depth**: Even if application code has database credentials with write permissions, the database engine itself aborts any mutating transaction.
- **Auditing Certainty**: Meets Non-Negotiable Law I (Cero Pérdida Financiera) and Success Criteria SC-002 (100% of mutation attempts blocked).

---

## 3. Merchant Balance Cache, Rolling Debt & Currency Representation

### Decision
1. **COP Integer Convention**: In Colombia, the peso (COP) does not use centavos in commercial practice. Multiply-by-100 factors are prohibited. All COP fields use the suffix `_cop` and `BIGINT` integer representation (e.g. 500 COP is stored as 500).
2. **Fast Cache**: Store `current_balance_cop BIGINT NOT NULL DEFAULT 0` in `merchants`, updated strictly via an `AFTER INSERT` trigger (`fn_sync_merchant_balance()`) on `merchant_ledger`.
3. **Rolling Debt Model (*Saldo Rodante*)**: Monthly invoice settlements do not reset balance to 0. A payment creates a `CREDIT_PAYMENT` with `reference_id` of the invoice, reducing the accumulated debt by the paid amount, leaving unbilled transactions emitted after the billing cutoff as rolling pending debt.

### Rationale
- **Sub-Millisecond Checkout SLA (< 250ms)**: Ley III requires p99 < 250ms. Storing the verified balance directly on `merchants` allows $O(1)$ single-row index reads.
- **Constitutional Alignment**: Ley I prohibits application-level arbitrary mutations (`UPDATE merchants SET balance = ...`). Sizing debt through append-only ledger entries preserves mathematical certainty.

---

## 4. Multi-Tier Idempotency Enforcement in Ingestion

### Decision
Persist both `payload_hash VARCHAR(64) NOT NULL` (SHA-256) and `request_payload JSONB NOT NULL` in `compensations`, alongside the composite unique constraint:
```sql
CONSTRAINT uq_merchant_order UNIQUE (merchant_id, external_order_id)
```

### Rationale
- **Two-Way Idempotency Decision**:
  - If `(merchant_id, external_order_id)` exists:
    - If incoming `SHA-256(payload) == compensations.payload_hash`: return `200 OK` with existing order reference.
    - If incoming `SHA-256(payload) != compensations.payload_hash`: return `409 Conflict`.
- **Forensic Auditability**: The Gateway and admin panel can inspect the exact canonical JSON received without needing external logs.

---

## 5. Data Minimization & Privacy Directive: Elimination of `compensation_items`

### Decision
Exclude the `compensation_items` table completely from the database schema and API ingestion contract.

### Rationale
- **Privacy & Habeas Data**: Treetokens' mission is calculating and issuing carbon offset certificates, not indexing consumer retail purchases. Storing item-level cart contents (SKUs, product descriptions, item prices) creates unnecessary regulatory privacy exposure.
- **Ingestion SLA (< 250ms)**: Eliminating batch inserts for cart line items simplifies the write path to a single row insert in `compensations`, minimizing lock contention and disk I/O.
- **Architectural Simplicity**: Reduces relational complexity without compromising environmental or financial auditability.

---

## 6. Domain Enums and Canonical State Model

### Decision
Define explicit native PostgreSQL `ENUM` types for domain states:
- `merchant_status`: `'ACTIVE'`, `'INACTIVE'`, `'SUSPENDED'`
- `compensation_status`: `'PENDING'`, `'PROCESSING'`, `'COMPLETED'`, `'FAILED'`
- `email_status`: `'PENDING'`, `'SENT'`, `'FAILED'`
- `ledger_entry_type`: `'DEBIT_OFFSET'`, `'CREDIT_PAYMENT'`, `'ADJUSTMENT'`
- `user_role`: `'SUPERADMIN'`, `'STA_OPERATOR'`, `'MERCHANT_ADMIN'`, `'MERCHANT_VIEWER'`

---

## 7. Referential Integrity & Deletion Strategy

### Decision
Enforce `ON DELETE RESTRICT` across all foreign keys pointing to master entities (`merchants`, `projects`, `users`) from transactional and ledger tables (`compensations`, `merchant_ledger`). Enforce logical deactivation via status enums (`merchant_status`, `is_active`).

---

## 8. Deployment Strategy

### Decision
Organize database deployment artifacts into clean, idempotent scripts:
1. `database/ddl.sql`: Complete DDL schema (extensions, enums, 7 tables, triggers, indexes, views).
2. `database/seed.sql`: Canonical seed data for demo merchant (500 COP offset), API key, 2 projects, and superadmin.
3. `database/verify.sql`: Verification queries testing constraints, triggers, idempotency, rolling debt, and performance.
4. `database/README.md`: Step-by-step pgAdmin 4 graphical and CLI deployment documentation.
