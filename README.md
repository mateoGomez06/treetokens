# Treetokens — Plataforma B2B de Compensación de Huella de Carbono

**Saving The Amazon (STA)** en alianza estratégica con **ClimateTrade**.

Treetokens permite a comercios e-commerce (Shopify, WooCommerce o integraciones propias) ofrecer a sus compradores la compensación de su huella de carbono directamente en el checkout (desde \$500 COP por bono) mediante **bonos de carbono verificados** (medidos en `kg`/`tCO2e`), con facturación mensual **postpago a saldo rodante (*rolling debt*)** en pesos colombianos enteros (COP), trazabilidad completa y entrega automática de certificados PDF.

---

## Principios y Leyes de Arquitectura

El proyecto se rige por las **4 Leyes Constitucionales**:

1. **Ley I — Cero Pérdida Financiera e Inmutabilidad Contable**: Toda operación financiera queda registrada en un libro mayor inmutable *append-only* (`merchant_ledger`), protegido contra `UPDATE`/`DELETE` a nivel de motor PostgreSQL, con bloqueo pesimista `FOR UPDATE` por comercio y candado anti-doble cobro (`uq_ledger_debit_per_order`). Los montos en COP se almacenan como enteros directos (`BIGINT`), sin centavos (`500` = \$500 COP).
2. **Ley II — Idempotencia Multicapa**: Cada orden se identifica de forma única por `(merchant_id, is_test, external_order_id)` + digest SHA-256 (`payload_hash`). Reintentos idénticos devuelven `200 OK`; colisiones con payload distinto devuelven `409 Conflict`.
3. **Ley III — Checkout Desacoplado (SLA `p99 < 250 ms`)**: La API de Ingesta autentica por HMAC-SHA256, persiste en estado `PENDING`, publica al bus asíncrono (Patrón Outbox con `published_at`) y responde `202 Accepted` de inmediato, sin bloquear el checkout del comercio esperando a ClimateTrade o Brevo.
4. **Ley IV — Resiliencia Operativa y DLQ**: Cualquier fallo tras agotar reintentos exponenciales se aísla en `dlq_events` con el payload original preservado para reintento asistido desde la consola operativa.
5. **Privacidad (Habeas Data) y Modo Sandbox Dual**: No se almacenan ítems individuales del carrito (`compensation_items` excluido). Cada comercio cuenta con llaves separadas de **Producción (`sta_live_`)** y **Sandbox (`sta_test_`)**, y la suspensión de comercios es **100% manual** por operadores de STA (`ACTIVE` / `SUSPENDED`).

---

## Arquitectura del Sistema

### 1. Vista General de Componentes

```mermaid
flowchart LR
    subgraph Commerce["E-Commerce Aliado"]
        Store["Checkout Tienda<br/>(Shopify / WooCommerce / Custom)"]
    end

    subgraph GCP["Infraestructura Google Cloud (Treetokens)"]
        API["Ingestion API Gateway<br/>(Cloud Run · Fastify 5 · HMAC-SHA256)"]
        DB[("PostgreSQL 18<br/>(Cloud SQL · Outbox + Ledger Inmutable)")]
        PubSub[["Google Cloud Pub/Sub<br/>(Cola de Compensaciones)"]]
        Worker["Async Worker<br/>(Emisión + Conciliación + DLQ)"]
        Admin["Admin Dashboard<br/>(Next.js App Router · Consola STA)"]
    end

    subgraph External["Proveedores Externos"]
        CT["ClimateTrade API v1<br/>(Bonos de Carbono USD/EUR)"]
        Brevo["Brevo Transactional<br/>(Envío Certificado PDF)"]
    end

    Store -- "1. POST /v1/compensations<br/>(HMAC + Timestamp ±300s)" --> API
    API -- "2. INSERT PENDING<br/>(Idempotencia + Outbox)" --> DB
    API -- "3. Publica evento" --> PubSub
    API -. "4. 202 Accepted (< 250ms)" .-> Store

    PubSub -- "5. Consume evento" --> Worker
    Worker -- "6. POST /api/v1/offsets/" --> CT
    CT -. "7. TX Hash + Certificado PDF" .-> Worker
    Worker -- "8. UPDATE COMPLETED +<br/>DEBIT_OFFSET en Ledger" --> DB
    Worker -- "9. Envía certificado al comprador" --> Brevo
    Worker -. "Fallo tras reintentos -> dlq_events" .-> DB

    Admin <--> DB
```

### 2. Flujo de Checkout, Idempotencia y Procesamiento Asíncrono

