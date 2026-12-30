# Implementation Plan: Panel de Administración con datos reales

**Branch**: `003-async-worker` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/004-admin-panel/spec.md`

## Summary

El prototipo `apps/admin-dashboard/` pasa a trabajar con PostgreSQL. Conserva sus pantallas y pierde todos los datos inventados. La misma aplicación Next.js consulta la base de datos desde el servidor, con sesiones, permisos y registro de cambios propios.

El panel no compra bonos ni modifica órdenes. Para reintentar una orden con error se lo pide al worker, que ya tiene esa lógica probada. Esta fase funciona solo en preproducción y solo para el equipo de STA.

## Technical Context

**Language/Version**: TypeScript 5 estricto (8 banderas constitucionales, sin `any`); Node.js 24 LTS en el contenedor

**Primary Dependencies**: Next.js 16, React 19, Tailwind 3 y `lucide-react`, ya presentes. Se agregan `pg` 8, `zod` 4, `bcryptjs` y `server-only`.

**Storage**: PostgreSQL 18. 3 tablas, 3 columnas y 10 índices nuevos ([data-model.md](data-model.md))

**Testing**: Jest + `ts-jest` con PostgreSQL 18 real; Playwright para los recorridos completos. Cobertura mínima de 85 % en `src/server/`.

**Target Platform**: Navegador de escritorio; servidor en Cloud Run. Windows, macOS y Linux en local.

**Project Type**: Aplicación web dentro del monorepo, más una ruta nueva en `services/async-worker/`

**Performance Goals**: Pantallas en menos de 2 segundos con 100.000 órdenes (SC-005)

**Constraints**: Cero pagos o reintentos duplicados; permisos comprobados en el servidor; ningún dato personal en direcciones ni registros; producción bloqueada

**Scale/Scope**: 9 áreas de pantalla, 17 acciones, 3 rutas HTTP, 2 roles, hasta 20 personas a la vez

## Constitution Check

*GATE: evaluado contra la Constitución v1.1.0 antes de investigar y otra vez después del diseño.*

| Regla | Cómo se cumple | Antes | Después |
|---|---|---|---|
| **Ley I**: libro mayor inmutable | Pagos y ajustes son `INSERT`; el disparador calcula el saldo. El panel nunca escribe `current_balance_cop`. La suspensión siempre es manual. | PASS | PASS |
| **Ley II**: sin duplicados | Índice único por referencia; el reproceso usa la lógica del worker. | PASS | PASS |
| **Ley III**: checkout desacoplado | No cambia la API de Ingesta. | PASS | PASS |
| **Ley IV**: contingencia visible y reintento asistido | Pantalla de errores, causa clara y reintento individual o en grupo. | PASS | PASS, con 1 precisión (ver *Complexity Tracking*) |
| **3.3** Secretos | Cifrados con KMS en la nube; se muestran una vez; nada en código. | PASS | PASS |
| **3.4** Entradas | Zod `.strict()` en cada acción; textos neutralizados en pantalla, correo y CSV. | PASS | PASS |
| **4.1 / 4.2** Tipado y pruebas | 8 banderas, sin `any`, cobertura de 85 % o más. | PASS | PASS |
| **4.3** Playwright | Los 5 recorridos exigidos. | PASS | PASS |
| **5.3** Adaptadores | Worker, correo y cifrado tienen puerto, versión real y simulada. | PASS | PASS |

**Resultado**: sin violaciones sin justificar.

## Project Structure

### Documentation (this feature)

```text
specs/004-admin-panel/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/panel-interfaces.contract.md
├── checklists/requirements.md
└── tasks.md                            # Lo genera /speckit-tasks
```

### Source Code (repository root)

```text
apps/admin-dashboard/
├── .env.example, Dockerfile, jest.config.ts, playwright.config.ts
├── src/
│   ├── instrumentation.ts              # Bloqueo de producción al arrancar
│   ├── app/
│   │   ├── (acceso)/                   # login, recuperar, crear-contrasena
│   │   ├── (panel)/                    # Pantallas con sesión
│   │   └── api/                        # Exportación y estado
│   ├── components/                     # Los actuales, con datos reales
│   ├── prototype/                      # Pantallas sin conectar; no se compilan
│   ├── lib/format.ts                   # Pesos, fechas de Colombia, correo oculto
│   └── server/                         # Nunca llega al navegador
│       ├── domain/                     # Permisos, meses, causas de error, llaves, CSV
│       ├── application/                # Puertos y casos de uso
│       ├── infrastructure/             # PostgreSQL, worker, Brevo, cifrado, configuración
│       ├── queries/                    # Datos de cada pantalla: sesión y permiso
│       └── actions/                    # Server Actions: sesión, permiso y validación
└── tests/
    ├── unit/
    ├── integration/                    # PostgreSQL 18
    ├── e2e/                            # Playwright
    └── load/                           # 100.000 órdenes

services/async-worker/src/
├── application/use-cases/reprocess-dlq-event.use-case.ts   # + códigos de error
└── infrastructure/
    ├── http/routes/admin.route.ts                          # Ruta nueva
    └── postgres/pg-dlq-event.repository.ts                 # + registro de cambios

database/
├── ddl.sql                             # + 3 tablas, 3 columnas, 10 índices
└── verify.sql                          # + pruebas de lo nuevo
```

Los datos inventados quedan en `src/prototype/`, fuera de la aplicación. Cada archivo se borra cuando su pantalla real está lista.

**Structure Decision**: Una sola aplicación, con el código de servidor separado y la misma arquitectura hexagonal de los servicios ([research.md](research.md), sección 1).

## Orden de construcción

| Fase | Entrega | Depende de |
|---|---|---|
| 1 | Next.js 16, base de datos, configuración, bloqueo de producción y herramientas de prueba | — |
| 2 | Inicio de sesión y permisos (US1) | Fase 1 |
| 3 | Resumen y órdenes, solo lectura (US2) | Fase 2 |
| 4 | Errores y reintentos, con la ruta del worker (US3) | Fase 3 |
| 5 | Facturación y pagos (US4) | Fase 2 |
| 6 | Comercios y llaves (US5) | Fase 2 |
| 7 | Usuarios y proyecto (US6) | Fase 2 |
| 8 | Retirar datos inventados, Playwright, prueba de carga y documentos | Todas |

Con las fases 1 a 3 el panel ya es útil: el equipo entra y ve las órdenes reales sin poder cambiar nada. Mientras una pantalla no esté conectada, no aparece en el menú.

## Pendientes que no frenan la construcción

| Pendiente | Afecta a | Mientras tanto |
|---|---|---|
| Error `500` de ClimateTrade en preproducción | Ver compras reales en el panel | Órdenes procesadas con simuladores |
| La API de Ingesta no crea su cliente de KMS | Llaves de comercios en la nube | Funciona en local |
| Remitente definitivo de Brevo | Correos de contraseña | El enlace aparece en la consola local |
| En Cloud Run, el correo sale después de responder: el servicio necesita CPU siempre asignada | Correos de contraseña en la nube | No aplica en local |

## Complexity Tracking

| Precisión | Por qué | Alternativa descartada |
|---|---|---|
| La Ley IV pide reintentar "con un solo clic", pero una compra incierta exige antes una respuesta del operador | La Ley II prohíbe comprar dos veces, sin excepciones | Reintentar siempre con un clic: podría comprar de nuevo un bono ya pagado |
