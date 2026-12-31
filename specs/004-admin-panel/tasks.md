# Tasks: Panel de Administración con datos reales

**Input**: Design documents from `/specs/004-admin-panel/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Incluidas. La Constitución exige una cobertura de 85 % o más (sec. 4.2) y Playwright en los recorridos principales (sec. 4.3).

**Organization**: Por historia de usuario y en cuatro entregas. STA revisa cada una antes de empezar la siguiente.

| Entrega | Historias | Fases | Estado |
|---|---|---|---|
| 1. Entrar y ver las órdenes | US1, US2 | 1 a 4 | Lista |
| 2. Resolver órdenes con error | US3 | 5 | Lista |
| 3. Deudas y pagos | US4 | 6 | Lista |
| 4. Comercios, usuarios y proyecto | US5, US6 | 7 y 8 | Pendiente |

## Format: `[ID] [P?] [Story] Description`

- **[P]**: se puede hacer en paralelo (archivos distintos, sin tareas previas pendientes en su grupo)
- **[Story]**: historia de usuario a la que pertenece

Las rutas sin carpeta inicial están dentro de `apps/admin-dashboard/`.

---

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Actualizar a Next.js 16 y React 19.3, y agregar `pg`, `zod` 4, `bcryptjs`, `server-only`, Jest y Playwright en `package.json`
- [X] T002 [P] Apartar en `src/prototype/` las pantallas con datos inventados, fuera de la aplicación y de la compilación
- [X] T003 [P] Configurar `tsconfig.json`, `tsconfig.jest.json`, `jest.config.ts` (85 %) y `playwright.config.ts`
- [X] T004 [P] Crear `.env.example`, `Dockerfile` (Node 24, sin privilegios) y `.dockerignore`
- [X] T005 [P] Agregar cabeceras de seguridad en `next.config.ts`, y apagar el registro de argumentos y los archivos automáticos de `next dev`

---

## Phase 2: Foundational (Blocking Prerequisites)

- [X] T006 Agregar 3 tablas, 3 columnas, 10 índices y el disparador de `admin_audit_log` en `database/ddl.sql`
- [X] T007 Agregar la prueba 12 en `database/verify.sql`
- [X] T008 [P] Validar la configuración en `src/server/infrastructure/config/env.ts`: solo preproducción, `https` y correo real fuera del equipo local
- [X] T009 [P] Crear la conexión, las transacciones y la comprobación de `app.stage` en `src/server/infrastructure/postgres/database.ts`
- [X] T010 Detener el arranque si algo no es de preproducción en `src/instrumentation.ts` y `src/server/startup.ts`
- [X] T011 [P] Definir permisos y meses de Colombia en `src/server/domain/`
- [X] T012 [P] Crear las bases de prueba en `tests/support/test-database.ts`

---

## Phase 3: User Story 1 - Entrar con una cuenta propia (Priority: P1) 🎯 MVP

**Goal**: Solo el equipo de STA entra, cada persona con su cuenta.

**Independent Test**: Abrir cualquier pantalla sin sesión, con una cuenta inactiva y con una válida: solo entra la última.

- [X] T013 [P] [US1] Probar ingreso, bloqueo, sesión y enlace de contraseña con PostgreSQL 18 en `tests/integration/access.spec.ts`
- [X] T014 [P] [US1] Definir las reglas de contraseña, sesión y bloqueo en `src/server/domain/access-policy.ts`
- [X] T015 [US1] Crear los casos de uso de ingreso y contraseña en `src/server/application/use-cases/`
- [X] T016 [US1] Crear el repositorio de cuentas en `src/server/infrastructure/postgres/pg-account.repository.ts`
- [X] T017 [P] [US1] Crear el envío del enlace, con Brevo y simulado, en `src/server/infrastructure/email/account-mailers.ts`
- [X] T018 [US1] Comprobar sesión y permiso en cada consulta y cada cambio en `src/server/session.ts`
- [X] T019 [US1] Crear las pantallas `login`, `recuperar` y `crear-contrasena` en `src/app/(acceso)/`
- [X] T020 [US1] Cerrar la sesión sin uso, sin que la actualización automática la renueve, en `src/components/SessionKeeper.tsx`
- [X] T021 [US1] Probar en el navegador el acceso, los rechazos y la recuperación en `tests/e2e/access.spec.ts`

---

## Phase 4: User Story 2 - Ver qué pasa con cada orden (Priority: P1) 🎯 MVP

**Goal**: Consultar las órdenes guardadas, sin cambiar nada.

**Independent Test**: Comparar una orden procesada por el worker con lo que muestra el panel.

- [X] T022 [P] [US2] Probar totales, filtros, páginas, búsqueda y detalle en `tests/integration/orders.spec.ts`
- [X] T023 [US2] Crear las consultas en `src/server/infrastructure/postgres/pg-order.reader.ts` y `src/server/queries/`
- [X] T024 [US2] Crear el menú, la barra superior y el aviso de preproducción en `src/components/`
- [X] T025 [US2] Crear el resumen del mes en `src/app/(panel)/page.tsx`
- [X] T026 [US2] Crear la lista y la búsqueda en `src/app/(panel)/compensaciones/page.tsx`
- [X] T027 [US2] Crear el detalle de la orden en `src/app/(panel)/compensaciones/[id]/page.tsx`
- [X] T028 [US2] Avisar cuando la base de datos falla en `src/app/error.tsx`
- [X] T029 [US2] Probar en el navegador en `tests/e2e/orders.spec.ts` y `tests/e2e/startup.spec.ts`
- [X] T030 [US2] Medir SC-005 con 100.000 órdenes en `tests/load/panel-load.ts`

**Checkpoint**: Entrega 1 lista para que STA la revise.

---

## Phase 5: User Story 3 - Resolver órdenes con error (Priority: P1)

**Goal**: Reintentar o cerrar una orden fallida sin ayuda técnica.

**Independent Test**: Provocar un fallo, reintentarlo desde el panel y comprobar una sola compra y un solo cobro.

- [X] T031 [US3] Devolver un código en cada rechazo del reproceso en `services/async-worker/src/application/use-cases/reprocess-dlq-event.use-case.ts`
- [X] T032 [US3] Crear `POST /admin/dlq-events/{id}/reprocess` en `services/async-worker/src/infrastructure/http/routes/admin.route.ts`, con registro de cambios
- [X] T033 [US3] Crear el cliente del worker en `src/server/infrastructure/worker/`. En las pruebas se usa el worker real con simuladores (`tests/support/worker-server.ts`)
- [X] T034 [US3] Crear las consultas y el cierre con motivo en `src/server/`
- [X] T035 [US3] Conectar la lista y el detalle en `src/app/(panel)/contingencia/` y borrar su prototipo
- [X] T036 [US3] Probar reintento, compra incierta y dos personas a la vez en `tests/integration/` y `tests/e2e/`

**Checkpoint**: Entrega 2 lista para que STA la revise.

---

## Phase 6: User Story 4 - Cobrar a los comercios (Priority: P2)

**Goal**: Ver cuánto debe cada comercio y registrar sus pagos.

**Independent Test**: Registrar un pago y comprobar que el saldo baja exactamente ese valor.

- [X] T037 [US4] Crear el estado de cuenta mensual y los movimientos en `src/server/`
- [X] T038 [US4] Crear el registro de pagos y ajustes, con su registro de cambios, en `src/server/`
- [X] T039 [US4] Conectar `src/app/(panel)/facturacion/` y borrar su prototipo
- [X] T040 [US4] Crear la descarga CSV en `src/app/api/facturacion/export/route.ts`
- [X] T041 [US4] Probar 50 pagos iguales en paralelo y la suma del CSV en `tests/integration/` y `tests/e2e/`

**Checkpoint**: Entrega 3 lista para que STA la revise.

---

## Phase 7: User Story 5 - Administrar comercios y sus llaves (Priority: P2)

**Goal**: Crear comercios, fijar tarifas, suspender y renovar llaves.

**Independent Test**: Crear un comercio y enviar una orden con su llave nueva.

- [ ] T042 [US5] Crear las llaves y su cifrado, local y KMS, en `src/server/infrastructure/security/`
- [ ] T043 [US5] Crear altas, cambios y suspensión, con su registro de cambios, en `src/server/`
- [ ] T044 [US5] Conectar `src/app/(panel)/comercios/` y borrar su prototipo
- [ ] T045 [US5] Probar una llave nueva contra la API de Ingesta en `tests/integration/` y `tests/e2e/`

---

## Phase 8: User Story 6 - Administrar usuarios y proyecto (Priority: P3)

**Goal**: Dar y quitar accesos, y elegir el año del proyecto.

**Independent Test**: Crear un operador, comprobar que no puede hacer tareas de administrador y desactivarlo.

- [ ] T046 [US6] Crear altas y cambios de usuarios, sin permitir quitar al último administrador, en `src/server/`
- [ ] T047 [US6] Crear la elección del proyecto en `src/server/`
- [ ] T048 [US6] Conectar `src/app/(panel)/configuracion/` y borrar su prototipo
- [ ] T049 [US6] Probar permisos por rol y el último administrador en `tests/integration/` y `tests/e2e/`

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T050 Borrar `src/prototype/`
- [ ] T051 Construir y probar la imagen de `Dockerfile`
- [ ] T052 Recorrer completo el [quickstart.md](quickstart.md) y comparar los datos de SC-001
- [ ] T053 Repetir la prueba de carga con todas las pantallas

---

## Dependencies & Execution Order

- Las fases 1 y 2 van antes que todo. La fase 3 va antes que las demás, porque ninguna pantalla existe sin sesión.
- Las fases 5, 6, 7 y 8 no dependen entre sí. Se siguen en orden para que STA revise una a la vez.
- Dentro de cada fase, las tareas marcadas con [P] se pueden hacer a la vez.

## Implementation Strategy

La entrega 1 ya es útil: el equipo entra y ve las órdenes sin poder cambiar nada. Cada entrega siguiente agrega su pantalla al menú solo cuando muestra datos reales.
