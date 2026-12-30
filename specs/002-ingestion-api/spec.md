# Feature Specification: API de Ingesta Transaccional (Ingestion API)

**Feature Branch**: `002-ingestion-api`

**Created**: 2026-12-01

**Status**: Completed & Verified (40/40 Tasks — Jest 100% Critical Coverage & E2E Passed)

**Input**: User description: "API de Ingesta de Treetokens (`services/ingestion-api/`) lista para entorno local (PostgreSQL 18 `treetokens_db`) y despliegue en Google Cloud Run, alineada al 100% con `.specify/CONSTITUTION.md` v1.0.0 y `database/ddl.sql`. Arquitectura Hexagonal (Puertos y Adaptadores) con Node.js 20, TypeScript 5 estricto, Fastify 5, Zod `.strict()`, autenticación HMAC-SHA256 con `crypto.timingSafeEqual` y ventana anti-replay ±300s, idempotencia bicapa sandbox-safe, y herramientas de simulación y contenerización."

---

## Clarifications & Architectural Decisions

- **Aislamiento Sandbox vs. Producción**: La tupla de unicidad en `compensations` es `(merchant_id, is_test, external_order_id)` conforme a `database/ddl.sql`. El valor de `is_test` se deriva exclusivamente de la API Key autenticada (`sta_live_` → `false`, `sta_test_` → `true`), nunca del cuerpo de la solicitud.
- **Cálculo de Costo en Servidor**: `cost_merchant_cop` se calcula estrictamente en el servidor como `merchant.cost_per_offset_cop * bonos_quantity`. Cualquier intento del cliente de enviar `cost_merchant_cop` es rechazado con `400 Bad Request` por Zod `.strict()`.
- **Campos Diferidos al Worker (Ley III)**: Toda compensación ingerida se persiste con `status = 'PENDING'`, `email_status = 'PENDING'`, `fx_rate = NULL` y `kg_co2_offset = NULL`. La API de Ingesta jamás invoca síncronamente a ClimateTrade, Brevo ni proveedores FX.
- **Control Manual de Tiendas**: La suspensión o desactivación de comercios (`merchants.status IN ('SUSPENDED', 'INACTIVE')`) se evalúa tras autenticar la existencia de la API Key activa y rechaza toda petición con `403 Forbidden`.
- **Canonicalización de `payload_hash`**: Mientras la firma HMAC se calcula sobre `raw_body_string` exacto recibido en red, el `payload_hash` de idempotencia se calcula como `SHA-256` sobre el JSON canónico (llaves ordenadas recursivamente, sin espacios superfluos) del DTO validado y normalizado con defaults (`bonos_quantity = 1`, `certificate_language = 'es'`).
- **Descifrado Local vs. KMS**: En entornos no productivos (`NODE_ENV !== 'production'`), `LocalSecretDecryptor` descifra secretos cifrados localmente con AES-256-GCM y decodifica el formato semilla de `database/seed.sql` (`vault:v1:aes256gcm:<base64>`). En producción (`NODE_ENV === 'production'`), se prohíbe dicho fallback local y se exige `KmsSecretDecryptor`.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ingesta Segura de Compensaciones con Autenticación HMAC y Validación Estricta (Priority: P1) 🎯 MVP

Como plataforma de e-commerce aliada de Saving The Amazon, necesito enviar órdenes de compensación de bonos de carbono mediante `POST /v1/compensations` firmadas criptográficamente con HMAC-SHA256 para que Treetokens valide mi identidad, verifique el estado activo de mi tienda, registre la compensación de forma desacoplada y responda en menos de 250 ms sin frenar mi checkout.

**Why this priority**: Es el flujo medular de negocio (MVP). Sin una ingesta segura, estrictamente validada y de baja latencia, ningún e-commerce puede integrar Treetokens en su proceso de pago. Cumple las Leyes II y III y la Sección 3 de la Constitución.

**Independent Test**: Enviar una petición `POST /v1/compensations` firmada con la API Key semilla Live (`sta_live_demo_key_77a90f12c8b34`) o Sandbox (`sta_test_demo_key_44ef8912d1c99`) y cuerpo válido; verificar respuesta `202 Accepted`, registro persistido en `compensations` con `status = 'PENDING'`, `fx_rate = NULL`, `kg_co2_offset = NULL`, `cost_merchant_cop = merchant.cost_per_offset_cop * bonos_quantity` y evento publicado en `EventPublisher`.

**Acceptance Scenarios**:

