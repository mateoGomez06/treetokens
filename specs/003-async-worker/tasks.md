# Tasks: Worker de Compensaciones

**Input**: Design documents from `/specs/003-async-worker/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Incluidas. La Constitución (sec. 4.2) exige una cobertura de 85 % o más, y la spec pide simuladores para las pruebas (FR-023).

**Organization**: Por historia de usuario. Todo se construye y se prueba con simuladores; solo T056 usa los servicios reales.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin tareas previas pendientes en su grupo)
- **[Story]**: historia de usuario a la que pertenece

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Crear el servicio con las mismas herramientas de `services/ingestion-api/`.

- [X] T001 Crear `services/async-worker/package.json` con Node 20, Fastify 5, Zod 3, `pg` 8, `dotenv` y los scripts `dev`, `build`, `start`, `typecheck`, `test`, `test:coverage`, `simulate` y `reprocess`; crear las carpetas del plan e instalar dependencias
- [X] T002 [P] Crear `services/async-worker/tsconfig.json` con las 8 banderas estrictas y `services/async-worker/tsconfig.build.json`
- [X] T003 [P] Crear `services/async-worker/jest.config.ts` con `ts-jest` y cobertura mínima de 85 % global, en `src/domain/` y en `src/application/use-cases/`
- [X] T004 [P] Crear `services/async-worker/.env.example` con las variables de `contracts/worker-interfaces.contract.md` (sec. 4), sin claves y con los tres proveedores en `mock`
- [X] T005 [P] Crear `services/async-worker/Dockerfile` (Node 20 Alpine, varias etapas, usuario sin privilegios) y `services/async-worker/.dockerignore`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Base de datos, reglas de negocio puras, puertos y configuración segura.

**⚠️ CRITICAL**: Ninguna historia empieza antes de terminar esta fase.

- [X] T006 Agregar a `database/ddl.sql` las columnas `purchase_requested_at`, `step_attempts`, `next_attempt_at` y `locked_until` en `compensations`, con comentarios, y el índice parcial `idx_compensations_worker_due` (data-model.md, sec. 1); debe poder ejecutarse dos veces seguidas
- [X] T007 Agregar a `database/verify.sql` la prueba 11: columnas nuevas, valor inicial 0 de `step_attempts`, rechazo de valores negativos y existencia del índice
- [X] T008 [P] Definir los tipos de compensación, compra y evento de contingencia en `services/async-worker/src/domain/entities/compensation.ts`, `services/async-worker/src/domain/entities/purchase.ts` y `services/async-worker/src/domain/entities/dlq-event.ts`
- [X] T009 [P] Crear los esquemas Zod `.strict()` del evento y del sobre de Pub/Sub (datos en base64) en `services/async-worker/src/domain/schemas/event.schema.ts`
- [X] T010 [P] Implementar `KG_CO2_PER_BONO = 10`, el paso a toneladas sin errores de redondeo y la validación del mínimo en `services/async-worker/src/domain/offset-calculator.ts`
- [X] T011 [P] Implementar la deducción del paso (compra, compra incierta, certificado, correo, terminada) en `services/async-worker/src/domain/processing-step.ts` (data-model.md, sec. 2)
- [X] T012 [P] Implementar 5 intentos con esperas de 1, 5, 15 y 60 minutos ±20 %, con azar y reloj inyectables, en `services/async-worker/src/domain/retry-policy.ts`
- [X] T013 [P] Definir los puertos en `services/async-worker/src/application/ports/`: `compensation.repository.ts`, `carbon-offset-provider.ts` (según `contracts/climatetrade.contract.md`, sec. 3), `mailer.ts`, `fx-rate-provider.ts` y `clock.ts`
- [X] T014 Implementar la configuración con Zod en `services/async-worker/src/infrastructure/config/env.ts`: solo admite `APP_STAGE=preproduction`, el servidor de preproducción, la integración `prueba` y un `EMAIL_REDIRECT_TO` válido; exige las claves cuando el proveedor no es `mock`
- [X] T015 [P] Implementar la conexión y la revisión de salud en `services/async-worker/src/infrastructure/postgres/pool.ts`
- [X] T016 Implementar la reserva atómica de 3 minutos, la reserva por lotes con `FOR UPDATE SKIP LOCKED` y la liberación en `services/async-worker/src/infrastructure/postgres/pg-compensation.repository.ts` (data-model.md, sec. 4.1)
- [X] T017 [P] Implementar el servidor Fastify con `GET /health`, manejo de errores y registros sin claves ni datos personales en `services/async-worker/src/infrastructure/http/server.ts`
- [X] T018 [P] Probar cálculo, pasos, reintentos y esquemas en `services/async-worker/tests/unit/domain/`
- [X] T019 [P] Probar la configuración, incluido el rechazo de cada dato de producción, en `services/async-worker/tests/unit/infrastructure/env.spec.ts`
- [X] T020 [P] Crear `services/async-worker/tests/integration/helpers/test-database.ts`: usa `TEST_DATABASE_URL` con PostgreSQL 18, prepara una base exclusiva de pruebas y se niega a usar cualquier otra

**Checkpoint**: `npm run typecheck` y las pruebas de dominio pasan; `ddl.sql` y `verify.sql` pasan en PostgreSQL 18.

---

## Phase 3: User Story 1 - Comprar el bono y anotar el cobro (Priority: P1) 🎯 MVP

**Goal**: Cada orden pendiente termina con una sola compra y un solo cobro.

**Independent Test**: Una orden de 2 bonos queda `COMPLETED`, con 20 kg y 1.000 COP más de saldo; repetir el aviso no cambia nada.

### Tests for User Story 1

- [X] T021 [P] [US1] Probar compra correcta, orden repetida, orden `sta_test_`, tarifa de 0 COP y TRM no disponible en `services/async-worker/tests/unit/application/process-compensation.purchase.spec.ts`
- [X] T022 [P] [US1] Probar con PostgreSQL real 100 órdenes avisadas 3 veces en paralelo (100 compras, 100 cobros, diferencia de saldo 0) y la orden sin aviso en `services/async-worker/tests/integration/purchase-concurrency.spec.ts`

### Implementation for User Story 1

- [X] T023 [P] [US1] Implementar el simulador de ClimateTrade, con conteo de compras por referencia y todos los fallos del contrato, en `services/async-worker/src/infrastructure/climatetrade/mock-climatetrade.adapter.ts`
- [X] T024 [P] [US1] Implementar el simulador de TRM en `services/async-worker/src/infrastructure/fx/mock-fx-rate.adapter.ts`
- [X] T025 [P] [US1] Implementar la TRM oficial (fecha de Bogotá, memoria por día, máximo 5 días de antigüedad, límite de 10 s) en `services/async-worker/src/infrastructure/fx/trm-fx-rate.adapter.ts` y probarla en `services/async-worker/tests/unit/infrastructure/trm-fx-rate.spec.ts`
- [X] T026 [US1] Agregar a `services/async-worker/src/infrastructure/postgres/pg-compensation.repository.ts` la marca de compra iniciada, su borrado, el registro de compra y cobro en una transacción (data-model.md, sec. 4.2) y el cierre de órdenes de prueba
- [X] T027 [US1] Implementar la compra en `services/async-worker/src/application/use-cases/process-compensation.use-case.ts`: reservar, calcular, obtener TRM, marcar, comprar y registrar; si el resultado no es una compra confirmada, no registrar cobro
- [X] T028 [US1] Implementar el barrido (20 órdenes, 5 en paralelo, límite de 50 s, espera de 60 s para órdenes nuevas) en `services/async-worker/src/application/use-cases/sweep-due-compensations.use-case.ts`
- [X] T029 [US1] Implementar `POST /pubsub/compensation-requested` y `POST /tasks/sweep` en `services/async-worker/src/infrastructure/http/routes/worker.route.ts` y probar sus respuestas en `services/async-worker/tests/integration/http-server.spec.ts`
- [X] T030 [US1] Unir las piezas en `services/async-worker/src/infrastructure/main.ts`: elegir proveedores, activar el temporizador local y cerrar de forma ordenada
- [X] T031 [P] [US1] Implementar el adaptador real, solo con campos documentados, en `services/async-worker/src/infrastructure/climatetrade/climatetrade-http.adapter.ts`, y probar cada fila de research.md (sec. 3) con `fetch` simulado en `services/async-worker/tests/unit/infrastructure/climatetrade-http.spec.ts`

**Checkpoint**: Una orden creada con la API de Ingesta local queda comprada y cobrada en el simulador.

---

## Phase 4: User Story 2 - Entregar el certificado al comprador (Priority: P1)

**Goal**: El comprador recibe un único correo con su certificado y en su idioma.

**Independent Test**: Una orden comprada genera un correo correcto; si el correo falla, la compra y el cobro no cambian.

### Tests for User Story 2

- [X] T032 [P] [US2] Probar envío único, certificado tardío, correo fallido y reintento solo del correo en `services/async-worker/tests/unit/application/process-compensation.email.spec.ts`

### Implementation for User Story 2

- [X] T033 [P] [US2] Implementar la neutralización de HTML en `services/async-worker/src/domain/html-escape.ts` y probarla en `services/async-worker/tests/unit/domain/html-escape.spec.ts`
- [X] T034 [P] [US2] Implementar el simulador de correo en `services/async-worker/src/infrastructure/email/mock-mailer.adapter.ts`
- [X] T035 [US2] Crear el correo en español e inglés (nombre, kg, enlace del certificado, `[PRUEBA]` en el asunto) en `services/async-worker/src/application/templates/certificate-email.ts` y probarlo, incluido el nombre `<script>`, en `services/async-worker/tests/unit/application/certificate-email.spec.ts`
- [X] T036 [P] [US2] Implementar Brevo (clave de idempotencia, etiquetas, consulta de envíos inciertos después de 14 minutos, límite de 15 s) en `services/async-worker/src/infrastructure/email/brevo-mailer.adapter.ts` y probarlo con `fetch` simulado en `services/async-worker/tests/unit/infrastructure/brevo-mailer.spec.ts`
- [X] T037 [US2] Agregar a `services/async-worker/src/infrastructure/postgres/pg-compensation.repository.ts` el registro del certificado y del correo enviado
- [X] T038 [US2] Agregar los pasos de certificado y correo a `services/async-worker/src/application/use-cases/process-compensation.use-case.ts`, sin tocar la compra ni el cobro

**Checkpoint**: El ciclo completo, de orden pendiente a correo enviado, funciona con simuladores.

---

## Phase 5: User Story 3 - Reintentar y dejar visibles los fallos (Priority: P1)

**Goal**: Los fallos temporales se resuelven solos y los definitivos quedan en `dlq_events`.

**Independent Test**: Con ClimateTrade caído, la orden se completa al volver el servicio; si no vuelve, queda 1 evento tras 5 intentos y se puede reprocesar.

### Tests for User Story 3

- [X] T039 [P] [US3] Probar recuperación, 5 intentos agotados, rechazo definitivo y compra incierta (encontrada, no encontrada, imposible de comprobar) en `services/async-worker/tests/unit/application/process-compensation.failures.spec.ts`
- [X] T040 [P] [US3] Probar con PostgreSQL real que cada fallo crea un solo evento y que el reproceso no duplica compras ni cobros en `services/async-worker/tests/integration/contingency.spec.ts`

### Implementation for User Story 3

- [X] T041 [US3] Agregar a `services/async-worker/src/infrastructure/postgres/pg-compensation.repository.ts` la programación de reintentos y el paso a contingencia en una transacción (data-model.md, sec. 4.3)
- [X] T042 [US3] Agregar a `services/async-worker/src/application/use-cases/process-compensation.use-case.ts` los reintentos por paso, los códigos de error y la comprobación de compras inciertas: comprar de nuevo solo si se confirma que la anterior no existe
- [X] T043 [US3] Implementar los avisos ilegibles o de órdenes inexistentes y la cola de fallidos en `services/async-worker/src/application/use-cases/handle-dead-letter.use-case.ts`, con su ruta `POST /pubsub/dead-letter` en `services/async-worker/src/infrastructure/http/routes/worker.route.ts`
- [X] T044 [US3] Implementar el reproceso, con `--outcome` obligatorio en compras inciertas y operador autorizado, en `services/async-worker/src/application/use-cases/reprocess-dlq-event.use-case.ts`, y probarlo en `services/async-worker/tests/unit/application/reprocess-dlq-event.spec.ts`
- [X] T045 [US3] Crear el comando de reproceso en `services/async-worker/scripts/reprocess-dlq.ts` (`contracts/worker-interfaces.contract.md`, sec. 3)

**Checkpoint**: Ninguna orden se pierde; toda orden fallida tiene causa visible y se puede reprocesar.

---

## Phase 6: User Story 4 - Trabajar en preproducción sin riesgo (Priority: P1)

**Goal**: Es imposible comprar en producción o escribir a un comprador real por error.

**Independent Test**: Con cualquier dato de producción, el worker no arranca y explica el motivo; todos los correos van al buzón de pruebas.

### Tests for User Story 4

- [X] T046 [P] [US4] Probar con PostgreSQL real que el worker no arranca si `app.stage` falta o es distinto en `services/async-worker/tests/integration/stage-guard.spec.ts`
- [X] T047 [P] [US4] Probar que ClimateTrade y el correo reciben siempre `EMAIL_REDIRECT_TO` y nunca el correo del comprador en `services/async-worker/tests/unit/application/email-redirect.spec.ts`

### Implementation for User Story 4

- [X] T048 [US4] Implementar la revisión de `app.stage` en `services/async-worker/src/infrastructure/postgres/stage-guard.ts`
- [X] T049 [US4] Ejecutar esa revisión antes de abrir el servidor o el barrido en `services/async-worker/src/infrastructure/main.ts` y antes de actuar en `services/async-worker/scripts/reprocess-dlq.ts`
- [X] T050 [US4] Aplicar la redirección de correos en un único punto, `services/async-worker/src/application/use-cases/process-compensation.use-case.ts`, para la compra y el certificado

**Checkpoint**: Las cuatro historias funcionan juntas con simuladores.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T051 Crear la simulación de los 11 escenarios del quickstart, con reloj adelantado y revisión de saldos, en `services/async-worker/scripts/simulate-worker.ts`
- [X] T052 Ejecutar las secciones 2, 3 y 4 de `specs/003-async-worker/quickstart.md` y corregir lo que falle: tipos, cobertura de 85 % o más, 11 de 11 escenarios
- [X] T053 [P] Actualizar `README.md` y `database/README.md` con el worker, las columnas nuevas y el número de pruebas
- [X] T054 [P] Actualizar `specs/001-postgres-database-schema/data-model.md` y `specs/001-postgres-database-schema/contracts/database-schema.contract.md` con las columnas nuevas y el contrato vigente del worker
- [X] T055 [P] Construir la imagen de `services/async-worker/Dockerfile` y comprobar `GET /health`
- [ ] T056 **BLOQUEADA** por el error `500` de ClimateTrade: hacer la compra y el correo de ensayo de la sección 5 de `specs/003-async-worker/quickstart.md`, y registrar el resultado en `specs/003-async-worker/contracts/climatetrade.contract.md`. Requiere autorización para cada compra

---

## Dependencies & Execution Order

```text
Fase 1 → Fase 2 → US1 ─┬→ US2 ─┐
                       ├→ US3 ─┼→ Fase 7
                       └→ US4 ─┘
```

- **US1** es la base de las demás.
- **US2, US3 y US4** dependen de US1, no entre sí. Las tres modifican `process-compensation.use-case.ts`, así que con una sola persona conviene el orden US2 → US3 → US4.
- **T056** es la única tarea que necesita servicios reales. No bloquea a ninguna otra.

### Dentro de cada historia

Pruebas → simuladores → repositorio → caso de uso → rutas y comandos.

## Parallel Example

```text
Fase 2:  T008, T009, T010, T011, T012, T013
US1:     T021, T022, T023, T024, T025, T031
US2:     T032, T033, T034, T036
US3:     T039, T040
US4:     T046, T047
Cierre:  T053, T054, T055
```

## Implementation Strategy

1. **MVP**: fases 1, 2 y 3. Una orden queda comprada y cobrada en el simulador.
2. **Ciclo completo**: US2 agrega el certificado.
3. **Operación segura**: US3 y US4.
4. **Cierre**: simulación completa y documentos. La compra real espera a T056.

El worker no se despliega ni usa servicios reales antes de terminar US3 y US4.
