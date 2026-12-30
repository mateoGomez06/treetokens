# Guía Paso a Paso: Replicación Local de la Base de Datos (PostgreSQL 18)

**Proyecto**: Treetokens — Saving The Amazon & ClimateTrade  
**Motor Requerido**: **PostgreSQL 18** *(obligatorio por soporte nativo de `uuidv7()`)*  
**Base de datos**: `treetokens_db` · **Codificación**: `UTF8` · **Zona horaria**: `UTC`

Esta guía permite a cualquier integrante del equipo levantar una réplica exacta de la base de datos de Treetokens en su máquina local y validar automáticamente sus reglas contables, de idempotencia y de seguridad en menos de 5 minutos.

---

## 1. Archivos en esta carpeta

```text
database/
├── ddl.sql       # Esquema completo: extensión pgcrypto, 5 ENUMs, 10 tablas, triggers, índices y 2 vistas
├── seed.sql      # Datos semilla idempotentes (tienda-demo, llaves Live/Sandbox, 2 proyectos, superadmin)
├── verify.sql    # Suite de 12 pruebas automatizadas en SQL (inmutabilidad, idempotencia, saldo rodante)
└── README.md     # Esta guía paso a paso + Diagrama Entidad-Relación (ERD)
```

> **Importante sobre la versión de PostgreSQL**: El esquema usa `DEFAULT uuidv7()`, introducido de forma nativa en **PostgreSQL 18**. Si tienes PostgreSQL 15, 16 o 17 instalado en tu equipo, te recomendamos usar la **Opción A (Docker)** para evitar conflictos con tu instalación local.

---

## 2. Paso a Paso para Replicar la BD en Local

Elige **una** de las tres opciones según tu entorno:

---

### Opción A (Recomendada / Más rápida): Usando Docker

No necesitas instalar PostgreSQL 18 manualmente en tu sistema operativo.

#### 1. Levantar contenedor de PostgreSQL 18
Desde la raíz del repositorio (`Treetokens/`), ejecuta:

```bash
docker run -d \
  --name treetokens-pg18 \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=treetokens_db \
  -p 5432:5432 \
  postgres:18-alpine
```

