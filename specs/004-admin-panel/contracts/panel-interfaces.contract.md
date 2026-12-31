# Contrato: Interfaces del panel

**Feature**: `004-admin-panel` | **Date**: 2026-12-30 | **Plan**: [plan.md](../plan.md)

---

## 1. Pantallas

| Dirección | Contenido | Quién |
|---|---|---|
| `/login` | Ingreso con correo y contraseña | Sin sesión |
| `/recuperar` | Pedir enlace de contraseña | Sin sesión |
| `/crear-contrasena` | Fijar contraseña con el enlace | Sin sesión |
| `/` | Resumen del mes | Rol de STA |
| `/compensaciones`, `/compensaciones/{id}` | Órdenes y detalle | Rol de STA |
| `/contingencia`, `/contingencia/{id}` | Órdenes con error | Rol de STA |
| `/facturacion` | Estado de cuenta y movimientos | Rol de STA |
| `/comercios`, `/comercios/{id}` | Comercios y llaves | Rol de STA; los cambios, según la sección 3 |
| `/configuracion` | Proyecto en uso y usuarios | `SUPERADMIN` |

Filtros permitidos en la dirección: `mes` (`2026-12`), `ambiente` (`real` o `prueba`), `estado`, `comercio` y `desde` (última fila vista). En `/contingencia`, `estado` es `resueltos` o `todos`; sin él se ven las pendientes. El texto buscado **nunca** va en la dirección.

El código del enlace de contraseña va después de `#`, para que no quede en los registros del servidor.

Sin sesión, toda pantalla lleva a `/login`. Con sesión pero sin permiso, muestra "No tienes permiso para ver esto".

---

## 2. Rutas HTTP

| Ruta | Uso | Respuesta |
|---|---|---|
| `GET /api/facturacion/export?mes=&comercio=` | Descargar movimientos | `200` CSV; `401` sin sesión; `503` si no se pudo preparar |
| `POST /api/actividad` | Avisar que la persona sigue usando el panel | `204` siempre |
| `GET /api/health` | Estado del servicio, sin datos | `200` o `503` |

**CSV**: `Fecha;Comercio;Tipo;Referencia;Cobro COP;Pago COP;Motivo;Registrado por`, en UTF-8 con BOM y hora de Colombia, del más antiguo al más reciente. En los cobros, la referencia es el número de la orden. Un ajuste va en la columna `Cobro COP` si sube la deuda y en `Pago COP` si la baja.

---

## 3. Cambios (*Server Actions*)

Todas comprueban sesión y permiso, validan con Zod (`strictObject`) y guardan el registro de cambios en la misma transacción.

| Acción | Datos | Permiso | Errores propios | Registro |
|---|---|---|---|---|
| `signIn` | correo, contraseña | — | `INVALID_CREDENTIALS` | — |
| `signOut` | — | Sesión | — | — |
| `requestPasswordLink` | correo | — | Ninguno: siempre la misma respuesta | — |
| `setPassword` | código, contraseña | — | `LINK_INVALID`, `WEAK_PASSWORD` | `user.password_set` |
| `searchOrders` | texto | Ambos | — | — |
| `reprocessDlqEvent` | evento, resultado de la compra | Ambos | Sección 4 | `dlq.reprocessed` (lo escribe el worker) |
| `reprocessPending` | — | Ambos | — | Uno por evento |
| `closeDlqEvent` | evento, motivo (10 a 500 caracteres) | Ambos | `ALREADY_RESOLVED` | `dlq.closed` |
| `registerPayment` | comercio, valor, referencia | Ambos | `DUPLICATE_REFERENCE` (incluye el pago existente), `EXCEEDS_DEBT` | `ledger.payment` |
| `registerAdjustment` | comercio, valor, sentido, motivo, referencia del formulario | `SUPERADMIN` | `DUPLICATE_REFERENCE`, `EXCEEDS_DEBT` | `ledger.adjustment` |
| `setMerchantStatus` | comercio, estado visto | Ambos | `STALE_DATA` | `merchant.status` |
| `createMerchant` | código, nombre, correo, tarifa | `SUPERADMIN` | `CODE_TAKEN` | `merchant.created` |
| `updateMerchant` | comercio, valores vistos y nuevos | `SUPERADMIN` | `STALE_DATA` | `merchant.updated` |
| `renewApiKey` | comercio, tipo, llave vista, anular de inmediato | `SUPERADMIN` | `STALE_DATA` | `api_key.renewed` |
| `selectProject` | proyecto visto, proyecto nuevo | `SUPERADMIN` | `STALE_DATA` | `project.selected` |
| `createUser` | correo, rol de STA | `SUPERADMIN` | `EMAIL_TAKEN` | `user.created` |
| `updateUser` | usuario, rol, estado | `SUPERADMIN` | `LAST_SUPERADMIN`, `STALE_DATA` | `user.updated` |

