# Feature Specification: Worker de Compensaciones (compra del bono, cobro y certificado)

**Feature Branch**: `003-async-worker`

**Created**: 2026-12-30

**Status**: Draft

**Input**: User description: "Worker que toma cada orden pendiente, compra el bono en ClimateTrade (proyecto 774, año 2019), anota el cobro al comercio y envía el certificado por correo con Brevo. Si falla tras varios reintentos, guarda el error en dlq_events." Precisión posterior del usuario: se trabaja en el entorno de pruebas (preproducción).

---

## Resumen

Hoy las órdenes que envían los comercios quedan guardadas como pendientes y nadie las procesa. Esta funcionalidad completa el ciclo sin intervención humana: compra el bono de carbono, anota la deuda del comercio y entrega el certificado al comprador. Cuando algo no se puede resolver solo, lo deja visible para que un operador de Saving The Amazon (STA) lo atienda.

**Esta fase opera únicamente en preproducción.** La salida a producción se aprueba aparte.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Comprar el bono y anotar el cobro (Priority: P1) 🎯 MVP

Como Saving The Amazon, necesito que cada orden pendiente se convierta en una compra de bono en ClimateTrade y en un cobro al comercio, una sola vez, para cumplir lo que pagó el comprador y poder facturar al comercio a fin de mes.

**Why this priority**: Es el propósito del producto. Sin esto ninguna compensación se hace efectiva.

**Independent Test**: Registrar una orden pendiente en preproducción y comprobar que termina completada, con los datos de la compra guardados y un único cobro en la cuenta del comercio.

**Acceptance Scenarios**:

1. **Given** una orden real pendiente de 2 bonos de un comercio con tarifa de 500 COP, **When** el worker la procesa, **Then** se compra el bono del proyecto 774 año 2019, la orden queda completada con 20 kg de CO₂, el costo real, la tasa de cambio, la referencia de la compra y el enlace del certificado, y el saldo del comercio aumenta 1.000 COP.
2. **Given** una orden ya completada, **When** el aviso de esa orden llega otra vez, **Then** no se compra ni se cobra de nuevo.
3. **Given** dos avisos de la misma orden que llegan al mismo tiempo, **When** se procesan en paralelo, **Then** hay una sola compra y un solo cobro.
4. **Given** una orden de prueba del comercio (llave `sta_test_`), **When** el worker la procesa, **Then** queda completada como simulación, sin compra en ClimateTrade, sin cobro y sin correo.
5. **Given** una orden pendiente cuyo aviso se perdió, **When** pasan 10 minutos sin procesarse, **Then** el worker la detecta y la procesa sin intervención humana.

---

### User Story 2 - Entregar el certificado al comprador (Priority: P1)

Como comprador que compensó su huella, quiero recibir por correo mi certificado en mi idioma para tener la prueba de mi aporte.

**Why this priority**: Es lo único que el comprador ve del servicio y lo que sustenta la confianza en él.

**Independent Test**: Tomar una orden con la compra hecha y comprobar que llega un correo con el certificado correcto, y que un fallo del correo no altera la compra ni el cobro.

**Acceptance Scenarios**:

1. **Given** una orden con compra confirmada y certificado disponible, **When** el worker envía el correo, **Then** el mensaje llega en el idioma de la orden (español o inglés), con el nombre del comprador, los kg compensados y su certificado, y el envío queda registrado.
2. **Given** una orden cuyo correo ya se envió, **When** la orden se procesa otra vez, **Then** no se envía un segundo correo.
3. **Given** una orden comprada y cobrada cuyo correo falla, **When** se reintenta, **Then** solo se repite el correo.
4. **Given** un comprador cuyo nombre contiene código o etiquetas, **When** se arma el correo, **Then** ese contenido aparece como texto y no se ejecuta.

---

### User Story 3 - Reintentar y dejar visibles los fallos (Priority: P1)

Como operador de STA, necesito que los fallos temporales se resuelvan solos y que los definitivos queden registrados con su causa, para que ninguna orden pagada se pierda.

**Why this priority**: Hay dinero de por medio. Un fallo silencioso significa un comprador que pagó y no recibió nada.

**Independent Test**: Simular la caída de ClimateTrade y de Brevo, y comprobar los reintentos, el registro en contingencia y el reproceso posterior sin duplicados.

**Acceptance Scenarios**:

1. **Given** una caída temporal de ClimateTrade, **When** el servicio vuelve antes de agotar los reintentos, **Then** la orden se completa sin intervención humana.
2. **Given** un fallo que persiste, **When** se agotan 5 intentos, **Then** la orden queda como fallida y aparece en contingencia con comercio, orden, datos originales, causa y número de intentos.
3. **Given** un rechazo definitivo (por ejemplo, datos inválidos o año no admitido), **When** ocurre, **Then** pasa a contingencia de inmediato, sin gastar reintentos.
4. **Given** una compra enviada a ClimateTrade de la que no llegó respuesta, **When** el worker retoma la orden, **Then** primero comprueba si la compra existe; si no puede comprobarlo, la envía a contingencia para revisión humana y no vuelve a comprar.
5. **Given** una orden en contingencia ya corregida, **When** un operador ordena reprocesarla, **Then** continúa desde el paso que falló, sin repetir los ya cumplidos.