1. **Given** un merchant `ACTIVE` con API Key Live válida (`is_test = false`) y `cost_per_offset_cop = 500`, **When** el e-commerce envía `POST /v1/compensations` con `X-API-Key`, `X-Timestamp` dentro de ±300s UTC, `X-Signature` HMAC-SHA256 válida y payload conforme al esquema Zod `.strict()` (`bonos_quantity: 2`), **Then** el sistema responde `202 Accepted`, persiste la compensación con `status = 'PENDING'`, `cost_merchant_cop = 1000`, `is_test = false`, `fx_rate = NULL`, `kg_co2_offset = NULL`, `project_id` del proyecto activo por defecto, y publica el evento `{ compensation_id, merchant_id, is_test, external_order_id }`.
2. **Given** el mismo merchant usando su API Key Sandbox (`sta_test_...`, `is_test = true`), **When** envía `POST /v1/compensations` con `bonos_quantity` y `certificate_language` omitidos, **Then** el sistema aplica los valores por defecto (`bonos_quantity = 1`, `certificate_language = 'es'`), persiste con `is_test = true` y responde `202 Accepted`.
3. **Given** una petición cuyo `X-Timestamp` difiere en más de 300 segundos (pasado o futuro) respecto al reloj UTC del servidor, **When** llega a `POST /v1/compensations`, **Then** el sistema la rechaza inmediatamente con `401 Unauthorized` y registra una advertencia de seguridad en logs estructurados sin consultar ni modificar `compensations`.
4. **Given** una petición con API Key inexistente, inactiva (`is_active = false`) o expirada (`expires_at <= NOW()`), **When** llega al endpoint, **Then** el sistema responde `401 Unauthorized`.
5. **Given** un merchant con API Key activa pero cuyo estado manual es `SUSPENDED` o `INACTIVE`, **When** envía una solicitud a `POST /v1/compensations`, **Then** el sistema rechaza la operación con `403 Forbidden` sin crear registros ni emitir eventos.
6. **Given** una petición con firma `X-Signature` adulterada, truncada o inválida, **When** se evalúa con `crypto.timingSafeEqual`, **Then** el sistema rechaza la petición con `401 Unauthorized`.
7. **Given** una petición autenticada con HMAC válido cuyo cuerpo incluye campos no permitidos (ej. `items`, `sku`, `cost_merchant_cop`) o tipos inválidos (ej. `amount_customer_cop: -100`, `bonos_quantity: 0`, `certificate_language: "fr"`), **When** se valida contra el esquema Zod `.strict()`, **Then** el sistema responde `400 Bad Request` detallando los errores de esquema sin persistir datos.

---

### User Story 2 - Idempotencia Bicapa Sandbox-Safe y Tolerancia a Concurrencia (Priority: P1)

Como plataforma de e-commerce sujeta a reintentos automáticos de red, timeouts de gateway o disparos concurrentes en checkout, necesito que el reenvío de una misma orden no genere compensaciones duplicadas ni cobros múltiples, diferenciando con exactitud entre reintentos legítimos idénticos y conflictos de datos alterados, además de aislar completamente Sandbox de Producción.

**Why this priority**: Cumple la Ley II (Idempotencia Multicapa) de la Constitución. Evita cobros dobles, emisión duplicada de certificados de carbono y corrupción de datos bajo condiciones de carrera.

**Independent Test**: Enviar dos peticiones idénticas con el mismo `external_order_id` y verificar `202 Accepted` seguida de `200 OK` con el mismo `id`; enviar luego una tercera petición con el mismo `external_order_id` pero distinto `amount_customer_cop` y verificar `409 Conflict`; enviar el mismo `external_order_id` usando la llave Sandbox y verificar coexistencia con `202 Accepted`.

**Acceptance Scenarios**:

