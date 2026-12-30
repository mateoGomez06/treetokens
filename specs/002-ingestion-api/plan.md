# Implementation Plan: API de Ingesta Transaccional (Ingestion API)

**Branch**: `002-ingestion-api` | **Date**: 2026-12-01 | **Spec**: [spec.md](file:///c:/Users/mgomez/Documents/STA/Treetokens/specs/002-ingestion-api/spec.md)

**Input**: Feature specification from `/specs/002-ingestion-api/spec.md` defining the Treetokens Ingestion API (`services/ingestion-api/`) under `.specify/CONSTITUTION.md` v1.0.0 and `database/ddl.sql`.

---

## Summary

Diseñar e implementar el microservicio **Ingestion API** en `services/ingestion-api/` bajo **Arquitectura Hexagonal (Puertos y Adaptadores)** con Node.js 20, TypeScript 5 estricto (8 banderas constitucionales, cero `any`), Fastify 5, Zod (`.strict()`) y `pg` conectado a PostgreSQL 18 (`treetokens_db`).

El servicio actúa como puerta de entrada pública de baja latencia (`p99 < 250ms`) para comercios electrónicos aliados, ejecutando un pipeline estricto de seguridad (anti-replay ±300s UTC, lookup de API Key activa/no expirada, control manual de estado `ACTIVE` del merchant y verificación HMAC-SHA256 con `crypto.timingSafeEqual` sobre `rawBody` exacto), validación de DTOs sin campos extra (`.strict()`), cálculo de `cost_merchant_cop` en servidor, idempotencia bicapa sandbox-safe `(merchant_id, is_test, external_order_id)` + `payload_hash` SHA-256 con manejo de race conditions (`23505`), y desacoplamiento total mediante `EventPublisher` (local en memoria/log y contrato listo para `@google-cloud/pubsub`).

---

## Technical Context

**Language/Version**: Node.js 20 LTS (`>=20.11.0`) + TypeScript 5.x (compilación estricta con las 8 banderas de Constitución Sec 4.1, cero `any`)  
**Primary Dependencies**:
- Runtime HTTP: `fastify` (v5.x) con logger estructurado `pino` integrado y parser personalizado de `rawBody`
- Validación de Contratos: `zod` (v3.x) con `.strict()` en todos los esquemas de entrada y configuración
- Base de Datos: `pg` (node-postgres v8.x) + `@types/pg` con pool de conexiones parametrizado
- Cloud Adapters (contratos desacoplados, carga dinámica o dependencias preparadas): `@google-cloud/pubsub`, `@google-cloud/kms` (activables por variable de entorno en producción sin bloquear arranque local)
- Utilidades Dev/Simulación: `tsx` para ejecución local y `scripts/simulate-store.ts`

**Storage**: PostgreSQL 18 (`treetokens_db` en local / Cloud SQL PostgreSQL en GCP) utilizando exclusivamente las tablas definidas en `database/ddl.sql` (`merchants`, `merchant_api_keys`, `projects`, `compensations`)  
**Testing**: `jest` + `ts-jest` + `fastify.inject()` (pruebas unitarias deterministas con `jest.useFakeTimers()` y pruebas de integración HTTP con cobertura obligatoria `>= 85%` en módulos críticos)  
**Target Platform**: Linux container (`node:20-alpine` multi-stage) en Google Cloud Run (`PORT` dinámico, `0.0.0.0`, graceful shutdown) y entornos locales Windows/macOS/Linux  
**Project Type**: Backend HTTP Microservice dentro de monorepo (`services/ingestion-api/`)  
**Performance Goals**:
- `POST /v1/compensations` p99 `< 250 ms` (Ley III — SLA de Checkout)
- Lookup HMAC en `merchant_api_keys` `< 2 ms` usando índice `idx_merchant_api_keys_lookup`
- Verificación de idempotencia `< 5 ms` usando índice único `uq_merchant_order` / `idx_compensations_idempotency`

**Constraints**:
- Cero llamadas síncronas a ClimateTrade, Brevo ni proveedores de FX durante la ingesta
- Cero mutaciones directas a `merchants.current_balance_cop` ni escrituras en `merchant_ledger` desde esta API
- Cero usos de `any` en TypeScript; prohibición absoluta de secretos hardcodeados en código o Dockerfile
- Aislamiento estricto por `(merchant_id, is_test)` tanto en escritura (`POST`) como en lectura (`GET`)

**Scale/Scope**: 1 microservicio hexagonal (`3` endpoints HTTP, `4` puertos de aplicación, `2` casos de uso principales + `1` pipeline de autenticación compartido, `6` adaptadores de infraestructura, suite Jest `>= 85%`, simulador local de 8 escenarios, `Dockerfile` multi-stage Cloud Run).

---

## Constitution Check

*GATE: Evaluado contra `.specify/CONSTITUTION.md` v1.0.0. Re-verificado tras el diseño de arquitectura y contratos.*

| Principio / Ley Constitucional | Requisito en Spec 002 | Estado | Prueba Arquitectónica |
|---|---|---|---|
| **Ley I: Cero Pérdida Financiera & Ledger Inmutable** | No alterar saldos ni escribir asientos contables fuera del flujo auditado; no confiar costos al cliente. | **PASS** | `cost_merchant_cop` se calcula en servidor (`merchant.cost_per_offset_cop * bonos_quantity`). La API solo inserta en `compensations` (`PENDING`) y nunca toca `merchants.current_balance_cop` ni `merchant_ledger`. |
| **Ley II: Idempotencia Multicapa (Capa 1 Edge)** | Unicidad por `(merchant_id, is_test, external_order_id)` + `payload_hash` SHA-256 (`200 OK` vs `409 Conflict`) y tolerancia a concurrencia. | **PASS** | `canonicalJson()` + `SHA-256` determinista; verificación previa + captura de `23505` (`unique_violation`) con re-lectura y comparación de `payload_hash`. |
| **Ley III: Desacoplamiento y SLA Checkout (`p99 < 250ms`)** | Sin llamadas a ClimateTrade/Brevo/FX; inserción `PENDING` con `fx_rate = NULL`, `kg_co2_offset = NULL`; publicación a bus de eventos y respuesta `202 Accepted`. | **PASS** | Solo 2-3 consultas SQL indexadas (`O(1)`/`O(log n)`) + publicación en `EventPublisher`; cero dependencias HTTP externas en ruta crítica. |
| **Ley IV: Resiliencia y DLQ** | Ningún evento válido se descarta silenciosamente ante fallos. | **PASS** | Persistencia en PostgreSQL ocurre antes de publicar en `EventPublisher`; ante fallo de publicación se registra error estructurado con `compensation_id` y se retorna `503` recuperable sin pérdida de estado ni duplicación en reintento. |
| **Sec 3.1 y 3.2: HMAC-SHA256 & Anti-Replay ±300s** | Algoritmo canónico exacto, `crypto.timingSafeEqual`, ventana ±300s UTC, `401` con log de seguridad. | **PASS** | `HmacVerifier` en `src/domain/crypto/` valida ventana temporal antes de tocar DB, construye `timestamp.METHOD.path.rawBody` usando `rawBody` exacto y compara buffers de longitud validada con `crypto.timingSafeEqual`. |
| **Sec 3.3: Protección de Secretos** | Secretos cifrados en reposo, sin credenciales en código/Docker, `LocalSecretDecryptor` prohibido en producción. | **PASS** | Puerto `SecretDecryptor` con `KmsSecretDecryptor` para producción y `LocalSecretDecryptor` con guard fail-fast `NODE_ENV !== 'production'`. Pino redacta `x-signature`, `x-api-key` y secretos. |
| **Sec 3.4: Sanitización y Zod `.strict()`** | Rechazo síncrono `400 Bad Request` ante cualquier propiedad desconocida. | **PASS** | `CompensationRequestSchema` y `CustomerSchema` definidos con `.strict()` rechazando `items`, `sku`, `cost_merchant_cop`, etc. |
| **Sec 4.1 y 4.2: TypeScript Estricto & Jest `>= 85%`** | 8 banderas estrictas, cero `any`, pruebas deterministas con cobertura `>= 85%` en módulos críticos. | **PASS** | `tsconfig.json` fija las 8 banderas exactas; `jest.config.ts` aplica `coverageThreshold >= 85%` en `src/domain/**` y `src/application/**`. |
| **Sec 5.3: Patrón Adaptador & Aislamiento** | Dependencias externas detrás de puertos con implementación real y local/mock. | **PASS** | Puertos `MerchantAuthRepository`, `CompensationRepository`, `SecretDecryptor`, `EventPublisher` con adaptadores locales y productivos desacoplados. |

**Gate Status**: **ALL GATES PASS**. Cero violaciones constitucionales.

---

## Project Structure

### Documentation (this feature)

```text
specs/002-ingestion-api/
├── spec.md              # Especificación funcional, historias de usuario, requisitos y criterios de éxito
├── plan.md              # Plan de arquitectura hexagonal, contratos HTTP/SQL/Puertos y estrategia de pruebas
└── tasks.md             # Desglose granular de tareas ordenado por dependencias e historias de usuario
```

### Source Code (repository root)

```text
services/ingestion-api/
├── package.json
├── tsconfig.json                              # 8 banderas estrictas constitucionales
├── jest.config.ts                             # ts-jest + coverageThreshold >= 85% en módulos críticos
├── .env.example                               # Plantilla de variables sin secretos reales
├── Dockerfile                                 # Multi-stage Node 20 Alpine listo para Cloud Run (PORT)
├── .dockerignore
├── scripts/
│   └── simulate-store.ts                      # Simulador de tienda local (8 escenarios E2E)
├── src/
│   ├── domain/
│   │   ├── entities/
│   │   │   ├── merchant-auth.ts               # MerchantStatus, MerchantAuthContext
│   │   │   ├── compensation.ts                # CompensationRecord, CompensationStatus, EmailStatus, CreateCompensationInput
│   │   │   └── events.ts                      # CompensationRequestedEvent
│   │   ├── errors/
│   │   │   └── domain-error.ts                # Jerarquía tipada (400, 401, 403, 404, 409, 500, 503)
│   │   ├── schemas/
│   │   │   ├── compensation.schema.ts         # Zod .strict() para POST /v1/compensations y params GET
│   │   │   └── headers.schema.ts              # Validación estricta de headers HMAC
│   │   └── crypto/
│   │       ├── canonical-json.ts              # Serialización JSON determinista + computePayloadHash (SHA-256)
│   │       └── hmac-verifier.ts               # Parser X-Timestamp, ventana ±300s, canonical_string, timingSafeEqual
│   ├── application/
│   │   ├── ports/
│   │   │   ├── merchant-auth.repository.ts    # Puerto MerchantAuthRepository
│   │   │   ├── compensation.repository.ts     # Puerto CompensationRepository (incluye lookup proyecto activo)
│   │   │   ├── secret-decryptor.ts            # Puerto SecretDecryptor
│   │   │   └── event-publisher.ts             # Puerto EventPublisher
│   │   └── use-cases/
│   │       ├── authenticate-merchant.use-case.ts  # Pipeline 4 pasos (anti-replay -> API key -> status -> HMAC)
│   │       ├── ingest-compensation.use-case.ts    # IngestCompensationUseCase (costo servidor + idempotencia + 23505)
│   │       └── get-compensation-status.use-case.ts # GetCompensationStatusUseCase (aislamiento merchant + is_test)
│   └── infrastructure/
│       ├── config/
│       │   └── env.ts                         # Validación Zod de entorno (PORT, DATABASE_URL, providers, fail-fast prod)
│       ├── postgres/
│       │   ├── pool.ts                        # pg.Pool factory + checkDatabaseHealth (SELECT 1)
│       │   ├── pg-merchant-auth.repository.ts # Adaptador SQL sobre merchant_api_keys + merchants
│       │   └── pg-compensation.repository.ts  # Adaptador SQL sobre compensations + projects + manejo 23505
│       ├── security/
│       │   ├── local-secret-decryptor.ts      # AES-256-GCM local + seed vault:v1:aes256gcm:<b64> (solo NODE_ENV !== 'production')
│       │   └── kms-secret-decryptor.ts        # Contrato/adaptador listo para Google Cloud KMS
│       ├── messaging/
│       │   ├── local-event-publisher.ts       # Publicación estructurada en memoria + log Pino
│       │   └── pubsub-event-publisher.ts      # Contrato/adaptador listo para @google-cloud/pubsub
│       ├── http/
│       │   ├── fastify-types.ts               # Module augmentation tipada para request.rawBody y request.rawBodyParseError
│       │   ├── error-handler.ts               # Mapeo determinista DomainError / ZodError / FastifyError -> HTTP JSON
│       │   ├── server.ts                      # buildServer(deps): Fastify 5, rawBody parser, Pino redaction, rutas
│       │   └── routes/
│       │       ├── health.route.ts            # GET /health
│       │       └── compensations.route.ts     # POST /v1/compensations & GET /v1/compensations/:external_order_id
│       └── main.ts                            # Composition root, wiring de adaptadores, listen 0.0.0.0:PORT, graceful shutdown
└── tests/
    ├── unit/
    │   ├── domain/
    │   │   ├── canonical-json.spec.ts
    │   │   ├── hmac-verifier.spec.ts
    │   │   └── compensation.schema.spec.ts
    │   ├── infrastructure/
    │   │   └── local-secret-decryptor.spec.ts
    │   └── application/
    │       ├── authenticate-merchant.use-case.spec.ts
    │       ├── ingest-compensation.use-case.spec.ts
    │       └── get-compensation-status.use-case.spec.ts
    └── integration/
        └── http-server.spec.ts                # Pruebas HTTP completas vía fastify.inject() con adaptadores in-memory
```

**Structure Decision**: Se adopta estructura limpia de monorepo ubicando el servicio autónomo en `services/ingestion-api/`. La separación estricta en `domain` → `application` → `infrastructure` garantiza que el núcleo criptográfico, las validaciones Zod y la lógica de idempotencia no tengan ninguna dependencia de Fastify, `pg` ni SDKs de GCP, permitiendo pruebas unitarias ultrarrápidas y deterministas.

---

## Detailed Architectural Design

### 1. Contratos de Puertos (`src/application/ports/`)

```ts
// MerchantAuthRepository
export interface MerchantAuthRepository {
  findActiveKeyWithMerchant(apiKey: string): Promise<MerchantAuthContext | null>;
}

// CompensationRepository
export interface CompensationRepository {
  findDefaultActiveProjectId(): Promise<string | null>;
  findByIdempotencyKey(params: {
    merchantId: string;
    isTest: boolean;
    externalOrderId: string;
  }): Promise<CompensationRecord | null>;
  insertPending(input: CreateCompensationInput): Promise<CompensationInsertResult>;
  markAsPublished(compensationId: string): Promise<Date | null>;
  // CompensationInsertResult =
  //   | { status: 'CREATED'; record: CompensationRecord }
  //   | { status: 'UNIQUE_VIOLATION' }  <-- encapsula error PG '23505' de forma limpia sin acoplar el caso de uso a `pg`
}

// SecretDecryptor
export interface SecretDecryptor {
  decrypt(encryptedSecret: string): Promise<string>;
}

// EventPublisher
export interface EventPublisher {
  publishCompensationRequested(event: CompensationRequestedEvent): Promise<void>;
}
```

### 2. Estrategia de `rawBody` y Orden de Validación en Fastify 5

Para garantizar que:
1. La firma HMAC se verifique contra el string crudo exacto recibido por red (`raw_body_string`), y
2. Una petición no autenticada con JSON malformado reciba `401 Unauthorized` antes que `400 Bad Request`,

se registra un `contentTypeParser` personalizado para `application/json` con `{ parseAs: 'string' }`:
- Guarda `request.rawBody = body` (string UTF-8 exacto).
- Si `body.trim().length === 0`, establece `request.rawBodyParseError = true` y devuelve `undefined` sin lanzar todavía.
- Intenta `JSON.parse(body)`: si falla `SyntaxError`, marca `request.rawBodyParseError = true` y devuelve `undefined` (sin lanzar antes de la autenticación).
- En el handler de `POST /v1/compensations`:
  1. Se ejecuta `AuthenticateMerchantUseCase.execute(...)` usando `request.rawBody ?? ''` (pasos 1 a 4: anti-replay ±300s `401` → lookup API Key `401` → estado `merchant.status !== 'ACTIVE'` `403` → firma HMAC-SHA256 con `timingSafeEqual` `401`).
  2. Solo si la autenticación y autorización pasan, se verifica `request.rawBodyParseError` (`400 Bad Request: MALFORMED_JSON`) y se valida `request.body` con `CompensationRequestSchema.safeParse(...)` (`400 Bad Request: VALIDATION_ERROR`).
- Para `GET /v1/compensations/:external_order_id`, se pasa `rawBody = ''` explícitamente al mismo `AuthenticateMerchantUseCase`.
- Para `request_path` en la firma canónica, se extrae el pathname limpio sin query string (por ejemplo, `request.url.split('?')[0] ?? request.url`), documentado y verificado tanto en servidor como en `simulate-store.ts`.

### 3. Consultas SQL Alineadas 100% con `database/ddl.sql`

- **Healthcheck (`GET /health`)**:
  ```sql
  SELECT 1 AS ok;
  ```
- **Lookup API Key + Merchant (`PgMerchantAuthRepository`)**:
  ```sql
  SELECT
    k.id AS api_key_id,
    k.merchant_id,
    k.secret_key_encrypted,
    k.is_test,
    m.code AS merchant_code,
    m.status AS merchant_status,
    m.cost_per_offset_cop
  FROM merchant_api_keys k
  INNER JOIN merchants m ON m.id = k.merchant_id
  WHERE k.api_key = $1
    AND k.is_active = true
    AND (k.expires_at IS NULL OR k.expires_at > clock_timestamp())
  LIMIT 1;
  ```
  *Usa `idx_merchant_api_keys_lookup` y convierte `cost_per_offset_cop` (`BIGINT` string en `pg`) mediante helper `parseSafeBigInt()` verificando `Number.isSafeInteger`.*
- **Proyecto Activo por Defecto (`PgCompensationRepository`)**:
  ```sql
  SELECT id
  FROM projects
  WHERE is_active = true
  ORDER BY climatetrade_project_id ASC, vintage_year ASC NULLS LAST, created_at ASC
  LIMIT 1;
  ```
- **Búsqueda por Idempotencia / Consulta GET (`PgCompensationRepository`)**:
  ```sql
  SELECT
    id, merchant_id, external_order_id, project_id,
    bonos_quantity, amount_customer_cop, cost_merchant_cop, currency,
    fx_rate, kg_co2_offset, status, email_status,
    customer_email, customer_first_name, customer_last_name,
    certificate_language, payload_hash, request_payload,
    is_test, certificate_url, created_at, updated_at
  FROM compensations
  WHERE merchant_id = $1
    AND is_test = $2
    AND external_order_id = $3
  LIMIT 1;
  ```
  *Usa `uq_merchant_order` / `idx_compensations_idempotency`.*
- **Inserción Transaccional (`PgCompensationRepository`)**:
  ```sql
  INSERT INTO compensations (
    merchant_id, external_order_id, project_id,
    bonos_quantity, amount_customer_cop, cost_merchant_cop, currency,
    fx_rate, kg_co2_offset, status, email_status,
    customer_email, customer_first_name, customer_last_name,
    certificate_language, payload_hash, request_payload, is_test
  ) VALUES (
    $1, $2, $3,
    $4, $5, $6, 'COP',
    NULL, NULL, 'PENDING', 'PENDING',
    $7, $8, $9,
    $10, $11, $12::jsonb, $13
  )
  RETURNING
    id, merchant_id, external_order_id, project_id,
    bonos_quantity, amount_customer_cop, cost_merchant_cop, currency,
    fx_rate, kg_co2_offset, status, email_status,
    customer_email, customer_first_name, customer_last_name,
    certificate_language, payload_hash, request_payload,
    is_test, certificate_url, created_at, updated_at;
  ```
  *Si PostgreSQL retorna `error.code === '23505'`, devuelve `{ status: 'UNIQUE_VIOLATION' }` al caso de uso para resolver la condición de carrera.*

### 4. Contratos HTTP de Respuesta

- **Respuesta Exitosa de Compensación (`202 Accepted` en creación nueva / `200 OK` en reintento idempotente / `200 OK` en `GET`)**:
  ```json
  {
    "compensation_id": "0194f3...",
    "external_order_id": "ORD-1042",
    "status": "PENDING",
    "email_status": "PENDING",
    "is_test": false,
    "bonos_quantity": 1,
    "amount_customer_cop": 500,
    "cost_merchant_cop": 500,
    "currency": "COP",
    "certificate_language": "es",
    "fx_rate": null,
    "kg_co2_offset": null,
    "certificate_url": null,
    "published_at": "2026-12-01T15:00:00.050Z",
    "created_at": "2026-12-01T15:00:00.000Z",
    "updated_at": "2026-12-01T15:00:00.000Z"
  }
  ```
- **Patrón Outbox & Auto-Sanación en Reintentos**: Tras confirmar `EventPublisher.publishCompensationRequested()`, `PgCompensationRepository.markAsPublished()` ejecuta `UPDATE compensations SET published_at = COALESCE(published_at, clock_timestamp()) WHERE id = $1 RETURNING published_at`. En `IDEMPOTENT_REPLAY`, si `status === 'PENDING' && publishedAt === null`, la API re-publica el evento y marca `published_at` antes de responder `200 OK`; si `publishedAt !== null`, omite la re-publicación. Si `markAsPublished` falla transitoriamente tras un publish exitoso, se registra en logs sin fallar la respuesta HTTP (el Worker garantiza idempotencia granular).
- **Respuesta Estándar de Error (`400`, `401`, `403`, `404`, `409`, `500`, `503`)**:
  ```json
  {
    "error": {
      "code": "CONFLICT_PAYLOAD_MISMATCH",
      "message": "An order with this external_order_id already exists with a different payload.",
      "details": []
    },
    "request_id": "req-1"
  }
  ```

### 5. Estrategia de Seguridad en `LocalSecretDecryptor` vs `KmsSecretDecryptor`

- **Formato Local AES-256-GCM**: `local:v1:aes256gcm:<iv_base64>:<authTag_base64>:<ciphertext_base64>` descifrado usando `LOCAL_ENCRYPTION_KEY` (clave de 32 bytes codificada en hex/base64).
- **Formato Semilla Local (`database/seed.sql`)**: `vault:v1:aes256gcm:<base64_secret>` permitido **exclusivamente** cuando `NODE_ENV !== 'production'`, decodificando el segmento base64 como secreto HMAC para pruebas inmediatas contra `seed.sql` (`sta_live_demo_key_77a90f12c8b34` y `sta_test_demo_key_44ef8912d1c99`).
- **Guardia de Producción**: Si `NODE_ENV === 'production'`, `LocalSecretDecryptor` rechaza su construcción (`new LocalSecretDecryptor(...)` lanza `Error`), forzando `SECRET_DECRYPTOR_PROVIDER=kms` (`KmsSecretDecryptor`).
- **Redacción en Pino**: `redact: { paths: ['req.headers["x-signature"]', 'req.headers["x-api-key"]', 'req.headers.authorization', '*.secret', '*.secretKeyEncrypted', '*.databaseUrl'], censor: '[REDACTED]' }`.

### 6. Estrategia de Testing y Cobertura (`>= 85%`)

- **Determinismo**: Todas las pruebas de ventana anti-replay (±300s) inyectan reloj determinista (`nowProvider: () => Date`) o usan `jest.useFakeTimers()`.
- **Cobertura Obligatoria en `jest.config.ts`**:
  - `coverageThreshold` global y explícito `>= 85%` (branches, functions, lines, statements) para:
    - `src/domain/crypto/**`
    - `src/domain/schemas/**`
    - `src/application/use-cases/**`
- **Verificación E2E Local**: `scripts/simulate-store.ts` valida contra el servidor Fastify + PostgreSQL 18 real los 8 escenarios requeridos (Live `202`, Sandbox `202`, reintento idempotente `200`, conflicto `409`, payload extra `400`, firma inválida `401`, timestamp expirado `401`, consulta GET `200`).

---

## Complexity Tracking

> **No existen violaciones constitucionales. Tabla vacía por diseño.**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| *None* | *None* | *None* |