---

### User Story 4 - Trabajar en preproducción sin riesgo (Priority: P1)

Como responsable de STA, necesito probar el ciclo completo en preproducción con la certeza de que no se compran bonos reales ni se escribe a compradores reales.

**Why this priority**: Es la condición acordada para empezar. Un error de configuración podría gastar dinero real.

**Independent Test**: Procesar órdenes en preproducción y comprobar que todas las compras quedan en la integración de pruebas y todos los correos en el buzón de pruebas; intentar usar datos de producción y comprobar que el worker no arranca.

**Acceptance Scenarios**:

1. **Given** el worker en preproducción, **When** compra un bono, **Then** la compra queda registrada en la integración `prueba` de ClimateTrade.
2. **Given** el worker en preproducción, **When** envía un certificado, **Then** el correo llega al buzón de pruebas de STA y no al correo del comprador.
3. **Given** una configuración que mezcla preproducción y producción, **When** se inicia el worker, **Then** se niega a arrancar y explica el motivo.

---

### Edge Cases

- **Compra confirmada, pero el certificado aún no está listo**: la compra y el cobro se conservan; solo se reintenta obtener el certificado y después se envía el correo.
- **Interrupción entre la compra y su registro**: se trata como compra sin respuesta (User Story 3, escenario 4).
- **Saldo prepago insuficiente en ClimateTrade**: la orden sigue la política de reintentos y, si persiste, pasa a contingencia con una causa propia que indica que falta recargar saldo.
- **Comercio suspendido después de enviar la orden**: la orden se procesa, porque el comprador ya pagó. La suspensión solo impide órdenes nuevas.
- **Tarifa del comercio igual a 0 COP**: se compra y se envía el certificado, sin anotar cobro.
- **Cantidad inferior al mínimo de compra del proyecto**: pasa a contingencia con esa causa; no se redondea ni se compra de más.
- **Aviso de una orden que no existe o con datos ilegibles**: se registra en contingencia y no detiene las demás órdenes.
- **Tasa de cambio no disponible**: se usa la última publicada, con un máximo de 5 días de antigüedad; si no hay, se reintenta.
- **Correo del comprador inexistente**: el envío queda como fallido y pasa a contingencia; la compra y el cobro se conservan.

---

## Requirements *(mandatory)*

### Functional Requirements

**Procesamiento**

- **FR-001**: El sistema DEBE procesar automáticamente toda orden pendiente, incluidas aquellas cuyo aviso se perdió, tras un máximo de 10 minutos sin procesarse.
- **FR-002**: El sistema DEBE ejecutar los pasos en este orden: compra del bono, registro de la compra junto con el cobro, y envío del certificado.
- **FR-003**: El sistema DEBE recordar qué pasos cumplió cada orden y no repetirlos nunca, aunque la orden llegue varias veces o en paralelo.
- **FR-004**: Las órdenes de prueba de los comercios (`sta_test_`) DEBEN completarse como simulación, sin compra, cobro ni correo.

**Compra**

- **FR-005**: El sistema DEBE comprar el bono con el proyecto y el año asignados a la orden (hoy, proyecto 774 y año 2019) y con la integración del entorno en uso.
- **FR-006**: El sistema DEBE compensar 10 kg de CO₂ por cada bono de la orden (1 bono = 10 kg, 3 bonos = 30 kg). Es una cantidad fija: no cambia con el precio por tonelada ni con la tasa de cambio.
- **FR-007**: El sistema DEBE guardar de cada compra: referencia, prueba de trazabilidad, enlace del certificado, kg compensados, costo real con su divisa (incluida la comisión de plataforma) y tasa de cambio aplicada.
- **FR-008**: Si el resultado de una compra es incierto, el sistema NO DEBE volver a comprar hasta confirmar que la compra anterior no existe. Si no puede confirmarlo, DEBE enviar la orden a contingencia para revisión humana.

**Cobro**

- **FR-009**: El sistema DEBE anotar un único cobro por orden real comprada, por el valor fijado cuando se recibió la orden, como movimiento permanente en la cuenta del comercio.
- **FR-010**: La orden completada y su cobro DEBEN quedar registrados juntos: no puede existir una sin el otro, salvo con tarifa de 0 COP.
- **FR-011**: El sistema NO DEBE cobrar órdenes cuya compra no esté confirmada.

**Certificado**

- **FR-012**: El sistema DEBE enviar al comprador un único correo con su certificado, en el idioma de la orden.
- **FR-013**: Un fallo del correo NO DEBE anular ni repetir la compra ni el cobro.
- **FR-014**: El sistema DEBE neutralizar cualquier código o etiqueta en los datos del comprador antes de usarlos en el correo.

**Fallos**

