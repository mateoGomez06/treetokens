# Data Model: Panel de Administración con datos reales

**Feature**: `004-admin-panel` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

El panel usa las 7 tablas existentes. Se agregan 3 tablas, 3 columnas y 10 índices en `database/ddl.sql`, sin modificar ni borrar datos.

---

## 1. Tablas nuevas

### `user_sessions`: sesiones abiertas

| Columna | Tipo | Regla |
|---|---|---|
| `token_hash` | `VARCHAR(64)` PK | SHA-256 del identificador de la cookie |
| `user_id` | `UUID` → `users` | Obligatoria. Se borra con el usuario |
| `created_at` | `TIMESTAMPTZ` | |
| `last_seen_at` | `TIMESTAMPTZ` | Último uso de la persona; se actualiza como máximo una vez por minuto |
| `expires_at` | `TIMESTAMPTZ` | `created_at` + 8 horas |

Una sesión es válida si `expires_at` no ha pasado, `last_seen_at` tiene menos de 30 minutos, y la cuenta está activa y tiene un rol de STA. Las vencidas se borran al iniciar sesión.

### `user_access_tokens`: enlaces para fijar la contraseña

| Columna | Tipo | Regla |
|---|---|---|
| `token_hash` | `VARCHAR(64)` PK | SHA-256 del código del enlace |
| `user_id` | `UUID` → `users` | Obligatoria. Se borra con el usuario |
| `created_at` | `TIMESTAMPTZ` | |
| `expires_at` | `TIMESTAMPTZ` | `created_at` + 24 horas |
| `used_at` | `TIMESTAMPTZ` NULL | Con valor, ya no sirve |

Pedir un enlace nuevo anula los anteriores. Máximo 3 enlaces por cuenta y hora.

### `admin_audit_log`: registro de cambios

| Columna | Tipo | Regla |
|---|---|---|
| `id` | `UUID` PK | `uuidv7()` |
| `user_id` | `UUID` → `users` | Obligatoria. Impide borrar al usuario |
| `action` | `VARCHAR(60)` | Ver la lista en el [contrato](contracts/panel-interfaces.contract.md) |
| `entity_type` | `VARCHAR(40)` | `merchant`, `api_key`, `ledger`, `dlq_event`, `project`, `user` |
| `entity_id` | `UUID` | |
| `changes` | `JSONB` | Valores anterior y nuevo. Sin secretos ni datos de compradores |
| `created_at` | `TIMESTAMPTZ` | |

Un disparador rechaza `UPDATE` y `DELETE`.

---

## 2. Columnas nuevas

| Tabla | Columna | Tipo | Uso |
|---|---|---|---|
| `users` | `failed_login_count` | `INTEGER NOT NULL DEFAULT 0` | Fallos seguidos; vuelve a 0 al entrar o al cambiar la contraseña |
| `users` | `locked_until` | `TIMESTAMPTZ NULL` | Fin del bloqueo de 15 minutos |
| `dlq_events` | `resolution_note` | `TEXT NULL` | Motivo del cierre. Con valor, se cerró sin reprocesar |

Una cuenta recién creada tiene en `password_hash` un valor que ninguna contraseña cumple, hasta que la persona fija la suya.

---

## 3. Índices nuevos

| Índice | Sobre | Para |
|---|---|---|
| `uq_ledger_reference` (único) | `merchant_ledger (merchant_id, entry_type, upper(btrim(reference_id)))`, solo `CREDIT_PAYMENT` y `ADJUSTMENT` | Impedir pagos y ajustes repetidos |
| `idx_ledger_recent` | `merchant_ledger (created_at DESC, id DESC)` | Movimientos de todos los comercios |
| `idx_compensations_recent` | `compensations (is_test, created_at DESC, id DESC)` | Lista y totales del mes |
| `idx_compensations_order_prefix` | `compensations (external_order_id text_pattern_ops)` | Buscar por número de orden |
| `idx_compensations_tx_prefix` | `compensations (climatetrade_tx_id text_pattern_ops)`, solo con valor | Buscar por referencia de compra |
| `idx_compensations_email` | `compensations (lower(customer_email))` | Buscar por correo |
| `idx_user_sessions_user` | `user_sessions (user_id)` | Cerrar las sesiones de una cuenta |
| `idx_user_access_tokens_user` | `user_access_tokens (user_id, created_at DESC)` | Contar y anular enlaces |
| `idx_admin_audit_log_entity` | `admin_audit_log (entity_type, entity_id, created_at DESC)` | Historial de un elemento |

`uq_ledger_reference` no se puede crear si ya hay pagos repetidos. `ddl.sql` se detiene en ese caso y los muestra; como los movimientos no se borran, STA decide cómo tratarlos.

---

## 4. Qué puede escribir el panel

| Tabla | Operación del panel |
|---|---|
| `merchants` | Crear; cambiar nombre, contacto, tarifa y estado. **Nunca** `current_balance_cop` |
| `merchant_api_keys` | Crear; fijar vencimiento o desactivar |
| `merchant_ledger` | Solo insertar `CREDIT_PAYMENT` y `ADJUSTMENT` |
| `dlq_events` | Solo cerrar con motivo. El reproceso lo escribe el worker |
| `projects` | Solo `is_active` |
| `users`, `user_sessions`, `user_access_tokens` | Administrar cuentas y sesiones |
| `admin_audit_log` | Solo insertar |
| `compensations` | **Nada**: solo lectura |

---

## 5. Reglas de los datos

- **Signo de los movimientos**: `DEBIT_OFFSET` suma a la deuda y `CREDIT_PAYMENT` resta. `ADJUSTMENT` depende de `metadata.direction` (`DEBIT` suma, `CREDIT` resta).
- **Metadatos**: los pagos guardan `registered_by`; los ajustes guardan `direction`, `reason` y `registered_by`. `registered_by` es el identificador del usuario.
- **Estado de cuenta de un mes**: saldo anterior (suma de lo previo al mes) + cobros − pagos ± ajustes = saldo final.
- **Mes**: de las 00:00 del día 1 a las 00:00 del día 1 siguiente, hora de Colombia (UTC−5).
- **Alerta de descuadre**: `v_merchant_balance_audit.discrepancy_cop` distinto de 0.
- **Compra incierta**: `purchase_requested_at` con valor y `climatetrade_tx_id` vacío.
- **Proyecto en uso**: el único con `is_active = true`. El cambio desactiva uno y activa otro en la misma transacción.
- **Último administrador**: antes de desactivar una cuenta o cambiar su rol se bloquean las filas de los administradores activos, para que dos cambios simultáneos no dejen el panel sin ninguno.

## 6. Estados

```text
Comercio:   ACTIVE ⇄ SUSPENDED                    (INACTIVE se muestra, pero no se cambia desde el panel)
Llave:      vigente → por vencer (24 h) → vencida
            vigente → anulada
Cuenta:     invitada → activa ⇄ inactiva          (bloqueada 15 min tras 5 fallos)
Evento:     pendiente → reprocesado               (lo hace el worker)
            pendiente → cerrado con motivo
```