**Errores comunes**: `UNAUTHENTICATED`, `FORBIDDEN`, `INVALID_INPUT` (con el campo) y `UNAVAILABLE`. La persona siempre ve un texto claro en español; nunca un mensaje interno.

**Detalles**

- `searchOrders` busca en todos los meses, en órdenes reales y de prueba. Muestra las 50 más recientes.
- `reprocessPending` atiende hasta 50 eventos por clic, uno tras otro, y se detiene si el worker deja de responder. Responde cuántos volvieron al proceso, cuántos esperan revisión de la compra, cuántos fallaron y cuántos siguen pendientes.
- `closeDlqEvent` deja la orden como estaba. El motivo queda en `dlq_events.resolution_note`; el registro de cambios solo guarda el identificador de la orden, porque el motivo lo escribe una persona y podría nombrar a un comprador.
- `createMerchant` crea el comercio activo, con una llave real y una de prueba. El código lleva de 3 a 50 letras minúsculas sin tilde, números o guiones, y no cambia después. La tarifa va de 1 a 1.000.000 de pesos enteros.
- `createMerchant` y `renewApiKey` devuelven el secreto una sola vez. La respuesta no se guarda en caché ni en registros.
- `renewApiKey` crea la llave nueva y deja la anterior 24 horas más, o la anula en ese momento si la persona lo elige. Si otra persona ya la renovó, responde `STALE_DATA` y no crea otra. También sirve para crear la primera llave de un comercio que no tiene.
- `setMerchantStatus` pasa de activo a suspendido y al revés. Un comercio inactivo se muestra, pero su estado no se cambia desde el panel.
- `updateUser`: cualquier cambio de rol o estado cierra las sesiones de esa cuenta.
- Un pago o ajuste que baja la deuda por debajo de cero exige una confirmación adicional en el formulario. El servidor lo comprueba con el saldo del momento: si cambió y falta esa confirmación, responde `EXCEEDS_DEBT` y no registra nada.
- El registro de cambios de un pago o ajuste guarda comercio, sentido, valor y saldo antes y después. La referencia y el motivo quedan solo en el movimiento, porque los escribe una persona.
- Si se corta la conexión al registrar, el formulario conserva los datos. Enviarlo otra vez no duplica el movimiento, porque lleva la misma referencia.

**Llaves**: `sta_live_<código>_<24 hex>` o `sta_test_<código>_<24 hex>`, con el código limitado a 10 letras o números. Secreto: `sk_live_<64 hex>` o `sk_test_<64 hex>`.

---

## 4. Ruta nueva del worker: reprocesar

`POST /admin/dlq-events/{id}/reprocess`

```json
{
  "operatorEmail": "operador@savingtheamazon.org",
  "outcome": {
    "kind": "PURCHASED",
    "txId": "CT-123",
    "costAmount": 0.05,
    "costCurrency": "USD",
    "certificateUrl": null
  }
}
```

`outcome` puede ser `null` (la compra no está en duda), `{ "kind": "NOT_PURCHASED" }` o el ejemplo anterior.

| Código | `error` | Qué ve el operador |
|---|---|---|
| `200` | — | "La orden volvió al proceso. En un minuto verás el resultado en Compensaciones." |
| `400` | `INVALID_REQUEST` | "Revisa los datos." |
| `403` | `OPERATOR_NOT_AUTHORIZED` | "Tu cuenta no puede hacer esto." |
| `404` | `EVENT_NOT_FOUND` | "Este error ya no existe." |
| `409` | `ALREADY_RESOLVED` | "Otra persona ya lo resolvió." |
| `409` | `EVENT_WITHOUT_ORDER` | "Este error no tiene una orden: solo se puede cerrar." |
| `409` | `NOT_IN_CONTINGENCY` | "La orden ya no tiene error." |
| `409` | `OUTCOME_REQUIRED` | "No se sabe si se compró. Revísala en ClimateTrade y responde." |
| `409` | `OUTCOME_NOT_EXPECTED` | "La compra de esta orden no está en duda." |
| `409` | `PURCHASE_ALREADY_USED` | "Esa referencia ya es de otra orden. Revísala en ClimateTrade." |
| `503` | `SERVICE_UNAVAILABLE` | "El servicio que procesa las órdenes no responde. No se confirmó ningún cambio: espera un momento y mira cómo quedó antes de repetir." |

