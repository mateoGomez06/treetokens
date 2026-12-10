# Tasks: PostgreSQL Database Schema & Persistence Layer

**Branch**: `001-postgres-database-schema` | **Date**: 2026-09-24  
**Input**: Design documents from `specs/001-postgres-database-schema/`  
**Prerequisites**: [plan.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/plan.md), [spec.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/spec.md), [research.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/research.md), [data-model.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/data-model.md), [database-schema.contract.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/contracts/database-schema.contract.md), [seed-data.contract.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/contracts/seed-data.contract.md), [quickstart.md](file:///C:/Users/mgomez/Documents/STA/Treetokens/specs/001-postgres-database-schema/quickstart.md)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish database project structure, base extensions, and automated SQL test runner harness.

- [X] T001 Create database directory structure in database/ per implementation plan
- [X] T002 Provision pgcrypto extension and updated_at trigger function in database/ddl.sql
- [X] T003 [P] Setup automated test framework and execution harness in database/verify.sql

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core domain types and parent catalog entities that MUST be complete before transactional and ledger user stories can begin.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T004 Define domain ENUM types (merchant_status, compensation_status, email_status, ledger_entry_type, user_role) in database/ddl.sql
- [X] T005 Create core merchants table with cached balance (current_balance_cop) and status in database/ddl.sql
- [X] T006 [P] Create merchant_api_keys table with KMS ciphertext storage in database/ddl.sql
- [X] T007 [P] Create certified projects catalog table in database/ddl.sql

**Checkpoint**: Core catalog foundation complete. User story implementation can now begin.

---

## Phase 3: User Story 1 - Aprovisionamiento Confiable del Almacén Transaccional (Priority: P1) 🎯 MVP

**Goal**: Deploy complete relational schema, extensions, and initial seed dataset (demo merchant, API key, 2 Amazon certified projects, and admin user) on PostgreSQL 18.

**Independent Test**: Execute DDL and seed scripts on clean database instance; verify all tables, enums, and initial records compile without errors.

- [X] T008 [US1] Implement automated verification test for table and extension provisioning in database/verify.sql
- [X] T009 [US1] Create baseline seed script with demo merchant tienda-demo (500 COP) and API credentials in database/seed.sql
- [X] T010 [P] [US1] Add certified ecological projects (CT-PRJ-AMZ-001, CT-PRJ-AMZ-002) to database/seed.sql
- [X] T011 [US1] Add automated verification test for seed catalog presence in database/verify.sql

**Checkpoint**: At this point, User Story 1 (MVP) is fully functional and verifiable independently.

---

## Phase 4: User Story 2 - Idempotencia Estricta en Registro de Compensaciones (Priority: P1)

**Goal**: Guarantee multi-tier idempotency for incoming e-commerce orders without storing cart line items, persisting SHA-256 `payload_hash` and raw order-level `request_payload JSONB` alongside composite uniqueness `(merchant_id, external_order_id)`.

**Independent Test**: Attempt duplicate order insertion with identical vs conflicting payloads and verify database rejection via unique constraint and hash check.

- [X] T012 [US2] Implement automated verification test for duplicate order collision in database/verify.sql
- [X] T013 [US2] Create compensations table with uq_merchant_order, payload_hash, and request_payload in database/ddl.sql
- [X] T014 [US2] Create performance B-Tree indexes for idempotency and status queries in database/ddl.sql

**Checkpoint**: User Story 2 is complete. Idempotency guarantees and privacy-preserving compensations model are fully functional.

---

## Phase 5: User Story 3 - Integridad y Auditoría del Libro Mayor Contable (Priority: P1)

**Goal**: Implement an immutable append-only ledger (`merchant_ledger`), blocking all UPDATE/DELETE commands via PL/pgSQL trigger, auto-syncing merchant rolling debt (`current_balance_cop`), and exposing audit reconciliation view.

**Independent Test**: Insert ledger entry and attempt UPDATE/DELETE, verify exception is raised, and verify `merchants.current_balance_cop` updates automatically and preserves rolling balance.

- [X] T015 [US3] Implement automated verification test for ledger immutability, balance auto-sync, and rolling debt in database/verify.sql
- [X] T016 [US3] Create merchant_ledger table with resulting_balance_cop and constraints in database/ddl.sql
- [X] T017 [US3] Implement fn_protect_immutable_ledger function and trigger blocking UPDATE and DELETE in database/ddl.sql
- [X] T018 [US3] Implement fn_sync_merchant_balance trigger updating merchants.current_balance_cop in database/ddl.sql
- [X] T019 [P] [US3] Create audit reconciliation view v_merchant_balance_audit in database/ddl.sql

**Checkpoint**: User Story 3 is complete. Constitutional Law I (Immutable Ledger with rolling debt) is strictly enforced at database engine level.

---

## Phase 6: User Story 4 - Resiliencia Operativa y Trazabilidad de Fallos en DLQ (Priority: P2)

**Goal**: Provide a centralized Dead Letter Queue repository (`dlq_events`) capturing unprocessable events, tracebacks, retry counts, and assisted resolution fields.

**Independent Test**: Insert failed event, query unresolved records, and execute assisted resolution update.

- [X] T020 [US4] Implement automated verification test for DLQ ingestion and resolution in database/verify.sql
- [X] T021 [US4] Create dlq_events table with JSONB payload, error metadata, and resolution timestamps in database/ddl.sql
- [X] T022 [US4] Create performance indexes on dlq_events for unresolved event queries in database/ddl.sql

**Checkpoint**: User Story 4 is complete. Asynchronous failure resilience and recovery repository are verified.

---

## Phase 7: User Story 5 - Control de Acceso y Gestión de Identidades (Priority: P2)

**Goal**: Manage backoffice administrators and merchant operators with RBAC roles (`SUPERADMIN`, `STA_OPERATOR`, `MERCHANT_ADMIN`, `MERCHANT_VIEWER`), active status, and bcrypt password hashing.

**Independent Test**: Insert user with bcrypt password hash via `pgcrypto` `crypt()`, verify password authentication and role assignment.

- [X] T023 [US5] Implement automated verification test for user RBAC and bcrypt password validation in database/verify.sql
- [X] T024 [US5] Create users table with email uniqueness, user_role enum, and active status in database/ddl.sql
- [X] T025 [US5] Add initial superadmin user (admin@savingtheamazon.org) with bcrypt password to database/seed.sql
- [X] T026 [US5] Add foreign key constraint linking dlq_events.resolved_by to users(id) in database/ddl.sql

**Checkpoint**: User Story 5 is complete. Identity and access management persistence is established.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Deployment documentation, performance benchmarks, and end-to-end verification.

- [X] T027 Implement performance benchmark query (<10ms for balance + 50 ledger entries) in database/verify.sql
- [X] T028 [P] Document pgAdmin 4 deployment instructions and CLI commands in database/README.md
- [X] T029 Execute end-to-end verification suite per quickstart.md against PostgreSQL 18 in database/verify.sql

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately.
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories.
- **User Stories (Phases 3-7)**: Depend on Foundational phase completion.
  - User Story 1 (P1 - Provisioning): Can execute immediately after Foundational.
  - User Story 2 (P1 - Idempotency & Compensations): Depends on `merchants` and `projects` (from Phase 2).
  - User Story 3 (P1 - Immutable Ledger): Depends on `merchants` (from Phase 2) and `compensations` (from Phase 4).
  - User Story 4 (P2 - DLQ): Depends on `merchants` (from Phase 2).
  - User Story 5 (P2 - Identity & Users): Can execute in parallel or after US1.
- **Polish (Phase 8)**: Depends on all user story phases being complete.

### Parallel Opportunities

- Within Phase 1: `T003` can run in parallel with `T002`.
- Within Phase 2: `T006` and `T007` can run in parallel after `T005`.
- Within Phase 3: `T010` can run in parallel with `T009`.
- Within Phase 5: `T019` can run in parallel with `T017` and `T018`.
- Within Phase 8: `T028` can run in parallel with `T027`.

---

## Parallel Execution Examples

### User Story 1 & 2 Parallel Flows

```bash
# Parallel test authoring for US1 and US2:
Task: "Implement automated verification test for table and extension provisioning in database/verify.sql"
Task: "Implement automated verification test for duplicate order collision in database/verify.sql"

# Parallel catalog seeding:
Task: "Add certified ecological projects (CT-PRJ-AMZ-001, CT-PRJ-AMZ-002) to database/seed.sql"
Task: "Create baseline seed script with demo merchant tienda-demo (500 COP) and API credentials in database/seed.sql"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (`database/` structure, `pgcrypto`, test harness).
2. Complete Phase 2: Foundational (enums, `merchants`, `merchant_api_keys`, `projects`).
3. Complete Phase 3: User Story 1 (`database/seed.sql` baseline data, table verification).
4. **STOP and VALIDATE**: Run `psql -d treetokens_db -f database/verify.sql` to confirm baseline schema compiles and seeds correctly.

### Incremental Delivery

1. Setup + Foundational → Core database objects ready.
2. US1 → Baseline database ready for local developer onboarding (MVP).
3. US2 → Compensations and multi-tier idempotency without cart line items.
4. US3 → Immutable ledger and trigger-synchronized balances with rolling debt model.
5. US4 → DLQ contingency table ready for event-driven Pub/Sub error handling.
6. US5 → User management and RBAC ready for Admin Dashboard authentication.
7. Polish → Complete pgAdmin 4 deployment guide and verified performance benchmark (<10ms).