1. **Given** una compensación ya persistida para `(merchant_id, is_test, external_order_id = 'ORD-1042')` con su `payload_hash`, **When** el e-commerce reenvía el mismo payload (incluso con distinto orden de llaves JSON), **Then** el sistema calcula un `payload_hash` idéntico, NO inserta un nuevo registro ni vuelve a publicar un evento duplicado, y responde `200 OK` con la representación del registro existente.
2. **Given** una compensación ya persistida para `(merchant_id, is_test, external_order_id = 'ORD-1042')`, **When** llega una petición con la misma tupla pero algún campo modificado (ej. `amount_customer_cop` o `customer.email` distinto), **Then** el `payload_hash` difiere y el sistema responde `409 Conflict` preservando intacto el registro original.
3. **Given** dos peticiones HTTP idénticas que alcanzan la API exactamente al mismo milisegundo (*race condition*), **When** ambas pasan la verificación inicial y la segunda colisiona contra la restricción única `uq_merchant_order` (código PostgreSQL `23505`), **Then** la API captura el error `23505`, re-consulta el registro persistido por `(merchant_id, is_test, external_order_id)`, verifica `payload_hash` y responde `200 OK` (si coincide) o `409 Conflict` (si difiere), nunca `500 Internal Server Error`.
4. **Given** una orden `ORD-1042` ya registrada en Producción (`is_test = false`), **When** el mismo merchant envía `ORD-1042` autenticado con su API Key Sandbox (`is_test = true`), **Then** el sistema la procesa como una orden independiente en entorno de pruebas y responde `202 Accepted`.

---

### User Story 3 - Consulta Autenticada del Estado de Compensaciones (Priority: P2)

Como plataforma de e-commerce aliada, necesito consultar el estado actualizado de una compensación mediante `GET /v1/compensations/:external_order_id` usando el mismo esquema de autenticación HMAC-SHA256 para mostrar el progreso o enlace del certificado oficial a mi cliente final y auditar mis órdenes.

**Why this priority**: Permite al e-commerce consultar trazabilidad y conciliación de forma asíncrona tras recibir el `202 Accepted`, manteniendo aislamiento estricto por merchant y por entorno (Live/Sandbox).

**Independent Test**: Autenticar una petición `GET /v1/compensations/ORD-1042` firmada con `raw_body_string = ""` y verificar `200 OK` con los detalles de la compensación del merchant/entorno correspondiente, y `404 Not Found` para órdenes inexistentes o pertenecientes a otro entorno/comercio.

**Acceptance Scenarios**:

1. **Given** una orden `ORD-1042` previamente registrada por el merchant en el entorno correspondiente a su API Key (`is_test`), **When** el merchant envía `GET /v1/compensations/ORD-1042` con headers HMAC válidos firmados sobre `timestamp + ".GET./v1/compensations/ORD-1042."`, **Then** el sistema responde `200 OK` retornando estado (`PENDING`/`PROCESSING`/`COMPLETED`/`FAILED`), `email_status`, `is_test`, `bonos_quantity`, montos COP, `fx_rate`, `kg_co2_offset`, `certificate_url` y marcas de tiempo.
2. **Given** una orden `ORD-9999` inexistente, o una orden existente en Live consultada con API Key Sandbox (o perteneciente a otro merchant), **When** se invoca `GET /v1/compensations/ORD-9999`, **Then** el sistema responde `404 Not Found` sin filtrar información de otros comercios ni entornos.
3. **Given** un merchant con estado `SUSPENDED` o `INACTIVE`, **When** invoca `GET /v1/compensations/ORD-1042`, **Then** el sistema responde `403 Forbidden`.

---

### User Story 4 - Observabilidad de Salud, Simulación Local y Preparación para Cloud Run (Priority: P2)

Como Ingeniero DevOps / Desarrollador Backend de Saving The Amazon, necesito un endpoint de salud (`GET /health`) con verificación de conectividad a PostgreSQL, un simulador automatizado de tienda local (`simulate-store.ts`) y un `Dockerfile` multi-stage Node 20 Alpine listo para Cloud Run para verificar todos los flujos de extremo a extremo localmente sin depender de GCP y desplegar en producción sin cambios arquitectónicos.

**Why this priority**: Habilita validación determinista en local, pruebas de integración rápidas en CI/CD y portabilidad inmediata hacia Google Cloud Run con Cloud KMS y Cloud Pub/Sub gracias a la Arquitectura Hexagonal.

**Independent Test**: Levantar el servicio localmente contra `treetokens_db`, verificar `GET /health` (`200 OK`), ejecutar `simulate-store.ts` comprobando los 8 escenarios de punta a punta y validar la construcción limpia de la imagen Docker.

**Acceptance Scenarios**:

1. **Given** el servicio en ejecución con conectividad activa a PostgreSQL 18, **When** Cloud Run o un monitor consulta `GET /health`, **Then** ejecuta `SELECT 1` en el pool `pg` y responde `200 OK` con `{ status: "ok", database: "connected", timestamp }`.
2. **Given** una caída temporal o inaccesibilidad de PostgreSQL, **When** se consulta `GET /health`, **Then** el servicio responde `503 Service Unavailable` con `{ status: "degraded", database: "disconnected", timestamp }` sin exponer credenciales de conexión.
3. **Given** el servicio corriendo localmente con datos semilla (`database/seed.sql`), **When** se ejecuta `scripts/simulate-store.ts`, **Then** el script verifica automáticamente con salida clara y código de salida `0`: Live `202`, Sandbox `202`, reintento idempotente `200`, conflicto de payload `409`, payload extra rechazado `400`, firma inválida `401`, timestamp expirado `401` y consulta GET `200`.

