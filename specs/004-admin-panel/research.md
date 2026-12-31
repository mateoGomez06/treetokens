# Research: Panel de Administración con datos reales

**Feature**: `004-admin-panel` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

---

## 1. Dónde vive la lógica del panel

**Decision**: En la misma aplicación Next.js. Las pantallas leen desde el servidor y los cambios se envían con *Server Actions*. El código de servidor va en `src/server/`, con la misma arquitectura hexagonal de los servicios, y consulta PostgreSQL con `pg`.

**Rationale**: El panel es el único cliente de estos datos y lo usan hasta 20 personas. Una API aparte sería otro servicio que desplegar, autenticar y probar, sin beneficio hoy.

**Alternatives considered**:

- *API propia con Fastify*: duplica permisos y contratos. Tendría sentido si otra aplicación necesitara los mismos datos.
- *Ampliar la API de Ingesta*: es pública y tiene un límite de 250 ms (Ley III). Mezclarla con tareas administrativas aumenta el riesgo en el checkout.

---

## 2. Versión de Next.js

**Decision**: Actualizar de 15.5.29 a la última 16.x antes de conectar datos reales.

**Rationale**: Next.js 15 recibe arreglos de seguridad [solo hasta el 31 de enero de 2027](https://nextjs.org/support-policy). Además, la versión instalada no incluye los de la [entrega de seguridad de diciembre de 2026](https://nextjs.org/blog/december-2026-security-release). Migrar ahora cuesta poco, porque el panel aún no tiene lógica de servidor.

Se usa Zod 4 y no 3, como los servicios: Zod 3 tiene una [vulnerabilidad](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) que solo está corregida desde la 4.6.6. `npm audit` queda en cero.

---

## 3. Sesiones

**Decision**: Sesión guardada en la base de datos (`user_sessions`). La cookie lleva un identificador aleatorio de 32 bytes y la base de datos solo guarda su huella SHA-256. La cookie es `HttpOnly`, `Secure` y `SameSite=Lax`. Vence tras 30 minutos sin uso y a las 8 horas en cualquier caso.

**Rationale**:

- Desactivar una cuenta debe sacarla en ese momento (US1, escenario 5). Un token firmado (JWT) seguiría sirviendo hasta vencer.
- Quien lea la base de datos no puede usar las sesiones, porque no contiene el identificador.
- Los tiempos siguen la [guía de sesiones de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html): de 15 a 30 minutos sin uso y de 4 a 8 horas como máximo para un panel de oficina.

**Alternatives considered**: *Auth.js u otra librería*. Aporta sobre todo el ingreso con Google y similares, que está fuera de alcance.

---

## 4. Contraseñas y bloqueo

**Decision**: `bcryptjs` con costo 12. Es compatible con las contraseñas que ya crea `database/seed.sql` (bcrypt). Tras 5 fallos seguidos, la cuenta se bloquea 15 minutos. El mensaje es siempre el mismo y, si el correo no existe, se compara contra una huella falsa para que la respuesta tarde lo mismo.

Recuperar la contraseña funciona aunque la cuenta esté bloqueada, como recomienda [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html). Así, nadie puede dejar fuera a otra persona escribiendo mal su contraseña.

**Límite**: bcrypt solo usa los primeros 72 bytes. Se exige un mínimo de 12 caracteres y un máximo de 72 bytes.

**Alternatives considered**: *Comparar en la base de datos con `pgcrypto`*. Evita la librería, pero envía la contraseña en claro a PostgreSQL, donde podría quedar en sus registros.

---

## 5. Dónde se comprueban los permisos

**Decision**: En cada consulta y cada cambio, dentro del servidor, con una única tabla de permisos. No se usa `proxy.ts` (antes *middleware*) para autorizar.

**Rationale**: Next.js advierte que el *proxy* [no es una barrera de autorización](https://nextjs.org/blog/december-2026-security-release) y que cada *Server Action* [se debe tratar como una ruta pública](https://nextjs.org/docs/app/guides/data-security): alguien puede llamarla sin pasar por la pantalla.

---

## 6. Reintentar órdenes con error

**Decision**: El panel no toca la orden. Llama al worker en una ruta nueva, `POST /admin/dlq-events/{id}/reprocess`, que ejecuta el caso de uso que ya existe y está probado (`ReprocessDlqEventUseCase`).

**Rationale**: Esa lógica decide si se vuelve a comprar un bono y anota cobros. Copiarla en el panel crearía dos versiones de la regla que evita compras dobles (Ley II).

**Seguridad**: el worker es privado. En la nube, el panel se identifica con un [token de identidad de Cloud Run](https://docs.cloud.google.com/run/docs/authenticating/service-to-service) y el permiso `run.invoker`; en local se llama directamente. El worker comprueba otra vez que el operador esté activo y tenga un rol de STA.

**Cambio en el worker**: `ReprocessRejectedError` incluirá un código. Hoy solo trae un texto pensado para la consola (`--outcome`), que no sirve en una pantalla.

---

## 7. Pagos y ajustes sin duplicados

**Decision**: Un índice único por comercio, tipo de movimiento y referencia, sin distinguir mayúsculas ni espacios. Aplica a pagos y ajustes. La referencia de un ajuste la genera el formulario al abrirse, así que un doble clic envía la misma.

**Rationale**: Comprobar antes de insertar no basta: dos envíos simultáneos pasarían ambos la comprobación. Como los movimientos no se pueden borrar, el duplicado lo debe impedir la base de datos.

**Cómo se registra**: el panel bloquea la fila del comercio, busca la referencia, comprueba el saldo e inserta, todo en una transacción. No se usa `ON CONFLICT DO NOTHING`: el disparador que calcula el saldo corre antes de detectar el conflicto y lo cambiaría sin dejar movimiento.

---

## 8. Cálculo del estado de cuenta mensual

**Decision**: Sumar los movimientos con su signo, usando el mes en hora de Colombia. No se usa `resulting_balance_cop` del último movimiento del mes.

**Rationale**: La fecha de un movimiento se asigna antes de esperar el turno para actualizar el saldo. Con dos movimientos casi simultáneos, el de fecha posterior puede no tener el último saldo. La suma siempre es exacta.

El mes se convierte a un rango UTC (Colombia es UTC−5 todo el año), para que la consulta use los índices.

---

## 9. Dos personas editan lo mismo

**Decision**: Cada cambio envía el valor que la persona vio (por ejemplo, la tarifa anterior) y solo se guarda si sigue igual.

**Rationale**: Comparar `merchants.updated_at` daría avisos falsos, porque esa fecha cambia con cada cobro del worker.

---

## 10. Secretos de los comercios

**Decision**: Las llaves se generan en el servidor con `crypto.randomBytes`; el prototipo usa `Math.random`, que es predecible. El secreto se cifra con uno de dos adaptadores, en los formatos que la API de Ingesta ya entiende:

| Adaptador | Formato | Uso |
|---|---|---|
| Local | `local:v1:aes256gcm:…` | En el equipo, con la misma `LOCAL_ENCRYPTION_KEY` de la API |
| KMS | `kms:v1:…` | En la nube |

El adaptador local se niega a funcionar dentro de Cloud Run. No se decide con `NODE_ENV`, porque `next start` siempre lo pone en `production`.

**Pendiente fuera de esta spec**: la API de Ingesta aún no crea su cliente de KMS al arrancar. Hasta resolverlo, las llaves creadas en la nube no servirían para enviar órdenes. En local sí funcionan.

---

## 11. Datos al día sin mantener viva la sesión

**Decision**: Las pantallas de órdenes y contingencia se actualizan solas cada 30 segundos mientras la pestaña está visible, y dejan de hacerlo tras 10 minutos sin actividad de la persona. Esas actualizaciones no renuevan la sesión.

**Rationale**: Cumple el minuto de US2 sin infraestructura adicional. Si cada actualización contara como uso, una pestaña olvidada nunca cerraría la sesión.

---

## 12. Búsqueda y privacidad

**Decision**: Los filtros de mes, estado y comercio van en la dirección de la página. El texto buscado no: se envía en el cuerpo de la petición, porque puede ser el correo de un comprador (FR-031). Se busca el correo exacto y el comienzo del número de orden o de la referencia de compra.

**Rationale**: Esas tres búsquedas usan índices y siguen siendo rápidas con 100.000 órdenes. Las listas avanzan desde el último registro visto y no por número de página, para no perder velocidad en las páginas lejanas.

---

## 13. Exportación

**Decision**: Archivo CSV separado por punto y coma y con marca UTF-8, para que Excel en español lo abra bien. Cobros y pagos van en columnas separadas, sin signos. A los textos que empiezan por `=`, `+`, `-`, `@`, tabulación o salto de línea se les antepone un apóstrofo, para que la hoja de cálculo no los ejecute.

---

## 14. Registro de cambios

**Decision**: Tabla `admin_audit_log`, de solo inserción y protegida con un disparador, igual que el libro mayor. Cada registro se guarda en la misma transacción que el cambio. No contiene secretos, contraseñas ni datos de compradores.

El reproceso lo registra el worker en su propia transacción, así que también quedan registrados los que se hagan por consola.

---

## 15. Pruebas

**Decision**: Jest para reglas, casos de uso y repositorios contra PostgreSQL 18 real, con 85 % de cobertura mínima en `src/server/`. Playwright para los cinco recorridos que exige la Constitución (sección 4.3). Brevo, KMS y el worker se simulan.
