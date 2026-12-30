# Data Model: Worker de Compensaciones

**Feature**: `003-async-worker` | **Date**: 2026-12-30 | **Base**: [`database/ddl.sql`](../../database/ddl.sql)

No hay tablas nuevas. Se agregan 4 columnas y 1 índice a `compensations`.

---

## 1. Cambios en `compensations`

| Columna nueva | Tipo | Para qué sirve |
|---|---|---|
| `purchase_requested_at` | `TIMESTAMPTZ NULL` | Marca que se inició una compra. Se confirma antes de llamar a ClimateTrade. |
| `step_attempts` | `INTEGER NOT NULL DEFAULT 0 CHECK (step_attempts >= 0)` | Intentos del paso actual. Vuelve a 0 al avanzar. |
| `next_attempt_at` | `TIMESTAMPTZ NULL` | Momento desde el que se puede reintentar. |
| `locked_until` | `TIMESTAMPTZ NULL` | Reserva temporal de la orden por un proceso. |

**Índice** `idx_compensations_worker_due` sobre `(next_attempt_at, created_at)`, parcial:

```sql
WHERE status IN ('PENDING', 'PROCESSING')
   OR (status = 'COMPLETED' AND email_status = 'PENDING' AND is_test = false)
```

**Migración**: con `ADD COLUMN IF NOT EXISTS` y `CREATE INDEX IF NOT EXISTS` en `ddl.sql`, que se puede ejecutar varias veces sobre una base existente. `verify.sql` suma una prueba para estas columnas.

**Columnas existentes que llena el worker**: `status`, `email_status`, `kg_co2_offset`, `fx_rate`, `climatetrade_tx_id`, `climatetrade_tx_hashes`, `climatetrade_cost_amount`, `climatetrade_cost_currency`, `certificate_url`, `brevo_message_id`, `retry_count` (acumulado de todos los pasos) y `last_error`.

---

## 2. Pasos de una orden

El paso no se guarda: se deduce de los datos, para que nunca los contradiga.

| Paso | Condición |
|---|---|
| **Compra** | `status` es `PENDING` o `PROCESSING`, y `purchase_requested_at` es nulo |
| **Compra incierta** | `status` es `PENDING` o `PROCESSING`, `purchase_requested_at` tiene valor y `climatetrade_tx_id` es nulo. No se comprueba hasta 5 minutos después de la marca |
| **Certificado** | `status = COMPLETED` y `certificate_url` es nulo |
| **Correo** | `status = COMPLETED`, `certificate_url` tiene valor y `email_status = PENDING` |
| **Terminada** | `email_status = SENT`; `is_test = true` con `status = COMPLETED`; o en contingencia, a la espera de un operador |

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PROCESSING: el worker reserva la orden
    PROCESSING --> PROCESSING: fallo temporal, espera y reintenta
    PROCESSING --> COMPLETED: compra confirmada + cobro (misma transacción)
    PROCESSING --> FAILED: 5 intentos, rechazo o compra incierta
    FAILED --> PENDING: el operador reprocesa
    FAILED --> COMPLETED: el operador confirma que sí se compró
```

El correo tiene su propio estado (`PENDING`, `SENT`, `FAILED`). Si falla, `status` sigue en `COMPLETED`.

**Órdenes de prueba** (`is_test = true`): pasan a `COMPLETED` con sus kg calculados. Los datos de compra quedan nulos y `email_status` permanece en `PENDING`; el barrido las ignora.

---

## 3. Reglas de cálculo

| Dato | Regla |
|---|---|
| `kg_co2_offset` | `bonos_quantity × 10` (constante `KG_CO2_PER_BONO`) |
| Toneladas a comprar | `kg_co2_offset / 1000`, sin redondear |
| `fx_rate` | TRM del día en Bogotá, en COP por USD. Es informativa. |
| Valor del cobro | `cost_merchant_cop`, fijado por la API de Ingesta. No se recalcula. |

Si `kg_co2_offset` es menor que `projects.min_purchase_kg_co2`, la orden pasa a contingencia. Ese valor se mantiene en 1 hasta saber si el mínimo de 1.000 kg que declara ClimateTrade aplica a las compras por API (V3). `available_tons_co2` no bloquea.

---

## 4. Operaciones críticas

### 4.1 Reservar una orden

```sql
UPDATE compensations
SET locked_until = clock_timestamp() + INTERVAL '3 minutes',
    status = CASE WHEN status = 'PENDING' THEN 'PROCESSING'::compensation_status ELSE status END
