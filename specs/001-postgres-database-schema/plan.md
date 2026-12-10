# Implementation Plan: PostgreSQL Database Schema & Persistence Layer

**Branch**: `001-postgres-database-schema` | **Date**: 2026-09-24 | **Spec**: [spec.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/spec.md)

**Input**: Feature specification from `/specs/001-postgres-database-schema/spec.md` defining PostgreSQL 18 DDL schema, seed dataset, and pgAdmin 4 deployment guide under Constitution v1.0.0.

---

## Summary

Deliver the foundational persistence layer for the Treetokens platform on PostgreSQL 18. The implementation consists of a unified DDL schema (`ddl.sql`), canonical test seed data (`seed.sql`), an automated SQL test suite (`verify.sql`), and comprehensive deployment documentation in `database/README.md` for both pgAdmin 4 (GUI) and `psql` (CLI). 

The architecture strictly satisfies the four non-negotiable Constitutional Laws and technical directives:
1. **Immutable Append-Only Ledger (`merchant_ledger`)**: Enforced via PL/pgSQL trigger, with rolling debt (*saldo rodante*) and monthly invoice settlements.
2. **COP Integer Convention (`_cop`)**: Direct integer representation in Colombian Pesos without decimal fractions or centavo factors.
3. **Data Minimization & Privacy**: Exclusion of consumer shopping cart items (`compensation_items`), persisting only order-level metadata.
4. **Multi-Tier Idempotency**: Unique constraint `(merchant_id, external_order_id)` combined with SHA-256 `payload_hash` in `compensations`.
5. **High-Performance Cached Balance**: Sub-millisecond $O(1)$ reads on `merchants.current_balance_cop` enabling checkout latencies < 250ms.
6. **Resilience & DLQ**: Centralized dead-letter repository (`dlq_events`).

---

## Technical Context

**Language/Version**: SQL (PostgreSQL 18 DDL / PL/pgSQL)  
**Primary Dependencies**: PostgreSQL 18 relational engine, `pgcrypto` extension (for bcrypt password hashing), pgAdmin 4  
**Storage**: PostgreSQL 18 database (`treetokens_db`) on Cloud SQL / Local Docker / Dedicated Server  
**Testing**: SQL validation suite (`database/verify.sql`) executing transactional constraint, trigger, rolling debt, and performance benchmarks via `psql`  
**Target Platform**: Linux (Google Cloud Run / Cloud SQL) and Windows/macOS developer environments running PostgreSQL 18  
**Project Type**: Relational Database Schema & Persistence Layer  
**Performance Goals**: 
- Complete DDL execution < 5.0 seconds on clean database (SC-001)
- Balance and last 50 ledger entries query < 10.0 milliseconds (SC-004)
- API key lookup index scan < 2.0 milliseconds to support global p99 checkout SLA < 250 milliseconds  
**Constraints**: 
- Absolute zero financial loss: 100% of mutation attempts (`UPDATE`/`DELETE`) on `merchant_ledger` blocked by database trigger (SC-002)
- Multi-tier idempotency: 100% rejection of conflicting duplicate orders via `(merchant_id, external_order_id)` and SHA-256 `payload_hash` (SC-003)
- Native PostgreSQL 18 `uuidv7()` as uniform primary key across all 7 core tables  
- Direct integer representation for all COP currency fields (`_cop`)
**Scale/Scope**: 7 tables, 5 domain enums, 3 trigger functions, 11 performance indexes, 1 audit reconciliation view, 1 dead-letter queue summary view  

---

## Constitution Check

*GATE: Evaluated against Constitution v1.0.0. Re-checked post-Phase 1 design.*

| Constitutional Principle / Law | Requirement in Feature | Design Compliance Status | Architectural Proof |
|---|---|---|---|
| **Ley I: Cero Pérdida Financiera & Ledger Inmutable** | Prohibición de mutaciones numéricas directas de saldo; libro mayor append-only con saldo rodante. | **PASS** | Trigger `trg_immutable_merchant_ledger` aborta `UPDATE`/`DELETE`. `merchants.current_balance_cop` se sincroniza exclusivamente vía trigger `AFTER INSERT` en `merchant_ledger`. |
| **Ley II: Idempotencia Multicapa** | Prevención estricta de doble cobro y colisión de órdenes. | **PASS** | Restricción única `uq_merchant_order (merchant_id, external_order_id)` complementada con `payload_hash VARCHAR(64)` y `request_payload JSONB` en `compensations`. |
| **Ley III: Desacoplamiento y SLA de Checkout (p99 < 250ms)** | La API no debe calcular sumatorias pesadas ni insertar tablas de items durante checkout. | **PASS** | `merchants.current_balance_cop` provee lectura $O(1)$; eliminación de `compensation_items` aligera la escritura; índice `idx_merchant_api_keys_lookup` garantiza autenticación HMAC < 2ms. |
| **Ley IV: Resiliencia, Backoff y DLQ** | Registro de contingencia para eventos fallidos sin descarte silencioso. | **PASS** | Tabla `dlq_events` almacena `payload_raw JSONB`, `error_stack`, `retry_count` y campos de conciliación asistida (`is_resolved`, `resolved_by`). |
| **Sec 3.1 - 3.4: Seguridad y Criptografía** | Manejo seguro de secretos, passwords y UUIDs. | **PASS** | Claves primarias `uuidv7()` nativas; `users.password_hash` con bcrypt vía `pgcrypto`; `merchant_api_keys.secret_key_encrypted` para almacenamiento de texto cifrado con Cloud KMS. |
| **Sec 5.2: Documentación Viva y Sincronización** | Cero spec drift entre especificación, diseño y DDL. | **PASS** | Diseño detallado en `data-model.md`, contratos en `/contracts/`, y guía de despliegue en `quickstart.md`. |

**Gate Status**: **ALL GATES PASS**. No architectural violations detected.

---

## Project Structure

### Documentation (this feature)

```text
specs/001-postgres-database-schema/
├── spec.md              # Feature specification with clarifications
├── plan.md              # Implementation plan (this file)
├── research.md          # Phase 0 decisions & alternatives
├── data-model.md        # Phase 1 complete schema design & ERD
├── quickstart.md        # Phase 1 deployment and verification guide
└── contracts/           # Phase 1 interface contracts
    ├── database-schema.contract.md # Service-to-DB interface contract
    └── seed-data.contract.md       # Canonical seed dataset contract
```

### Source Code (repository root)

```text
database/
├── ddl.sql       # Formal PostgreSQL 18 DDL script (enums, 7 tables, triggers, indexes, views)
├── seed.sql      # Canonical seed dataset (merchants, API keys, projects, superadmin)
├── verify.sql    # Automated SQL verification script testing triggers, rolling debt, and constraints
└── README.md     # Deployment guide and pgAdmin 4 execution walkthrough
```

**Structure Decision**: A dedicated `database/` directory at repository root containing the versioned, reproducible SQL scripts (`ddl.sql`, `seed.sql`, `verify.sql`) and `README.md`. This decouples the persistence layer from any specific backend runtime while enabling direct automation in CI/CD, pgAdmin 4 execution, or Docker compose local provisioning.

---

## Complexity Tracking

> **No constitutional violations exist. Table remains empty by design.**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| *None* | *None* | *None* |
