# Research: Worker de Compensaciones

**Feature**: `003-async-worker` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

Cada decisión indica si se apoya en una fuente consultada o si queda por verificar.

---

## 1. Qué activa el worker y quién controla los reintentos

**Decision**: La base de datos es la fuente de verdad del estado y de los reintentos. Hay dos disparadores sobre el mismo caso de uso:

1. **Aviso** de Pub/Sub (push a Cloud Run), para procesar cada orden casi de inmediato.
2. **Barrido** cada minuto (Cloud Scheduler en la nube, un temporizador en local), que recoge órdenes sin aviso y reintentos vencidos.

**Rationale**:

- La spec exige un máximo exacto de 5 intentos por paso (FR-015). Pub/Sub solo ofrece un máximo aproximado: su documentación indica que un mensaje puede entregarse más veces de las configuradas.
- El barrido cubre los avisos perdidos (FR-001) sin otro mecanismo.
- En local no existe Pub/Sub: el `LocalEventPublisher` de la API guarda los avisos en su propia memoria y otro proceso no puede leerlos. Con el barrido, el ciclo completo funciona sin la nube.

**Alternatives considered**:

- *Reintentos solo con Pub/Sub*: el conteo es aproximado y común a toda la orden, no por paso.
- *Solo barrido, sin Pub/Sub*: es más simple, pero la Constitución (sec. 1.3) define el worker como activado por Pub/Sub, y cada orden esperaría hasta un minuto.

---

## 2. Cómo evitar una compra doble

**Decision**: Tres defensas, en este orden:

1. **Reserva de la orden** con una actualización atómica y vencimiento de 3 minutos (`locked_until`). De dos avisos simultáneos, solo uno obtiene la orden.
2. **Marca de compra iniciada** (`purchase_requested_at`), confirmada en la base de datos *antes* de llamar a ClimateTrade.
3. **Regla de reanudación**: si hay marca y no hay `climatetrade_tx_id`, el resultado es incierto. Nunca se compra de nuevo sin comprobar, y la comprobación espera 5 minutos desde la marca. Preguntar antes podría no mostrar una compra todavía en curso.

**Rationale**: Un proceso puede morir entre la compra y su registro. Sin la marca previa, la orden parecería no comprada y se compraría otra vez. La reserva vence después del tiempo máximo de la petición (120 s), así que no puede haber dos procesos comprando la misma orden.

**Alternatives considered**:

- *Mantener abierta una transacción con `FOR UPDATE` durante la llamada*: retiene conexiones hasta 60 s y, si el proceso muere, no deja rastro del intento.
- *Confiar en una clave de idempotencia de ClimateTrade*: la documentación oficial no ofrece ninguna.

---

## 3. Qué fallos de compra se pueden reintentar

**Decision**:

| Resultado | Interpretación | Acción |
|---|---|---|
| No se pudo conectar (DNS, conexión rechazada, TLS) | No llegó a ClimateTrade | Reintentar |
| `429`, `503` | Rechazada sin procesar | Reintentar |
| `401`, `403` | Clave o permisos incorrectos; no hubo compra | Reintentar y registrar alerta |
| Saldo insuficiente | No hubo compra | Reintentar; causa propia en contingencia |
| Otros `4xx` | Rechazo definitivo | Contingencia inmediata |
| Tiempo agotado, conexión cortada, `500`, `502`, `504` o respuesta ilegible | **Incierto** | Comprobar; si no es posible, contingencia |

**Rationale**: La Ley IV pide reintentar 502 y 504, pero la Ley II prohíbe la compra doble sin excepciones. Un 504 puede ocurrir después de una compra exitosa, así que primero se comprueba.

**Por verificar**: que `503` signifique siempre "no procesada" (V4) y que la referencia propia aparezca al consultar las compras (V2). La consulta existe, pero si no permite identificar la compra con certeza, ese caso requiere revisión humana y **SC-005 no se cumple al 100 %**.

---

## 4. Tiempos de reintento

**Decision**: 5 intentos por paso con esperas de 1, 5, 15 y 60 minutos, cada una con variación aleatoria de ±20 %. El contador vuelve a cero al avanzar de paso.

**Rationale**: Cubre caídas de hasta unos 65 minutos aun con la variación mínima (81 minutos nominales), y el primer reintento respeta la meta de 5 minutos (SC-001). El barrido corre cada minuto, el intervalo mínimo de Cloud Scheduler, por lo que esperas menores no aportan.

**Alternatives considered**: *Reintentar dentro de la misma petición*: consume el tiempo de la petición y no sirve para caídas de minutos.

---

## 5. ClimateTrade

**Decision**: Integrar mediante un puerto (`CarbonOffsetProvider`) con un adaptador real y un simulador. El contrato separa lo confirmado de lo pendiente en [climatetrade.contract.md](contracts/climatetrade.contract.md). Los puntos pendientes se comprueban en preproducción antes de la compra de ensayo.