---

### Edge Cases

- **JSON malformado con firma inválida vs. válida**: Una petición con cuerpo JSON sintácticamente inválido y firma HMAC inválida DEBE fallar primero con `401 Unauthorized` (protección contra abuso del parser); solo tras superar la autenticación HMAC se responde `400 Bad Request` por JSON malformado.
- **Formato dual de `X-Timestamp`**: Debe aceptar tanto Unix Epoch en segundos (ej. `"1733068800"`, numérico entero sin milisegundos) como ISO-8601 UTC explícito (ej. `"2026-12-01T15:00:00Z"`). Formatos ambiguos sin zona horaria o timestamps en milisegundos fuera de rango se rechazan con `401 Unauthorized`.
- **Longitud dispar en `X-Signature`**: `crypto.timingSafeEqual` lanza `RangeError` si dos buffers difieren en longitud; la verificación DEBE validar formato hexadecimal de 64 caracteres (32 bytes) y longitud idéntica antes de invocar `timingSafeEqual`, respondiendo `401 Unauthorized` limpiamente.
- **Ausencia de proyecto activo en catálogo `projects`**: Si ningún registro en `projects` tiene `is_active = true`, la API responde `503 Service Unavailable` (código de error `NO_ACTIVE_PROJECT`) y registra alerta crítica sin insertar compensaciones huérfanas.
- **Desbordamiento de enteros en montos COP**: `amount_customer_cop` y `cost_merchant_cop` deben ser enteros seguros (`Number.isSafeInteger`, `>= 0`). El adaptador PostgreSQL convierte los valores `BIGINT` devueltos como string por `pg` validando integridad numérica.
- **Fallo transitorio de `EventPublisher` tras `INSERT` exitoso (Patrón Outbox `published_at`)**: Si la inserción en PostgreSQL confirma (`published_at = NULL`) pero `EventPublisher.publish()` falla, la transacción ya persiste en `PENDING` sin pérdida de datos, se registra log estructurado con `compensation_id` y se retorna `503 Service Unavailable`. Cuando el evento se publica con éxito, se ejecuta `markAsPublished()` actualizando `compensations.published_at = COALESCE(published_at, clock_timestamp())`. Ante un reintento idempotente (`IDEMPOTENT_REPLAY` con `status = 'PENDING'` y `published_at IS NULL`), la API reintenta automáticamente la publicación + `markAsPublished()` antes de responder `200 OK`; si `published_at` ya está poblado (o el estado ya no es `PENDING`), no re-publica. Si `markAsPublished()` falla transitoriamente tras un publish exitoso, se registra error en log sin abortar la respuesta HTTP (el Worker es idempotente).
- **Redacción de secretos en logs**: Los headers `X-Signature`, `X-API-Key`, secretos descifrados y variables `DATABASE_URL` jamás deben imprimirse en logs de Pino ni en respuestas de error HTTP.
- **Bloqueo de bypass local en producción**: Si `NODE_ENV === 'production'`, `LocalSecretDecryptor` DEBE negarse a decodificar prefijos semilla `vault:v1:aes256gcm:<base64>` y el arranque del servicio debe fallar rápido (*fail-fast*) si se intenta usar el proveedor local en producción.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: El servicio DEBE implementarse en `services/ingestion-api/` bajo Arquitectura Hexagonal (Puertos y Adaptadores) con separación estricta en `src/domain/`, `src/application/` y `src/infrastructure/`.
- **FR-002**: El servidor HTTP (Fastify 5) DEBE capturar el cuerpo crudo exacto (`rawBody` en UTF-8) antes del parseo de negocio para la verificación criptográfica HMAC-SHA256.
- **FR-003**: El servicio DEBE exponer `GET /health` sin autenticación HMAC, ejecutando `SELECT 1` contra el pool de PostgreSQL y respondiendo `200 OK` (conectado) o `503 Service Unavailable` (desconectado).
- **FR-004**: Los endpoints protegidos (`POST /v1/compensations` y `GET /v1/compensations/:external_order_id`) DEBEN exigir los headers `X-API-Key`, `X-Signature` y `X-Timestamp` y ejecutar la cadena de validación en orden estricto:
  1. Presencia de headers y ventana anti-replay `|t_server_utc - t_request_utc| <= 300s` (`401 Unauthorized`).
  2. Lookup de API Key activa y no expirada en `merchant_api_keys JOIN merchants` (`401 Unauthorized`).
  3. Verificación de estado manual del comercio: si `merchants.status !== 'ACTIVE'` → `403 Forbidden`.
  4. Verificación HMAC-SHA256 sobre `timestamp + "." + http_method.toUpperCase() + "." + request_path + "." + raw_body_string` usando `crypto.timingSafeEqual` (`401 Unauthorized`).
