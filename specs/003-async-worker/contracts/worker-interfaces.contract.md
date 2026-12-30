# Contract: Entradas y salidas del worker

---

## 1. Puntos de entrada HTTP

El servicio no es público. En la nube solo lo pueden invocar Pub/Sub y Cloud Scheduler (rol `run.invoker`).

| Ruta | La invoca | Respuesta |
|---|---|---|
| `GET /health` | Cloud Run | `200` con base de datos conectada; `503` si no |
| `POST /pubsub/compensation-requested` | Pub/Sub | `204` si el aviso quedó atendido; `503` si la base de datos no está disponible |
| `POST /pubsub/dead-letter` | Pub/Sub, cola de fallidos | `204`; `503` si la base de datos no está disponible |
| `POST /tasks/sweep` | Cloud Scheduler, cada minuto | `200` con el resumen del barrido |

### 1.1 Aviso de orden nueva

Sobre estándar de Pub/Sub. `message.data` contiene en base64 el evento que ya publica la API de Ingesta:

```json
{
  "compensation_id": "uuid",
  "merchant_id": "uuid",
  "is_test": false,
  "external_order_id": "ORD-1042"
}
```

- El aviso solo indica **qué orden mirar**. Los demás datos se leen siempre de la base de datos.
- `204` significa "atendido", no "comprado": un fallo temporal se programa en la base de datos y también responde `204`.
- Un aviso ilegible, o de una orden que no existe, se guarda en `dlq_events` como `INVALID_EVENT` y responde `204`.

### 1.2 Cola de fallidos de Pub/Sub

Recibe avisos que el worker no pudo atender tras 5 entregas, por ejemplo por estar caído. Si la orden existe, no se crea evento de contingencia: el barrido la procesará. Si no existe, se guarda como `INVALID_EVENT`.

### 1.3 Barrido

```json
{ "claimed": 12, "completed": 9, "rescheduled": 2, "failed": 1 }
```

Procesa hasta 20 órdenes por barrido, 5 en paralelo, y deja de tomar nuevas a los 50 segundos. Reserva cada orden justo antes de procesarla, para que la reserva no venza mientras espera turno. Responde `503` si la base de datos no está disponible. En local lo ejecuta un temporizador (`WORKER_SWEEP_INTERVAL_MS`).

---

## 2. Correo (Brevo)

`POST https://api.brevo.com/v3/smtp/email` con cabecera `api-key`.

| Campo | Valor |
|---|---|
| `sender` | `EMAIL_SENDER_NAME` y `EMAIL_SENDER_ADDRESS` |
| `to` | En preproducción, siempre `EMAIL_REDIRECT_TO` |
| `subject` | Según idioma; en preproducción empieza con `[PRUEBA]` |
| `htmlContent` | Plantilla del repositorio con los datos ya neutralizados |
| `textContent` | El mismo mensaje en texto plano |
| `attachment` | No se envía todavía: Brevo rechaza el correo si no puede descargar el archivo, y no se sabe si el enlace es público (V5). El enlace va siempre en el cuerpo |
| `headers.IdempotencyKey` | Identificador de la compensación |
| `tags` | `["treetokens-certificate", <identificador de la compensación>]` |

| Respuesta | Acción |
|---|---|
| `201` | Guardar `messageId` en `brevo_message_id` y marcar `SENT` |
| `429`, `5xx`, sin respuesta | Reintentar. Desde el segundo intento se consulta antes `GET /v3/smtp/emails` por correo y etiqueta. Si la consulta falla, no se envía y se reintenta después |
| `400` con `duplicate_request` | Ya se había enviado: marcar `SENT` y recuperar el `messageId` con la misma consulta, si es posible |
| `401`, `403` | Reintentar y registrar alerta |
| Otros `4xx` | Contingencia inmediata |

---

## 3. Reproceso de una orden en contingencia

Se hace con el botón del panel ([spec 004](../../004-admin-panel/contracts/panel-interfaces.contract.md), sección 4) o con esta herramienta de línea de comandos. Las dos usan la misma lógica.

```bash
npm run reprocess -- --dlq-id <uuid> --operator <correo>
```

| Situación | Comportamiento |
|---|---|
| Fallo normal | Reinicia los intentos y continúa desde el paso que falló |
| `PURCHASE_OUTCOME_UNKNOWN` | Exige `--outcome` después de revisar en ClimateTrade |
| `--outcome not-purchased` | Borra la marca de compra y vuelve a comprar |
| `--outcome purchased --tx-id … --cost-amount … --cost-currency … [--certificate-url …]` | Registra la compra existente y el cobro, sin comprar |
| `--tx-id` que ya pertenece a otra orden | Se niega y lo informa |
| Evento ya resuelto | Se niega y lo informa |

El operador debe existir en `users` con rol `SUPERADMIN` o `STA_OPERATOR`. El comando no compra ni envía nada: devuelve la orden al worker, que la toma en el próximo barrido. El evento queda resuelto con fecha y responsable, y el cambio se anota en `admin_audit_log`. Si la orden vuelve a fallar, se crea un evento nuevo.

---

## 4. Configuración

| Variable | Valor en esta fase |
|---|---|
| `APP_STAGE` | `preproduction` (único valor admitido) |
| `DATABASE_URL` | Base de datos exclusiva de preproducción |
| `CLIMATETRADE_PROVIDER` | `mock` o `http` |
| `CLIMATETRADE_BASE_URL` | `https://pre.backend.climatetrade.com` |
| `CLIMATETRADE_INTEGRATION_CODE` | `prueba` |
| `CLIMATETRADE_API_KEY` | Desde Secret Manager; obligatoria con `http` |
| `EMAIL_PROVIDER` | `mock` o `brevo` |
| `BREVO_API_KEY` | Desde Secret Manager; obligatoria con `brevo` |
| `EMAIL_REDIRECT_TO` | Buzón de pruebas de STA (obligatorio) |
| `EMAIL_SENDER_ADDRESS`, `EMAIL_SENDER_NAME` | Remitente verificado en Brevo |
| `FX_PROVIDER` | `mock` o `trm` |
| `WORKER_SWEEP_INTERVAL_MS` | `5000` en local; `0` en la nube |

Las demás variables (`PORT`, `LOG_LEVEL`, conexión a la base de datos) tienen valores por defecto en [`.env.example`](../../../services/async-worker/.env.example).

Las claves nunca se escriben en `.env.example`, en el código ni en la imagen de Docker.