```mermaid
sequenceDiagram
    autonumber
    actor Buyer as Comprador
    participant Store as Tienda Aliada
    participant API as Ingestion API (Cloud Run)
    participant PG as PostgreSQL 18
    participant Queue as Pub/Sub + Worker
    participant CT as ClimateTrade API
    participant Mail as Brevo Email

    Buyer->>Store: Confirma compra + compensación ($500 COP/bono)
    Store->>API: POST /v1/compensations (X-API-Key, X-Timestamp, X-Signature)
    API->>PG: Valida llave (Live/Sandbox), estado ACTIVE y HMAC-SHA256
    API->>PG: INSERT compensations (status='PENDING', payload_hash)
    alt Orden duplicada con mismo payload
        API-->>Store: 200 OK (Idempotent Replay + auto-republish si published_at IS NULL)
    else Mismo order_id con payload distinto
        API-->>Store: 409 Conflict (Idempotency Mismatch)
    else Nueva orden válida
        API->>Queue: Publica evento de compensación
        API->>PG: UPDATE compensations SET published_at = NOW()
        API-->>Store: 202 Accepted (SLA p99 < 250 ms)
    end

    Queue->>CT: POST /api/v1/offsets/ (tCO2, project, ticket_data)
    alt Emisión exitosa
        CT-->>Queue: tx_id, tx_hashes, certificate_url, costo USD/EUR
        Queue->>PG: UPDATE compensations (COMPLETED) + INSERT merchant_ledger (DEBIT_OFFSET)
        Queue->>Mail: Envía certificado PDF al comprador
    else Error persistente tras reintentos
        Queue->>PG: INSERT dlq_events (payload_raw, error_code, error_stack)
    end
```

### 3. Modelo Financiero Postpago: Saldo Rodante (*Rolling Debt*)

```mermaid
flowchart LR
    Comp["Compensación Completada<br/>(is_test = false)"] --> Debit["INSERT merchant_ledger<br/>entry_type = DEBIT_OFFSET<br/>(+cost_merchant_cop)"]
    Pago["Pago Mensual del Comercio<br/>(Recibo Bancario)"] --> Credit["INSERT merchant_ledger<br/>entry_type = CREDIT_PAYMENT<br/>(-amount_cop)"]

    Debit --> Trigger["Trigger BEFORE INSERT<br/>trg_apply_ledger_entry<br/>(SELECT ... FOR UPDATE)"]
    Credit --> Trigger

    Trigger --> Balance["Actualiza atómicamente<br/>merchants.current_balance_cop<br/>y resulting_balance_cop"]
    Balance --> Audit["Vista v_merchant_balance_audit<br/>(discrepancy_cop = 0 siempre)"]

    Guard["Trigger BEFORE UPDATE/DELETE<br/>trg_immutable_merchant_ledger"] -. "Bloquea mutaciones<br/>(Append-Only)" .-> Trigger
    UniqueIdx["Índice uq_ledger_debit_per_order"] -. "Impide doble cobro<br/>por misma orden" .-> Debit
```

---

## Diagrama Entidad-Relación (ERD) — PostgreSQL 18

El esquema relacional consta de **7 tablas principales**, **3 tablas del panel** (sesiones, enlaces de contraseña y registro de cambios), **5 tipos enumerados (`ENUM`)**, **2 vistas de auditoría** y **triggers transaccionales** definidos en [`database/ddl.sql`](database/ddl.sql). El diagrama muestra las principales. Todas las claves primarias utilizan `UUID` ordenables generados de forma nativa por `uuidv7()` en PostgreSQL 18.