- **FR-015**: El sistema DEBE reintentar los fallos temporales hasta 5 intentos en total por paso, con esperas crecientes y variables entre ellos.
- **FR-016**: El sistema DEBE enviar a contingencia las órdenes que agoten sus intentos o reciban un rechazo definitivo, con comercio, orden, datos originales, causa y número de intentos.
- **FR-017**: El sistema DEBE permitir reprocesar una orden en contingencia desde el paso que falló.
- **FR-018**: El fallo de una orden NO DEBE detener el procesamiento de las demás.

**Entorno y seguridad**

- **FR-019**: En esta fase el sistema DEBE operar solo en preproducción y negarse a arrancar si detecta datos de conexión de producción o una mezcla de ambos entornos.
- **FR-020**: En preproducción, todos los correos DEBEN entregarse en un buzón de pruebas de STA y nunca al correo del comprador.
- **FR-021**: Los cobros de preproducción DEBEN quedar separados de las cuentas de producción, porque los movimientos anotados no se pueden borrar.
- **FR-022**: Las claves de acceso y los datos personales de los compradores NO DEBEN aparecer en los registros de actividad.
- **FR-023**: Las pruebas automatizadas DEBEN usar simuladores de ClimateTrade y Brevo, nunca los servicios reales.

### Key Entities

- **Orden de compensación**: lo que pagó el comprador. Tiene comercio, cantidad de bonos, valor a cobrar, datos del comprador, idioma, estado de la compra y estado del correo.
- **Proyecto**: origen del bono en ClimateTrade, con su año, precio por tonelada y compra mínima.
- **Movimiento de cuenta**: cobro o pago de un comercio. Es permanente; el saldo sale de la suma de los movimientos.
- **Evento de contingencia**: orden que no se pudo procesar, con su causa, intentos y estado de resolución.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Con los servicios externos disponibles, el 95 % de las órdenes reales queda comprada, cobrada y con el certificado enviado en menos de 5 minutos.
- **SC-002**: Cero compras, cobros o correos duplicados al enviar 100 órdenes, cada una repetida 3 veces y en paralelo.
- **SC-003**: El 100 % de las órdenes recibidas termina completada o visible en contingencia; ninguna permanece sin resolver más de 24 horas.
- **SC-004**: Tras cada ronda de pruebas, el saldo de cada comercio coincide exactamente con la suma de sus movimientos (diferencia de 0 COP).
- **SC-005**: Ante una caída de ClimateTrade o Brevo más corta que el periodo de reintentos, el 100 % de las órdenes afectadas se completa sin intervención humana.
- **SC-006**: Un operador puede identificar la causa de cualquier orden en contingencia en menos de 2 minutos, solo con la información registrada.
- **SC-007**: Durante toda la fase hay cero compras en producción y cero correos a compradores reales.

---

## Assumptions

- **Parámetros confirmados por ClimateTrade**: proyecto 774 (REDD+ JIGRANTU), con el mismo identificador en ambos entornos; años admitidos de 2019 a 2022; 4,40 USD por tonelada para 2019, sin la comisión de plataforma; integración `prueba` en preproducción.
- **Año 2019**: elegido por el usuario el 2026-12-23.
- **10 kg de CO₂ por bono**: cantidad fija elegida por el usuario el 2026-12-30.
- **Correo del certificado**: lo envía solo Treetokens, porque ClimateTrade tiene desactivado su envío automático en ambas integraciones.
- **Órdenes de prueba y preproducción son cosas distintas**: `sta_test_` es una simulación que usa el comercio y no llega a ClimateTrade; preproducción es el entorno donde STA prueba el ciclo completo, incluida la compra de ensayo.
- **Tasa de cambio**: se toma la TRM oficial del día. Se guarda para conciliar costos: ni los kg compensados ni el cobro al comercio dependen de ella.
- **Disponibilidad y compra mínima**: ClimateTrade informa 414.081 toneladas disponibles del año 2019 y un mínimo de 1.000 kg por compra. Falta confirmar si ese mínimo aplica a las compras con saldo prepago. Mientras tanto, el worker no bloquea órdenes por toneladas disponibles.
- **Reglas del proyecto**: aplica la Constitución v1.1.0 (`.specify/CONSTITUTION.md`), con pago a mes vencido y sin bloqueo automático por saldo del comercio.

### Dependencies

- Saldo de prueba en la integración `prueba` de ClimateTrade.
- Comprobar que la consulta de compras de ClimateTrade permite identificar cada orden. Si no, toda compra sin respuesta requiere revisión humana.
- Decisión de STA sobre la cuenta de Brevo: compartir la existente o crear una propia.
- Buzón de pruebas de STA y texto del correo en español e inglés.

### Out of Scope

- Salida a producción y compras reales.
- Botones del panel administrativo para ver y reprocesar la contingencia. Esta fase solo deja lista la capacidad de reproceso.
- Avisos automáticos a los sistemas del comercio cuando una orden se completa.
- Facturación mensual y registro de pagos.
- Devoluciones o anulación de compras.
