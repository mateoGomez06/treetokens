# Tasks: API de Ingesta Transaccional (Ingestion API)

**Branch**: `002-ingestion-api` | **Date**: 2026-12-01  
**Input**: Design documents from `specs/002-ingestion-api/`  
**Prerequisites**: [spec.md](file:///c:/Users/mgomez/Documents/STA/Treetokens/specs/002-ingestion-api/spec.md), [plan.md](file:///c:/Users/mgomez/Documents/STA/Treetokens/specs/002-ingestion-api/plan.md), [CONSTITUTION.md](file:///c:/Users/mgomez/Documents/STA/Treetokens/.specify/CONSTITUTION.md), [ddl.sql](file:///c:/Users/mgomez/Documents/STA/Treetokens/database/ddl.sql)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Inicializar la estructura del microservicio `services/ingestion-api/`, configuración TypeScript 5 estricta (8 banderas constitucionales), Jest + ts-jest y plantilla de entorno.

- [x] T001 Create hexagonal directory layout under `services/ingestion-api/` (`src/domain/`, `src/application/`, `src/infrastructure/`, `tests/unit/`, `tests/integration/`, `scripts/`)
- [x] T002 Initialize `services/ingestion-api/package.json` with Node 20 engine, Fastify 5, Zod, `pg`, TypeScript 5, `tsx`, Jest, `ts-jest`, and scripts (`dev`, `build`, `start`, `typecheck`, `test`, `test:coverage`, `simulate`)
- [x] T003 [P] Configure `services/ingestion-api/tsconfig.json` enforcing all 8 constitutional strict flags (`strict`, `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`)
- [x] T004 [P] Configure `services/ingestion-api/jest.config.ts` with `ts-jest` and mandatory `>= 85%` coverage thresholds on `src/domain/crypto/**`, `src/domain/schemas/**`, and `src/application/use-cases/**`
- [x] T005 [P] Create `services/ingestion-api/.env.example` documenting `NODE_ENV`, `PORT`, `DATABASE_URL`, `SECRET_DECRYPTOR_PROVIDER`, `LOCAL_ENCRYPTION_KEY`, `GCP_KMS_KEY_NAME`, `EVENT_PUBLISHER_PROVIDER`, `GCP_PUBSUB_TOPIC`, and `LOG_LEVEL` (zero real secrets)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Construir el núcleo de dominio (entidades, errores tipados, esquemas Zod `.strict()`, criptografía HMAC + canonical JSON), los 4 puertos de aplicación y los adaptadores base de infraestructura necesarios antes de las historias de usuario.

**⚠️ CRITICAL**: Ninguna historia de usuario puede comenzar hasta completar esta fase.

- [x] T006 [P] Define domain entities and value types in `services/ingestion-api/src/domain/entities/merchant-auth.ts`, `services/ingestion-api/src/domain/entities/compensation.ts`, and `services/ingestion-api/src/domain/entities/events.ts`
- [x] T007 [P] Implement typed domain error hierarchy (`UnauthorizedError`, `ForbiddenError`, `ValidationError`, `ConflictError`, `NotFoundError`, `NoActiveProjectError`, `InfrastructureError`) in `services/ingestion-api/src/domain/errors/domain-error.ts`
- [x] T008 [P] Implement deterministic recursive canonical JSON serializer and SHA-256 `computePayloadHash()` in `services/ingestion-api/src/domain/crypto/canonical-json.ts`
- [x] T009 [P] Implement HMAC-SHA256 verifier (`parseTimestampUtc`, ±300s anti-replay window, canonical string `timestamp.METHOD.path.rawBody`, `crypto.timingSafeEqual` with safe hex/length guards) in `services/ingestion-api/src/domain/crypto/hmac-verifier.ts`
- [x] T010 [P] Implement Zod `.strict()` DTO and header schemas (`CompensationRequestSchema`, `CustomerSchema`, `ExternalOrderIdParamSchema`, `HmacHeadersSchema`) in `services/ingestion-api/src/domain/schemas/compensation.schema.ts` and `services/ingestion-api/src/domain/schemas/headers.schema.ts`
- [x] T011 [P] Define hexagonal application ports in `services/ingestion-api/src/application/ports/merchant-auth.repository.ts`, `services/ingestion-api/src/application/ports/compensation.repository.ts`, `services/ingestion-api/src/application/ports/secret-decryptor.ts`, and `services/ingestion-api/src/application/ports/event-publisher.ts`
- [x] T012 Implement Zod-validated runtime environment loader with fail-fast production guard in `services/ingestion-api/src/infrastructure/config/env.ts`
- [x] T013 [P] Implement PostgreSQL connection pool factory and `SELECT 1` health helper in `services/ingestion-api/src/infrastructure/postgres/pool.ts`
- [x] T014 [P] Implement `LocalSecretDecryptor` (AES-256-GCM local + `vault:v1:aes256gcm:<base64>` seed format strictly when `NODE_ENV !== 'production'`) in `services/ingestion-api/src/infrastructure/security/local-secret-decryptor.ts` and Cloud KMS adapter contract in `services/ingestion-api/src/infrastructure/security/kms-secret-decryptor.ts`
- [x] T015 [P] Implement `LocalEventPublisher` (in-memory structured storage + Pino log) in `services/ingestion-api/src/infrastructure/messaging/local-event-publisher.ts` and Pub/Sub adapter contract in `services/ingestion-api/src/infrastructure/messaging/pubsub-event-publisher.ts`
- [x] T016 Implement Fastify 5 typed module augmentation (`rawBody`, `rawBodyParseError`), global HTTP error handler (`400/401/403/404/409/500/503`), and server factory with Pino secret redaction in `services/ingestion-api/src/infrastructure/http/fastify-types.ts`, `services/ingestion-api/src/infrastructure/http/error-handler.ts`, and `services/ingestion-api/src/infrastructure/http/server.ts`

**Checkpoint**: Núcleo de dominio, puertos, seguridad criptográfica y servidor base listos. Las historias de usuario pueden implementarse secuencialmente o en paralelo.

---

## Phase 3: User Story 1 - Ingesta Segura de Compensaciones con Autenticación HMAC y Validación Estricta (Priority: P1) 🎯 MVP

**Goal**: Habilitar `POST /v1/compensations` con el pipeline estricto de 4 pasos de autenticación/autorización (anti-replay ±300s `401`, lookup API Key `401`, estado manual `ACTIVE` `403`, HMAC `timingSafeEqual` `401`), validación Zod `.strict()` (`400`), cálculo de `cost_merchant_cop` en servidor, selección del proyecto activo por defecto, persistencia `PENDING` (`fx_rate = NULL`, `kg_co2_offset = NULL`) y publicación asíncrona de evento retornando `202 Accepted`.

**Independent Test**: Enviar peticiones `POST /v1/compensations` con llaves Live/Sandbox válidas, timestamps expirados, firmas alteradas, merchant suspendido y campos extra (`items`/`sku`), verificando códigos HTTP exactos (`202`, `401`, `403`, `400`), persistencia en PostgreSQL y evento publicado.

### Tests for User Story 1

- [x] T017 [P] [US1] Write unit tests for `canonical-json.ts` (key ordering invariance, nested objects, SHA-256 hex digest) in `services/ingestion-api/tests/unit/domain/canonical-json.spec.ts`
- [x] T018 [P] [US1] Write deterministic unit tests (with fake timers/clock injection) for `hmac-verifier.ts` (Epoch & ISO-8601 UTC parsing, ±300s boundary accept/reject, `timingSafeEqual`, invalid hex/length mismatch) in `services/ingestion-api/tests/unit/domain/hmac-verifier.spec.ts`
- [x] T019 [P] [US1] Write unit tests for `CompensationRequestSchema` (valid payloads, defaults `bonos_quantity=1`/`certificate_language='es'`, optional `country`, strict rejection of extra fields `items`/`sku`/`cost_merchant_cop` and invalid types) in `services/ingestion-api/tests/unit/domain/compensation.schema.spec.ts`
- [x] T020 [P] [US1] Write unit tests for `LocalSecretDecryptor` (seed `vault:v1:aes256gcm:<b64>`, real local AES-256-GCM encrypt/decrypt, production guard rejection) in `services/ingestion-api/tests/unit/infrastructure/local-secret-decryptor.spec.ts`
- [x] T021 [P] [US1] Write unit tests for `AuthenticateMerchantUseCase` verifying strict 4-step order (`401` replay → `401` key not found/expired → `403` suspended/inactive → `401` bad HMAC → success) in `services/ingestion-api/tests/unit/application/authenticate-merchant.use-case.spec.ts`

### Implementation for User Story 1

- [x] T022 [US1] Implement `AuthenticateMerchantUseCase` enforcing strict 4-step validation order and audit warning logs in `services/ingestion-api/src/application/use-cases/authenticate-merchant.use-case.ts`
- [x] T023 [US1] Implement `PgMerchantAuthRepository` querying `merchant_api_keys JOIN merchants` aligned to `database/ddl.sql` with safe `BIGINT` conversion in `services/ingestion-api/src/infrastructure/postgres/pg-merchant-auth.repository.ts`
- [x] T024 [US1] Implement `PgCompensationRepository` (`findDefaultActiveProjectId`, `findByIdempotencyKey`, `insertPending` inserting `status='PENDING'`, `fx_rate=NULL`, `kg_co2_offset=NULL`) in `services/ingestion-api/src/infrastructure/postgres/pg-compensation.repository.ts`
- [x] T025 [US1] Implement core new-order ingestion flow in `IngestCompensationUseCase` (server-side `cost_merchant_cop = merchant.cost_per_offset_cop * bonos_quantity`, default active project lookup, `payload_hash`, persistence, `EventPublisher.publishCompensationRequested`) in `services/ingestion-api/src/application/use-cases/ingest-compensation.use-case.ts`
- [x] T026 [US1] Wire `POST /v1/compensations` route capturing `rawBody`, authenticating before JSON validation, invoking `IngestCompensationUseCase`, and mapping HTTP `202 Accepted` in `services/ingestion-api/src/infrastructure/http/routes/compensations.route.ts`

**Checkpoint**: MVP de ingesta segura y validada completamente funcional y verificable de manera independiente.

---

## Phase 4: User Story 2 - Idempotencia Bicapa Sandbox-Safe y Tolerancia a Concurrencia (Priority: P1)

**Goal**: Garantizar idempotencia determinista por `(merchant_id, is_test, external_order_id)` + `payload_hash` (`200 OK` vs `409 Conflict`), aislamiento total entre Sandbox y Live, y resolución segura de condiciones de carrera concurrentes ante `unique_violation` (`23505`).

**Independent Test**: Ejecutar pruebas unitarias y de integración HTTP simulando reintentos idénticos (`200 OK`, sin segundo evento publicado), payloads modificados (`409 Conflict`), colisiones concurrentes `23505` (resueltas a `200 OK` o `409 Conflict`) y coexistencia del mismo `external_order_id` entre Live y Sandbox (`202 Accepted`).

### Tests for User Story 2

- [x] T027 [P] [US2] Write comprehensive unit tests for `IngestCompensationUseCase` covering new creation (`202`), identical retry (`200`, no duplicate event), payload mismatch (`409`), concurrent `UNIQUE_VIOLATION` (`23505`) resolved to `200` and `409`, sandbox/live isolation, and missing active project (`503`) in `services/ingestion-api/tests/unit/application/ingest-compensation.use-case.spec.ts`

### Implementation for User Story 2

- [x] T028 [US2] Complete two-tier idempotency logic and `UNIQUE_VIOLATION` (`23505`) race-condition recovery in `services/ingestion-api/src/application/use-cases/ingest-compensation.use-case.ts` and `services/ingestion-api/src/infrastructure/postgres/pg-compensation.repository.ts`
- [x] T029 [US2] Map idempotent replay result (`200 OK`) vs newly created result (`202 Accepted`) vs conflict (`409 Conflict`) in `services/ingestion-api/src/infrastructure/http/routes/compensations.route.ts`

**Checkpoint**: Ley II (Idempotencia Multicapa Capa 1) verificada al 100%, incluyendo race conditions y aislamiento sandbox-safe.

---

## Phase 5: User Story 3 - Consulta Autenticada del Estado de Compensaciones (Priority: P2)

**Goal**: Exponer `GET /v1/compensations/:external_order_id` autenticado con el mismo pipeline HMAC (`raw_body_string = ""`), retornando `200 OK` filtrado estrictamente por `(merchant_id, is_test, external_order_id)` o `404 Not Found`.

**Independent Test**: Enviar peticiones `GET /v1/compensations/:external_order_id` firmadas con `raw_body_string = ""` para órdenes existentes en Live/Sandbox (`200 OK`), órdenes inexistentes o en entorno opuesto (`404 Not Found`) y merchant suspendido (`403 Forbidden`).

### Tests for User Story 3

- [x] T030 [P] [US3] Write unit tests for `GetCompensationStatusUseCase` (found `200`, not found `404`, tenant & `is_test` isolation) in `services/ingestion-api/tests/unit/application/get-compensation-status.use-case.spec.ts`

### Implementation for User Story 3

- [x] T031 [US3] Implement `GetCompensationStatusUseCase` in `services/ingestion-api/src/application/use-cases/get-compensation-status.use-case.ts`
- [x] T032 [US3] Add `GET /v1/compensations/:external_order_id` route reusing `AuthenticateMerchantUseCase` (`rawBody = ""`) and validating `external_order_id` param in `services/ingestion-api/src/infrastructure/http/routes/compensations.route.ts`

**Checkpoint**: Ciclo completo de ingesta (`POST`) y trazabilidad (`GET`) autenticado con HMAC y aislado por entorno.

---

## Phase 6: User Story 4 - Observabilidad de Salud, Simulación Local y Preparación para Cloud Run (Priority: P2)

**Goal**: Completar `GET /health` con verificación `SELECT 1`, el punto de entrada `main.ts` con graceful shutdown y composición de adaptadores, la suite de integración HTTP, el simulador de tienda local de 8 escenarios (`scripts/simulate-store.ts`) y la contenerización multi-stage para Cloud Run.

**Independent Test**: Levantar el servidor contra PostgreSQL 18 local, confirmar `GET /health` (`200 OK`), ejecutar `scripts/simulate-store.ts` verificando los 8 escenarios en verde y comprobar `Dockerfile` + `main.ts`.

### Tests for User Story 4

- [x] T033 [P] [US4] Write HTTP contract & integration tests via `fastify.inject()` covering `/health` (`200`/`503`), `POST /v1/compensations` (`202`/`200`/`409`/`400`/`401`/`403`, malformed JSON after auth), and `GET /v1/compensations/:external_order_id` (`200`/`404`/`401`) in `services/ingestion-api/tests/integration/http-server.spec.ts`

### Implementation for User Story 4

- [x] T034 [P] [US4] Implement `GET /health` route executing `SELECT 1` and returning `200 OK` / `503 Service Unavailable` in `services/ingestion-api/src/infrastructure/http/routes/health.route.ts`
- [x] T035 Implement composition root `services/ingestion-api/src/infrastructure/main.ts` wiring Postgres pool, selected `SecretDecryptor` (Local vs KMS) and `EventPublisher` (Local vs PubSub), binding `0.0.0.0:PORT` with graceful `SIGINT`/`SIGTERM` shutdown
- [x] T036 [P] [US4] Implement local store simulator `services/ingestion-api/scripts/simulate-store.ts` asserting all 8 scenarios against local API + `seed.sql` (Live `202`, Sandbox `202`, Idempotent retry `200`, Conflict `409`, Extra payload `400`, Invalid signature `401`, Expired timestamp `401`, GET status `200`)
- [x] T037 [P] [US4] Create Cloud Run-ready multi-stage `services/ingestion-api/Dockerfile` (Node 20 Alpine, builder + pruned production runtime, non-root user, `PORT` env, zero secrets) and `services/ingestion-api/.dockerignore`

**Checkpoint**: Servicio listo para ejecución local, validación E2E automatizada y despliegue en Google Cloud Run.

---

## Phase 7: Polish & Constitutional Verification

**Purpose**: Verificación integral de compilación estricta, cobertura constitucional, pruebas E2E contra PostgreSQL 18 y auditoría de cero `any` / cero secretos.

- [x] T038 Verify strict TypeScript compilation (`npx tsc --noEmit`) and audit zero occurrences of `any` across `services/ingestion-api/src/` and `services/ingestion-api/tests/`
- [x] T039 Execute full Jest suite with coverage (`npm run test:coverage`) verifying `>= 85%` coverage on all critical modules (crypto/HMAC, Zod schemas, idempotency, use cases)
- [x] T040 Run end-to-end validation against local PostgreSQL 18 (`treetokens_db`) executing `GET /health` and `scripts/simulate-store.ts` (8/8 scenarios passing) and verify p99 latency < 250ms

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: Sin dependencias — inicia inmediatamente.
- **Phase 2 (Foundational)**: Depende de Phase 1 — **BLOQUEA** todas las historias de usuario (US1–US4).
- **Phase 3 (US1 — P1 MVP)**: Depende de Phase 2.
- **Phase 4 (US2 — P1 Idempotencia)**: Depende de Phase 3 (`IngestCompensationUseCase` y `PgCompensationRepository`).
- **Phase 5 (US3 — P2 Consulta GET)**: Depende de Phase 2 y reutiliza `AuthenticateMerchantUseCase` (T022) y `PgCompensationRepository` (T024).
- **Phase 6 (US4 — P2 Health, Simulador y Cloud Run)**: Depende de Phases 3–5 para `main.ts`, integración completa y `simulate-store.ts` (T034 y T037 pueden ejecutarse en paralelo tras Phase 2).
- **Phase 7 (Polish & Verification)**: Depende de todas las fases anteriores.

### Parallel Opportunities

- **Phase 1**: T003, T004 y T005 en paralelo tras T001–T002.
- **Phase 2**: T006–T011 (dominio y puertos) en paralelo; T013–T015 (adaptadores de infraestructura) en paralelo.
- **Phase 3**: T017–T021 (pruebas unitarias de dominio y auth) en paralelo.
- **Phase 6**: T033, T034, T036 y T037 en paralelo una vez disponibles las rutas.

---

## Notes

- **Total de tareas**: 40 tareas (`T001`–`T040`) estructuradas en 7 fases (`T001`–`T039` completadas; `T040` pendiente de verificación E2E contra `treetokens_db`).
- **Alineación Constitucional**: Cada tarea respeta estrictamente las 4 Leyes Arquitectónicas, los estándares criptográficos (Sec 3), las 8 banderas TypeScript sin `any` (Sec 4.1) y el umbral Jest `>= 85%` (Sec 4.2).