`PURCHASE_ALREADY_USED` evita cobrarle a un comercio la compra de otra orden: en ClimateTrade todas se parecen y es fácil copiar la referencia equivocada.

**Acceso**: en la nube, solo la cuenta de servicio del panel, con `run.invoker`. La consola (`npm run reprocess`) sigue funcionando igual.

Si el panel no recibe respuesta en 15 segundos, vuelve a leer el evento antes de decir qué pasó: el worker pudo haberlo hecho.

---

## 5. Causas de error en lenguaje claro

| Código | Texto |
|---|---|
| `CLIMATETRADE_UNREACHABLE`, `CLIMATETRADE_TIMEOUT` | ClimateTrade no respondió |
| `CLIMATETRADE_INSUFFICIENT_BALANCE` | Falta saldo en ClimateTrade: hay que recargarlo antes de reintentar |
| `CLIMATETRADE_INVALID_RESPONSE`, `CLIMATETRADE_HTTP_<n>` | ClimateTrade rechazó o no pudo procesar la compra |
| `PURCHASE_OUTCOME_UNKNOWN` | No se sabe si el bono se compró: hay que revisarlo en ClimateTrade |
| `BELOW_MIN_PURCHASE` | La orden es menor que la compra mínima del proyecto |
| `FX_RATE_UNAVAILABLE` | No se consiguió la tasa de cambio |
| `CERTIFICATE_NOT_AVAILABLE` | El bono se compró, pero el certificado no está listo |
| `BREVO_UNREACHABLE`, `BREVO_INVALID_RESPONSE`, `BREVO_HTTP_<n>` | El bono se compró, pero el correo no salió |
| `PROCESSING_INTERRUPTED` | El proceso se cortó antes de terminar |
| `INVALID_EVENT` | Llegó un aviso que no se puede leer |
| Cualquier otro | Error no reconocido, con su código |

---

## 6. Puertos internos

| Puerto | Real | Simulado |
|---|---|---|
| `WorkerClient` | HTTP con token de identidad | No tiene: en local y en las pruebas se usa el worker real con sus simuladores |
| `AccountMailer` | Brevo | Muestra el enlace en la consola local |
| `SecretEncryptor` | KMS | AES-256-GCM local |
| `Clock` | Sistema | Fijo |

---

## 7. Configuración

| Variable | Obligatoria | Valor |
|---|---|---|
| `APP_STAGE` | Sí | Solo `preproduction` |
| `DATABASE_URL` | Sí | La base debe tener la marca `app.stage = 'preproduction'` |
| `PANEL_BASE_URL` | Sí | Dirección del panel. Fuera del equipo local debe usar `https` y `EMAIL_PROVIDER=brevo` |
| `DB_POOL_MAX` | No | Conexiones a la base de datos (10 por defecto) |
| `WORKER_BASE_URL` | Sí | `http://localhost:8081` en local. El panel y el worker deben estar los dos en el equipo o los dos en la nube |
| `WORKER_AUTH` | No | `none` (local, por defecto) o `google` |
| `EMAIL_PROVIDER` | No | `mock` (por defecto) o `brevo` |
| `BREVO_API_KEY`, `EMAIL_SENDER_ADDRESS` | Con `brevo` | La clave viene de Secret Manager |
| `EMAIL_SENDER_NAME` | No | `Saving The Amazon` por defecto |
| `SECRETS_PROVIDER` | No | `local` (por defecto) o `kms` |
| `LOCAL_ENCRYPTION_KEY` | Con `local` | La misma de la API de Ingesta |
| `GCP_KMS_KEY_NAME` | Con `kms` | Nombre de la llave |

`SECRETS_PROVIDER` debe ser `local` en el equipo y `kms` en la nube. El panel no arranca si falta algo o si se mezclan valores locales y de la nube. Ninguna variable usa el prefijo `NEXT_PUBLIC_`, que las enviaría al navegador.