```mermaid
erDiagram
    merchants ||--o{ merchant_api_keys : "posee llaves Live/Sandbox"
    merchants ||--o{ users : "puede asociar usuarios"
    merchants ||--o{ compensations : "genera órdenes"
    merchants ||--o{ merchant_ledger : "acumula movimientos"
    merchants ||--o{ dlq_events : "registra incidentes"
    projects ||--o{ compensations : "respalda bonos"
    users ||--o{ dlq_events : "resuelve contingencias"

    merchants {
        uuid id PK "uuidv7()"
        varchar code UK "ej. tienda-demo"
        varchar name
        varchar contact_email
        varchar billing_currency "COP"
        bigint cost_per_offset_cop "Entero COP >= 0"
        bigint current_balance_cop "Saldo rodante COP"
        merchant_status status "ACTIVE | INACTIVE | SUSPENDED"
        text webhook_url "NULL"
        timestamptz created_at
        timestamptz updated_at
    }

    merchant_api_keys {
        uuid id PK "uuidv7()"
        uuid merchant_id FK "ON DELETE RESTRICT"
        varchar api_key UK "sta_live_* / sta_test_*"
        text secret_key_encrypted "Cifrado Cloud KMS"
        timestamptz expires_at "NULL"
        boolean is_active
        boolean is_test "false=Live | true=Sandbox"
        timestamptz created_at
        timestamptz updated_at
    }

    projects {
        uuid id PK "uuidv7()"
        integer climatetrade_project_id "UK(climatetrade_project_id, vintage_year)"
        varchar name
        text description
        varchar region
        numeric price_per_ton "Precio por tCO2"
        varchar price_currency "USD | EUR"
        boolean is_vintage
        integer vintage_year "NULL si no es vintage"
        integer min_purchase_kg_co2 "Min >= 1 kg"
        numeric available_tons_co2
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    users {
        uuid id PK "uuidv7()"
        varchar email UK
        varchar password_hash "bcrypt (pgcrypto)"
        user_role role "SUPERADMIN | STA_OPERATOR | MERCHANT_ADMIN | MERCHANT_VIEWER"
        uuid merchant_id FK "NULL para equipo STA"
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    compensations {
        uuid id PK "uuidv7()"
        uuid merchant_id FK "UK(merchant_id, is_test, external_order_id)"
        varchar external_order_id "ID orden del e-commerce"
        uuid project_id FK "ON DELETE RESTRICT"
        integer bonos_quantity "Cantidad de bonos >= 1"
        bigint amount_customer_cop "Monto comprador COP"
        bigint cost_merchant_cop "Costo comercio COP"
        varchar currency "COP"
        numeric fx_rate "NULL mientras PENDING"
        numeric kg_co2_offset "NULL mientras PENDING"
        compensation_status status "PENDING | PROCESSING | COMPLETED | FAILED"
        email_status email_status "PENDING | SENT | FAILED"
        varchar customer_email
        varchar customer_first_name
        varchar customer_last_name
        varchar certificate_language "es | en"
        varchar payload_hash "SHA-256 idempotencia"
        jsonb request_payload
        boolean is_test "Sandbox flag"
        varchar climatetrade_tx_id "NULL"
        jsonb climatetrade_tx_hashes "NULL"
        numeric climatetrade_cost_amount "NULL"
        varchar climatetrade_cost_currency "NULL"
        text certificate_url "NULL"
        varchar brevo_message_id "NULL"
        integer retry_count
        text last_error "NULL"
        timestamptz published_at "Outbox Pub/Sub"
        timestamptz purchase_requested_at "Worker: marca previa a la compra"
        integer step_attempts "Worker: intentos del paso actual"
        timestamptz next_attempt_at "Worker: próximo intento"
        timestamptz locked_until "Worker: reserva temporal"
        timestamptz created_at
        timestamptz updated_at
    }

    merchant_ledger {
        uuid id PK "uuidv7()"
        uuid merchant_id FK "ON DELETE RESTRICT"
        ledger_entry_type entry_type "DEBIT_OFFSET | CREDIT_PAYMENT | ADJUSTMENT"
        bigint amount_cop "Entero COP > 0"
        varchar currency "COP"
        bigint resulting_balance_cop "Calculado por trigger"
        varchar reference_id "UK parcial en DEBIT_OFFSET"
        jsonb metadata "NULL"
        timestamptz created_at
    }

    dlq_events {
        uuid id PK "uuidv7()"
        uuid merchant_id FK "ON DELETE SET NULL"
        varchar order_id "NULL"
        jsonb payload_raw
        varchar error_code
        text error_stack "NULL"
        integer retry_count
        boolean is_resolved
        timestamptz resolved_at "NULL"
        uuid resolved_by FK "users(id)"
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## Estructura del Repositorio

```text
Treetokens/
├── database/                        # Capa de persistencia PostgreSQL 18 (DDL, Seed, Verify)
│   ├── README.md                    # Guía paso a paso para replicar la BD en local
│   ├── ddl.sql                      # 10 tablas, 5 enums, triggers, índices y 2 vistas
│   ├── seed.sql                     # Datos semilla idempotentes (tienda-demo, llaves, proyectos)
│   └── verify.sql                   # Suite de 12 pruebas SQL automatizadas
├── services/
│   ├── ingestion-api/               # Spec 002: API Gateway de Ingesta (Fastify 5 + TS estricto)
│   │   ├── src/                     # Arquitectura Hexagonal (domain, application, infrastructure)
│   │   ├── scripts/simulate-store.ts# Simulador E2E de tienda (8 escenarios Live y Sandbox)
│   │   ├── Dockerfile               # Build multi-etapa optimizado para Cloud Run
│   │   └── .env.example             # Variables de entorno de ejemplo
│   └── async-worker/                # Spec 003: compra del bono, cobro y certificado por correo
│       ├── src/                     # Misma arquitectura; simuladores de ClimateTrade, Brevo y TRM
│       ├── scripts/simulate-worker.ts # Simulación de 11 escenarios con PostgreSQL 18
│       ├── scripts/reprocess-dlq.ts # Reproceso de órdenes en contingencia
│       ├── Dockerfile
│       └── .env.example             # Todo en simulador; solo admite preproducción
├── apps/
│   └── admin-dashboard/             # Spec 004: panel del equipo de STA (Next.js 16)
│       ├── src/app/                 # Pantallas con datos reales (acceso, resumen, órdenes, facturación y contingencia)
│       ├── src/server/              # Consultas, permisos y sesiones; nunca llega al navegador
│       ├── src/prototype/           # Pantallas aún sin conectar; no forman parte de la aplicación
│       └── stitch-exports/          # Exportaciones HTML originales de Google Stitch
└── specs/                           # Especificaciones funcionales, planes y tareas (001 a 004)
```

---

## Arranque Rápido Local

### 1. Replicar la Base de Datos (PostgreSQL 18)
Sigue la guía detallada paso a paso (incluye opciones con **Docker**, **Windows PowerShell**, **macOS/Linux** y **pgAdmin 4**) en:
👉 **[`database/README.md`](database/README.md)**

### 2. Ejecutar la API de Ingesta (`services/ingestion-api`)
```bash
cd services/ingestion-api
cp .env.example .env
npm install
npm test              # 56 pruebas unitarias y de integración (>93% cobertura)
npm run dev           # Levanta el gateway local en http://localhost:3000
```

Para ejecutar la simulación E2E contra tu base de datos local `treetokens_db` (con el servidor corriendo):
```bash
npx tsx scripts/simulate-store.ts
```

### 3. Ejecutar el Worker (`services/async-worker`)
El worker solo funciona en preproducción y necesita su propia base de datos en el puerto `5433`. Créala con la sección 2 del [quickstart de la spec 003](specs/003-async-worker/quickstart.md).

```bash
cd services/async-worker
cp .env.example .env  # Simuladores activados: no compra bonos ni envía correos
npm install
npm test              # 228 pruebas; las de integración usan PostgreSQL 18
npm run simulate      # 11 escenarios de extremo a extremo
npm run dev           # Procesa las órdenes pendientes cada 5 segundos
```

Si ya tenías una base de datos de Treetokens, ejecuta otra vez `database/ddl.sql` para agregar lo que falte del worker y del panel. No borra datos.

### 4. Ejecutar el Panel Administrativo (`apps/admin-dashboard`)
```bash
cd apps/admin-dashboard
cp .env.example .env.local  # Correos simulados: el enlace de contraseña aparece en la consola
npm install
npm run dev           # Abre el panel en http://localhost:3001
npm run test:coverage # 320 pruebas; las de integración usan PostgreSQL 18
npm run test:e2e      # 46 pruebas en Chrome, con la API y el worker reales y simuladores
```

Antes de abrirlo, crea la llave que cifra los secretos de los comercios (paso 6 del [quickstart de la spec 004](specs/004-admin-panel/quickstart.md)). El botón Reintentar necesita el worker encendido (paso 3). Usa la misma base de datos (puerto `5433`), con `database/ddl.sql` ejecutado otra vez. La cuenta inicial está en la sección 6 de [`database/README.md`](database/README.md).

---

## Estado Actual de Módulos

| Módulo | Estado | Cobertura / Verificación |
| :--- | :--- | :--- |
| **Spec 001 — Base de Datos PostgreSQL 18** (`database/`) | ✅ Completo y endurecido | 12/12 pruebas SQL en `verify.sql` aprobadas |
| **Spec 002 — Ingestion API Gateway** (`services/ingestion-api/`) | ✅ Completo y verificado E2E | 56/56 tests Jest (98.8% líneas / 93.78% ramas) + 8/8 E2E |
| **Spec 003 — Async Worker** (`services/async-worker/`) | 🟡 Completo con simuladores; falta la compra real de ensayo | 228/228 tests Jest (98.9% líneas / 92.8% ramas) + 11/11 escenarios. ClimateTrade responde `500` a las compras en preproducción |
| **Spec 004 — Panel de STA** (`apps/admin-dashboard/`) | 🟡 Falta usuarios y proyecto. Listo con datos reales: acceso, resumen, órdenes, contingencia, facturación y comercios con sus llaves | 320/320 tests Jest (99.8% líneas / 93.4% ramas) + 46/46 en Chrome. Con 100.000 órdenes, ninguna pantalla ni descarga pasó de 0,9 s |