**Rationale**: La [documentación oficial](https://developers.climatetrade.com/getting_started/) es pública y define los campos, la unidad (toneladas) y las consultas. No describe claves de idempotencia ni errores temporales, por lo que las defensas de la sección 2 siguen siendo necesarias. El simulador permite construir y probar sin gastar saldo.

**Dato importante**: ClimateTrade mantiene activo su propio correo de recibo. En preproducción se le envía el buzón de pruebas como correo del cliente, para que ese recibo tampoco llegue a un comprador (FR-020).

---

## 6. Correo con Brevo

**Decision**: `POST https://api.brevo.com/v3/smtp/email` con el HTML generado en el repositorio (español e inglés), `IdempotencyKey` igual al identificador de la compensación y una etiqueta con ese mismo identificador. Desde el segundo intento se consulta `GET /v3/smtp/emails` por destinatario y etiqueta antes de reenviar.

**Rationale**:

- Brevo descarta solicitudes repetidas con la misma clave, pero solo durante 15 minutos.
- La consulta de correos devuelve `tags` y `messageId`, así que sirve para confirmar envíos más antiguos. Se hace en todo reintento, sin medir los 15 minutos: es más simple y también cubre una caída del worker.
- Generar el HTML en el repositorio permite probar la neutralización de etiquetas (FR-014) sin depender de la configuración de Brevo.

**Alternatives considered**:

- *Plantillas en Brevo*: facilitan editar el texto, pero dependen de la cuenta, que aún no está decidida. Se pueden adoptar después sin cambiar el puerto.
- *Modo sandbox de Brevo (`X-Sib-Sandbox: drop`)*: valida el formato, pero no entrega nada. Sirve como prueba inicial, no reemplaza el buzón de pruebas.

**Fuentes**: [envío](https://developers.brevo.com/reference/send-transac-email), [idempotencia](https://developers.brevo.com/changelog/2021/11/10), [consulta](https://developers.brevo.com/reference/get-transac-emails-list), [sandbox](https://developers.brevo.com/docs/using-sandbox-mode).

---

## 7. Tasa de cambio (TRM)

**Decision**: Conjunto oficial `32sa-8pi3` de datos.gov.co, consultado por la fecha de Bogotá dentro del rango `vigenciadesde`–`vigenciahasta`. Se obtiene **antes** de comprar y se guarda en memoria por fecha. Si no hay tasa del día, se usa la última con un máximo de 5 días.

**Rationale**: Es público, no pide clave y resuelve fines de semana y festivos: la consulta del domingo 2026-12-27 devolvió 3.386,60, vigente del 25 al 28. Obtenerla antes de comprar evita que un fallo de la tasa deje una compra a medio registrar.

**Comprobado el 2026-12-30**: TRM de 3.419,64 COP. Con esa tasa, 10 kg a 4,40 USD/t más 15 % de comisión cuestan unos 0,051 USD, cerca de 173 COP.

**Fuente**: [datos.gov.co](https://www.datos.gov.co/resource/32sa-8pi3.json).

---

## 8. Seguridad de los puntos de entrada

**Decision**: El servicio de Cloud Run no es público. Solo las cuentas de servicio de Pub/Sub y Cloud Scheduler tienen el rol `run.invoker`, y Google valida su identidad antes de que la petición llegue al worker.

**Rationale**: Es el mecanismo documentado para push autenticado y evita escribir código de autenticación propio.

**Fuentes**: [Pub/Sub con Cloud Run](https://docs.cloud.google.com/run/docs/triggering/pubsub-push), [propiedades de suscripción](https://docs.cloud.google.com/pubsub/docs/subscription-properties), [manejo de fallos](https://docs.cloud.google.com/pubsub/docs/handling-failures).

---

## 9. Bloqueo de producción

**Decision**: El worker se niega a arrancar si no se cumplen todas estas condiciones:

| Control | Valor exigido |
|---|---|
| `APP_STAGE` | `preproduction` |
| Servidor de `CLIMATETRADE_BASE_URL` | `pre.backend.climatetrade.com` |
| `CLIMATETRADE_INTEGRATION_CODE` | `prueba` |
| `EMAIL_REDIRECT_TO` | Correo válido |
| Marca `app.stage` de la base de datos | `preproduction` |

**Rationale**: La marca en la base de datos impide anotar cobros de prueba en las cuentas reales, que no se pueden borrar (FR-021). Una clave de producción no se reconoce por su forma, pero contra el servidor de preproducción no puede comprar bonos reales.

**Alternatives considered**: *Revisar que el nombre de la base no contenga "prod"*: frágil y fácil de eludir por error.

---

## 10. Organización del código

**Decision**: Servicio autónomo en `services/async-worker/`, con las mismas herramientas y arquitectura de la API de Ingesta: Node 20, TypeScript 5 estricto, Fastify 5, Zod 3, `pg` 8, Jest y `fetch` nativo. Sin dependencias nuevas.

**Rationale**: El equipo ya conoce esa estructura y el repositorio no usa paquetes compartidos. Lo que se repetiría (conexión a la base y configuración) es poco.

**Alternatives considered**: *Agregar el worker dentro de la API*: mezcla compras lentas con el checkout y va contra la Ley III.