*(En Windows PowerShell usa acento grave `` ` `` en lugar de `\` o escríbelo en una sola línea:)*
```powershell
docker run -d --name treetokens-pg18 -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=treetokens_db -p 5432:5432 postgres:18-alpine
```

#### 2. Verificar que el motor esté listo
```bash
docker exec treetokens-pg18 pg_isready -U postgres -d treetokens_db
```
Debes ver: `/var/run/postgresql:5432 - accepting connections`.

#### 3. Ejecutar `ddl.sql`, `seed.sql` y `verify.sql`
```bash
docker exec -i treetokens-pg18 psql -U postgres -d treetokens_db < database/ddl.sql
docker exec -i treetokens-pg18 psql -U postgres -d treetokens_db < database/seed.sql
docker exec -i treetokens-pg18 psql -U postgres -d treetokens_db < database/verify.sql
```

*(En PowerShell usa `Get-Content -Raw` porque `<` no está soportado directamente:)*
```powershell
Get-Content -Raw database/ddl.sql | docker exec -i treetokens-pg18 psql -U postgres -d treetokens_db
Get-Content -Raw database/seed.sql | docker exec -i treetokens-pg18 psql -U postgres -d treetokens_db
Get-Content -Raw database/verify.sql | docker exec -i treetokens-pg18 psql -U postgres -d treetokens_db
```

---

### Opción B: PostgreSQL 18 Nativo en Windows (PowerShell)

1. Instala **PostgreSQL 18** desde [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) (recuerda la contraseña que asignes al usuario `postgres`).
2. Abre PowerShell en la raíz del repositorio (`Treetokens/`) y ejecuta bloque por bloque:

```powershell
# Reemplaza "postgres" si configuraste otra contraseña al instalar PostgreSQL 18
$env:PGPASSWORD = "postgres"
$PSQL = "C:\Program Files\PostgreSQL\18\bin\psql.exe"

# 1. Confirmar versión (debe indicar PostgreSQL 18.x)
& $PSQL -U postgres -h localhost -p 5432 -c "SELECT version();"

# 2. Crear la base de datos
& $PSQL -U postgres -h localhost -p 5432 -c "CREATE DATABASE treetokens_db WITH ENCODING 'UTF8';"

# 3. Crear tablas, enums, triggers, índices y vistas
& $PSQL -U postgres -h localhost -p 5432 -d treetokens_db -v ON_ERROR_STOP=1 -f database/ddl.sql

# 4. Cargar datos semilla (idempotente: se puede re-ejecutar sin duplicar registros)
& $PSQL -U postgres -h localhost -p 5432 -d treetokens_db -v ON_ERROR_STOP=1 -f database/seed.sql

# 5. Correr suite de verificación automatizada (11 pruebas)
& $PSQL -U postgres -h localhost -p 5432 -d treetokens_db -v ON_ERROR_STOP=1 -f database/verify.sql
```

---

### Opción C: PostgreSQL 18 Nativo en macOS / Linux (Bash) o pgAdmin 4

#### Por consola (`psql`):
```bash
export PGPASSWORD="postgres"

# 1. Crear base de datos
psql -U postgres -h localhost -p 5432 -c "CREATE DATABASE treetokens_db WITH ENCODING 'UTF8';"

# 2. Aplicar esquema DDL
psql -U postgres -h localhost -p 5432 -d treetokens_db -v ON_ERROR_STOP=1 -f database/ddl.sql

# 3. Cargar datos semilla
psql -U postgres -h localhost -p 5432 -d treetokens_db -v ON_ERROR_STOP=1 -f database/seed.sql

# 4. Ejecutar verificación
psql -U postgres -h localhost -p 5432 -d treetokens_db -v ON_ERROR_STOP=1 -f database/verify.sql
```

#### Por interfaz gráfica (**pgAdmin 4**):
1. Conéctate a tu servidor PostgreSQL 18 → clic derecho en **Databases** → **Create → Database...** → nombre: `treetokens_db`, encoding: `UTF8`.
2. Clic derecho en `treetokens_db` → **Query Tool**.
3. Abre y ejecuta con **F5** en este orden exacto:
   1. `database/ddl.sql`
   2. `database/seed.sql`
   3. `database/verify.sql`

---

## 3. Resultado Esperado de la Verificación (`verify.sql`)

Al finalizar el paso de `verify.sql`, debes ver **todas las pruebas en verde** (el script corre en una sola transacción que se revierte al final, así que no deja datos y se puede repetir):

```text
✓ TEST 1 EXITOSO: 7 tablas principales y extensión pgcrypto verificadas.
✓ TEST 2 EXITOSO: 5 tipos enumerados canónicos verificados.
✓ TEST 3 EXITOSO: Datos semilla verificados con tarifa en pesos enteros COP.
✓ TEST 4 EXITOSO: Idempotencia estricta verificada; colisión rechazada.
✓ TEST 5 EXITOSO: 100% de mutaciones (UPDATE/DELETE) en merchant_ledger fueron bloqueadas.
✓ TEST 6 EXITOSO: Sincronización automática de saldo y modelo rodante (rolling debt) verificados.
✓ TEST 7 EXITOSO: ON DELETE RESTRICT impidió exitosamente la eliminación física.
✓ TEST 8 EXITOSO: Registro y conciliación asistida en dlq_events verificados.
✓ TEST 9 EXITOSO: Hashing criptográfico bcrypt y roles RBAC completados.
✓ TEST 11 EXITOSO: Columnas e índice del Worker asíncrono verificados.
✓ TEST 12 EXITOSO: Sesiones, registro de cambios inmutable y pagos sin duplicar verificados.
```

La prueba 10 mide el rendimiento: muestra un plan de ejecución en lugar de un mensaje.

También puedes comprobar manualmente el estado de la BD con:
```sql
SELECT * FROM v_merchant_balance_audit;
SELECT code, name, cost_per_offset_cop, current_balance_cop, status FROM merchants;
SELECT api_key, is_test, is_active FROM merchant_api_keys;
SELECT climatetrade_project_id, vintage_year, name, price_per_ton, price_currency, is_active FROM projects;
```

---

## 4. Diagrama Entidad-Relación (ERD)

```mermaid
erDiagram
    merchants ||--o{ merchant_api_keys : "1:N credenciales Live/Sandbox"
    merchants ||--o{ users : "1:N usuarios de comercio"
    merchants ||--o{ compensations : "1:N órdenes de compensación"
    merchants ||--o{ merchant_ledger : "1:N libro contable inmutable"
    merchants ||--o{ dlq_events : "1:N eventos fallidos"
    projects ||--o{ compensations : "1:N bonos certificados"
    users ||--o{ dlq_events : "1:N resolución manual"

    merchants {
        uuid id PK
        varchar code UK
        varchar name
        varchar contact_email
        varchar billing_currency
        bigint cost_per_offset_cop
        bigint current_balance_cop
        merchant_status status
        text webhook_url
        timestamptz created_at
        timestamptz updated_at
    }

    merchant_api_keys {
        uuid id PK
        uuid merchant_id FK
        varchar api_key UK
        text secret_key_encrypted
        timestamptz expires_at
        boolean is_active
        boolean is_test
        timestamptz created_at
        timestamptz updated_at
    }

    projects {
        uuid id PK
        integer climatetrade_project_id "UK(climatetrade_project_id, vintage_year)"
        varchar name
        text description
        varchar region
        numeric price_per_ton
        varchar price_currency
        boolean is_vintage
        integer vintage_year
        integer min_purchase_kg_co2
        numeric available_tons_co2
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        user_role role
        uuid merchant_id FK
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    compensations {
        uuid id PK
        uuid merchant_id FK
        varchar external_order_id
        uuid project_id FK
        integer bonos_quantity
        bigint amount_customer_cop
        bigint cost_merchant_cop
        varchar currency
        numeric fx_rate
        numeric kg_co2_offset
        compensation_status status
        email_status email_status
        varchar customer_email
        varchar customer_first_name
        varchar customer_last_name
        varchar certificate_language
        varchar payload_hash
        jsonb request_payload
        boolean is_test
        varchar climatetrade_tx_id
        jsonb climatetrade_tx_hashes
        numeric climatetrade_cost_amount
        varchar climatetrade_cost_currency
        text certificate_url
        varchar brevo_message_id
        integer retry_count
        text last_error
        timestamptz published_at
        timestamptz purchase_requested_at
        integer step_attempts
        timestamptz next_attempt_at
        timestamptz locked_until
        timestamptz created_at
        timestamptz updated_at
    }

    merchant_ledger {
        uuid id PK
        uuid merchant_id FK
        ledger_entry_type entry_type
        bigint amount_cop
        varchar currency
        bigint resulting_balance_cop
        varchar reference_id
        jsonb metadata
        timestamptz created_at
    }

    dlq_events {
        uuid id PK
        uuid merchant_id FK
        varchar order_id
        jsonb payload_raw
        varchar error_code
        text error_stack
        integer retry_count
        boolean is_resolved
        timestamptz resolved_at
        uuid resolved_by FK
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 5. Diccionario de Reglas, Triggers e Índices Críticos

| Mecanismo | Objeto en BD | Propósito |
| :--- | :--- | :--- |
| **Inmutabilidad contable (Ley I)** | `trg_immutable_merchant_ledger` (`BEFORE UPDATE OR DELETE`) | Aborta cualquier `UPDATE` o `DELETE` sobre `merchant_ledger`. |
| **Saldo rodante atómico (Ley I)** | `trg_apply_ledger_entry` (`BEFORE INSERT`) | Ejecuta `SELECT ... FROM merchants FOR UPDATE`, calcula `resulting_balance_cop` y actualiza `merchants.current_balance_cop` dentro de la misma transacción. |
| **Anti-doble cobro por orden** | `uq_ledger_debit_per_order` (índice único parcial) | Garantiza máximo un `DEBIT_OFFSET` por `(merchant_id, reference_id)` aunque haya reintentos desde DLQ. |
| **Idempotencia Sandbox-Safe (Ley II)** | `uq_merchant_order` en `compensations` | Unicidad por `(merchant_id, is_test, external_order_id)` + `payload_hash` SHA-256. |
| **Patrón Outbox (Ley III)** | `compensations.published_at` + `idx_compensations_unpublished` | Permite detectar y re-publicar órdenes `PENDING` cuya publicación a Pub/Sub haya fallado transitoriamente. |
| **Compra única del Worker (Ley II)** | `compensations.purchase_requested_at` y `locked_until` | La reserva impide que dos procesos tomen la misma orden. La marca previa impide repetir una compra cuyo resultado no se conoce. |
| **Reintentos del Worker (Ley IV)** | `compensations.step_attempts`, `next_attempt_at` + `idx_compensations_worker_due` | Máximo 5 intentos por paso, con esperas crecientes. |
| **Moneda COP entera** | Columnas `*_cop BIGINT` | Sin centavos (`500` = \$500 COP). Nunca multiplicar por 100. |
| **Privacidad (Habeas Data)** | Exclusión de `compensation_items` | No se guardan productos ni SKUs del carrito del comprador. |
| **Auditoría automática** | `v_merchant_balance_audit` y `v_dlq_summary` | Verifica en tiempo real que `discrepancy_cop = 0` y resume incidentes DLQ abiertos. |
| **Registro de cambios del panel** | `trg_immutable_admin_audit_log` en `admin_audit_log` | Guarda quién hizo cada cambio. Nadie puede editarlo ni borrarlo. |
| **Sesiones y enlaces del panel** | `user_sessions` y `user_access_tokens` | Solo guardan la huella SHA-256: quien lea la base de datos no puede usarlos. |
| **Pagos sin duplicar (Ley I)** | `uq_ledger_reference` (índice único parcial) | Rechaza dos pagos o ajustes con la misma referencia para el mismo comercio. |
| **Integridad referencial** | `ON DELETE RESTRICT` | Impide borrar físicamente comercios, proyectos o usuarios con historial financiero. |

---

## 6. Datos Semilla Cargados por `seed.sql` (Entorno Local)

| Entidad | Valor Semilla | Detalle |
| :--- | :--- | :--- |
| **Comercio demo** | `tienda-demo` (`Tienda Demo S.A.S.`) | Tarifa `500` COP/bono, saldo inicial `0`, estado `ACTIVE` |
| **API Key Producción (demo)** | `sta_live_demo_key_77a90f12c8b34` | `is_test = false` · Secreto local de prueba: `test_secret_key_for_tienda_demo_sta_treetokens` |
| **API Key Sandbox (demo)** | `sta_test_demo_key_44ef8912d1c99` | `is_test = true` · Secreto local de prueba: `test_sandbox_secret_for_tienda_demo_sta_treetokens` |
| **Proyecto ClimateTrade (activo)** | ID `774` — REDD+ JIGRANTU, año `2019` | `4.40 USD / tCO2`, sin comisión de plataforma |
| **Otros años del 774 (inactivos)** | `2020`, `2021`, `2022` | `4.95`, `5.50` y `6.60 USD / tCO2` |
| **Superadmin inicial** | `admin@savingtheamazon.org` | Rol `SUPERADMIN`, password local: `AdminSTA2026!*` (hash `bcrypt` costo 12 vía `pgcrypto`) |

> **Nota de seguridad**: Estas credenciales semilla son exclusivamente para desarrollo y pruebas locales. En producción los secretos se cifran con Google Cloud KMS y nunca se almacenan en texto plano.

---

## 7. Solución de Problemas Comunes

- **Error `function uuidv7() does not exist`**: Estás usando PostgreSQL 17 o inferior. Instala PostgreSQL 18 o usa la **Opción A (Docker `postgres:18-alpine`)**.
- **`psql` no se reconoce en PowerShell**: Usa la ruta completa `"C:\Program Files\PostgreSQL\18\bin\psql.exe"` o agrega esa carpeta a tu variable de entorno `PATH`.
- **Se queda esperando contraseña al correr `psql`**: Define `$env:PGPASSWORD = "tu_contraseña"` (PowerShell) o `export PGPASSWORD="tu_contraseña"` (Bash) antes de ejecutar los comandos.
- **Puerto `5432` ocupado al usar Docker**: Cambia el mapeo del puerto en Docker a `-p 5433:5432` y conecta con `-p 5433` (o `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/treetokens_db`).
- **Reiniciar la BD desde cero (Docker)**:
  ```bash
  docker rm -f treetokens-pg18
  ```
  Y vuelve a correr los pasos de la Opción A.