WHERE id = $1
  AND (locked_until IS NULL OR locked_until < clock_timestamp())
  AND (next_attempt_at IS NULL OR next_attempt_at <= clock_timestamp())
  AND (status IN ('PENDING', 'PROCESSING')
       OR (status = 'COMPLETED' AND email_status = 'PENDING' AND is_test = false))
RETURNING *;
```

Si no devuelve filas, otro proceso la tiene, aún no le toca o ya terminó: no se hace nada.

El valor de `locked_until` identifica la reserva: los cambios posteriores solo se aplican si sigue siendo el mismo. Así, un proceso lento cuya reserva venció no puede comprar ni modificar la orden que ya tomó otro.

`step_attempts` aumenta **antes** de cada intento, para que una caída del proceso también cuente. El barrido usa la misma condición con `FOR UPDATE SKIP LOCKED`, y espera 60 segundos antes de tomar una orden `PENDING` nueva para dar prioridad al aviso.

### 4.2 Registrar la compra y el cobro

Una sola transacción, sin llamadas externas dentro:

```sql
BEGIN;
UPDATE compensations
SET status = 'COMPLETED', climatetrade_tx_id = $2, climatetrade_tx_hashes = $3,
    climatetrade_cost_amount = $4, climatetrade_cost_currency = $5, certificate_url = $6,
    kg_co2_offset = $7, fx_rate = $8,
    step_attempts = 0, next_attempt_at = NULL, last_error = NULL
WHERE id = $1 AND climatetrade_tx_id IS NULL
  AND purchase_requested_at IS NOT NULL AND is_test = false;   -- debe afectar exactamente 1 fila

INSERT INTO merchant_ledger (merchant_id, entry_type, amount_cop, reference_id, metadata)
VALUES ($9, 'DEBIT_OFFSET', $10, $1::text, $11);
COMMIT;
```

- `reference_id` es el identificador de la compensación, según el [contrato 001, sec. 3.2](../001-postgres-database-schema/contracts/database-schema.contract.md). El número de orden de la tienda va en `metadata`.
- El saldo lo calcula el trigger `trg_apply_ledger_entry`; el worker nunca lo modifica.
- `uq_ledger_debit_per_order` impide un segundo cobro. Si salta, se revierte todo y se registra una alerta.
- `kg_co2_offset` y `fx_rate` se guardan desde la marca de compra, para no perderlos si la registra un operador. Se borran si se confirma que no hubo compra.
- Con `cost_merchant_cop = 0` se omite el `INSERT`, porque la tabla exige valores mayores que 0.

### 4.3 Enviar a contingencia

En una sola transacción se marca el fallo (`status` o `email_status` en `FAILED`) y se inserta en `dlq_events`. Así cada fallo genera un único evento.

| Campo | Contenido |
|---|---|
| `order_id` | Número de orden de la tienda |
| `payload_raw` | `compensation_id`, paso que falló y solicitud original |
| `error_code` | Código de la tabla siguiente |
| `error_stack` | Detalle técnico, sin claves |
| `retry_count` | Intentos del paso |

| `error_code` | Significado |
|---|---|
| `CLIMATETRADE_HTTP_<código>` | ClimateTrade respondió con ese error |
| `CLIMATETRADE_UNREACHABLE` | No se pudo conectar |
| `CLIMATETRADE_INSUFFICIENT_BALANCE` | Falta recargar el saldo prepago |
| `PURCHASE_OUTCOME_UNKNOWN` | No se sabe si se compró; exige revisión humana |
| `BELOW_MIN_PURCHASE` | Cantidad inferior al mínimo del proyecto |
| `FX_RATE_UNAVAILABLE` | Sin TRM de los últimos 5 días |
| `CERTIFICATE_NOT_AVAILABLE` | Compra hecha, pero el certificado no llegó |
| `BREVO_HTTP_<código>` | Brevo respondió con ese error |
| `BREVO_UNREACHABLE` | No se pudo conectar con Brevo |
| `BREVO_INVALID_RESPONSE`, `CLIMATETRADE_INVALID_RESPONSE` | Respondieron con un formato distinto al documentado |
| `PROCESSING_INTERRUPTED` | El proceso se cayó en los 5 intentos, sin llegar a comprar |
| `INVALID_EVENT` | Aviso ilegible o de una orden inexistente |

---

## 5. Marca de entorno en la base de datos

```sql
ALTER DATABASE treetokens_db SET app.stage = 'preproduction';
```

El worker lee `current_setting('app.stage', true)` al arrancar y se detiene si no es `preproduction`. No forma parte de `ddl.sql`, porque el mismo esquema se usará en producción.