- **FR-005**: `POST /v1/compensations` DEBE validar el cuerpo de entrada con un esquema Zod `.strict()` (tanto en el objeto raíz como en el objeto anidado `customer`):
  - `external_order_id`: `string` no vacío (1..100 caracteres).
  - `amount_customer_cop`: entero positivo `>= 1`.
  - `bonos_quantity`: entero `>= 1` (opcional, defecto `1`).
  - `certificate_language`: `'es' | 'en'` (opcional, defecto `'es'`).
  - `customer.first_name`: `string` no vacío (1..120 caracteres).
  - `customer.last_name`: `string` no vacío (1..120 caracteres).
  - `customer.email`: correo electrónico válido (máximo 255 caracteres).
  - `customer.country`: código de país ISO-3166-1 alpha-2 de 2 caracteres (opcional).
  - Todo campo extra (ej. `items`, `sku`, `cost_merchant_cop`) DEBE rechazarse síncronamente con `400 Bad Request`.
- **FR-006**: `POST /v1/compensations` DEBE calcular `cost_merchant_cop = merchant.cost_per_offset_cop * bonos_quantity` exclusivamente en el servidor y resolver automáticamente el `project_id` del proyecto activo por defecto en `projects` (`is_active = true`, ordenado determinísticamente por `climatetrade_project_id ASC, vintage_year ASC NULLS LAST, created_at ASC`).
- **FR-007**: `POST /v1/compensations` DEBE implementar idempotencia bicapa sandbox-safe por `(merchant_id, is_test, external_order_id)` y `payload_hash` (`SHA-256` del JSON canónico del payload validado) combinada con Patrón Outbox (`published_at`):
  - Si existe con igual `payload_hash` y `status = 'PENDING'` con `published_at = NULL` → re-publica el evento en `EventPublisher`, marca `published_at` y responde `200 OK` (o `503` si la re-publicación falla).
  - Si existe con igual `payload_hash` y ya fue publicada (`published_at != NULL` o `status != 'PENDING'`) → `200 OK` con el registro existente sin re-publicar.
  - Si existe con distinto `payload_hash` → `409 Conflict`.
  - Si no existe → `INSERT` en `compensations` con `status = 'PENDING'`, `email_status = 'PENDING'`, `fx_rate = NULL`, `kg_co2_offset = NULL`, `published_at = NULL`, `currency = 'COP'`, `is_test` derivado de la API Key, `payload_hash` y `request_payload` (JSONB), publicación de `{ compensation_id, merchant_id, is_test, external_order_id }` en `EventPublisher`, actualización `published_at = COALESCE(published_at, clock_timestamp())` y respuesta `202 Accepted` exponiendo `published_at`.
  - Ante error de concurrencia PostgreSQL `23505` (`unique_violation`), DEBE re-consultar el registro y resolver idempotentemente a `200 OK` (incluyendo auto-sanación Outbox si aplica) o `409 Conflict`.
- **FR-008**: `GET /v1/compensations/:external_order_id` DEBE autenticar con el mismo pipeline HMAC (`raw_body_string = ""`) y consultar filtrando estrictamente por `(merchant_id, is_test, external_order_id)`, retornando `200 OK` o `404 Not Found`.
- **FR-009**: El puerto `SecretDecryptor` DEBE contar con `LocalSecretDecryptor` (AES-256-GCM local + soporte del formato semilla `vault:v1:aes256gcm:<base64>` estrictamente cuando `NODE_ENV !== 'production'`) y contrato listo para `KmsSecretDecryptor` (Google Cloud KMS).
- **FR-010**: El puerto `EventPublisher` DEBE contar con `LocalEventPublisher` (publicación estructurada en memoria y log local sin GCP) y contrato listo para `PubSubEventPublisher` (`@google-cloud/pubsub`).
- **FR-011**: El servicio DEBE emitir logs estructurados en formato JSON mediante Pino redactando automáticamente credenciales y encabezados sensibles, y exponer un manejador global de errores HTTP consistente (`400`, `401`, `403`, `404`, `409`, `500`, `503`).
- **FR-012**: El código fuente DEBE compilar bajo TypeScript 5 con las 8 banderas estrictas constitucionales (`strict`, `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedIndexedAccess`) y CERO usos de `any`.
- **FR-013**: El repositorio DEBE incluir `services/ingestion-api/scripts/simulate-store.ts`, `services/ingestion-api/Dockerfile` multi-stage Node 20 Alpine compatible con Cloud Run (`PORT`) y `services/ingestion-api/.env.example`.

### Key Entities

- **MerchantAuthContext**: Proyección de autenticación resultante del join `merchant_api_keys` + `merchants` (`merchantId`, `merchantCode`, `merchantStatus`, `costPerOffsetCop`, `apiKeyId`, `isTest`, `secretKeyEncrypted`).
- **CompensationOrder**: Registro persistido en `compensations` alineado 1:1 con `database/ddl.sql` (`id`, `merchantId`, `externalOrderId`, `projectId`, `bonosQuantity`, `amountCustomerCop`, `costMerchantCop`, `currency`, `fxRate`, `kgCo2Offset`, `status`, `emailStatus`, `customerEmail`, `customerFirstName`, `customerLastName`, `certificateLanguage`, `payloadHash`, `requestPayload`, `isTest`, `certificateUrl`, `createdAt`, `updatedAt`).
- **CompensationRequestedEvent**: Mensaje publicado en `EventPublisher` hacia el Worker asíncrono (`compensation_id`, `merchant_id`, `is_test`, `external_order_id`).

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (SLA de Checkout — Ley III)**: El percentil 99 (p99) del tiempo de respuesta de `POST /v1/compensations` bajo ejecución local contra PostgreSQL 18 es estrictamente inferior a **250 ms** (meta interna de referencia: `< 50 ms` en red local).
- **SC-002 (Cobertura de Pruebas — Sec 4.2)**: La suite Jest (`npm test -- --coverage`) alcanza una cobertura `>= 85%` (statements, branches, functions y lines) en los módulos críticos: criptografía/HMAC, serialización canónica + `payload_hash`, validación Zod `.strict()`, manejo de idempotencia y casos de uso (`IngestCompensationUseCase`, `GetCompensationStatusUseCase`, `AuthenticateMerchantUseCase`).
- **SC-003 (Integridad de Tipado — Sec 4.1)**: `npx tsc --noEmit` finaliza con código `0` y cero advertencias bajo las 8 banderas estrictas, y una auditoría estática confirma `0` ocurrencias del tipo `any` en `src/` y `tests/`.
- **SC-004 (Verificación End-to-End de Escenarios)**: `scripts/simulate-store.ts` ejecuta y aprueba el 100% (8/8) de los escenarios funcionales y de seguridad (`Live 202`, `Sandbox 202`, `Reintento idempotente 200`, `Conflicto 409`, `Payload extra 400`, `Firma inválida 401`, `Timestamp expirado 401`, `Consulta GET 200`) contra PostgreSQL 18 real (`treetokens_db`).
- **SC-005 (Portabilidad Cloud Run)**: `Dockerfile` construye una imagen multi-stage Node 20 Alpine sin secretos embebidos, arrancando con usuario no privilegiado y respondiendo a `GET /health` en el puerto configurado por la variable `PORT`.

---

## Assumptions

- La base de datos PostgreSQL 18 (`treetokens_db`) ya se encuentra aprovisionada con `database/ddl.sql` y `database/seed.sql` de la Spec 001.
- El cálculo de `fx_rate`, `kg_co2_offset`, la invocación a ClimateTrade, el débito contable en `merchant_ledger` y el despacho de correos vía Brevo pertenecen al Worker Asíncrono (Spec 003) y están explícitamente fuera del alcance de esta API de Ingesta.
- El proyecto activo por defecto en `projects` se selecciona automáticamente en esta fase; la selección explícita de proyecto por merchant o catálogo avanzado podrá extenderse en una spec posterior manteniendo compatibilidad hacia atrás.
- En el entorno local no se requiere acceso a credenciales reales de GCP (Cloud KMS / Cloud Pub/Sub), los cuales se activan mediante variables de entorno al desplegar en Google Cloud Run.
