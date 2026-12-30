# Feature Specification: Panel de Administración con datos reales

**Feature Branch**: `003-async-worker` (se trabaja en la rama actual)

**Created**: 2026-12-30

**Status**: Draft

**Input**: User description: "Panel de administración de STA (apps/admin-dashboard) conectado a los datos reales de la base de datos en lugar de los datos inventados: comercios, compensaciones, facturación, contingencia (dlq_events) y configuración, con inicio de sesión. Entorno de preproducción."

---

## Resumen

El panel ya tiene sus siete pantallas, pero todo lo que muestra es inventado: no guarda nada y cualquiera puede entrar sin contraseña. Esta funcionalidad lo convierte en una herramienta de trabajo. Quien opera en Saving The Amazon (STA) entra con su cuenta, ve lo que de verdad pasa con cada orden y cada comercio, y lo que hace en el panel queda guardado.

**Esta fase opera únicamente en preproducción.** La salida a producción se aprueba aparte.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Entrar con una cuenta propia (Priority: P1) 🎯 MVP

Como persona del equipo de STA, necesito entrar al panel con mi propia cuenta para que nadie sin permiso vea los datos ni mueva dinero.

**Why this priority**: El panel mostrará datos personales de compradores y saldos de comercios. Sin control de acceso no se puede conectar a datos reales.

**Independent Test**: Intentar abrir cualquier pantalla sin sesión, con una cuenta inactiva y con una cuenta válida, y comprobar que solo la última entra.

**Acceptance Scenarios**:

1. **Given** una persona sin sesión, **When** abre la dirección de cualquier pantalla, **Then** llega al inicio de sesión y no ve ningún dato.
2. **Given** una cuenta activa, **When** escribe su correo y contraseña correctos, **Then** entra y ve su correo y su rol en el panel.
3. **Given** una contraseña equivocada o un correo que no existe, **When** intenta entrar, **Then** recibe el mismo mensaje en ambos casos, sin revelar cuál dato falló.
4. **Given** una cuenta de comercio con su contraseña correcta, **When** intenta entrar, **Then** el panel la rechaza y no muestra ningún dato.
5. **Given** una cuenta que se desactiva con la sesión abierta, **When** intenta ver otra pantalla o hacer un cambio, **Then** el panel la saca y no guarda el cambio.

---

### User Story 2 - Ver qué pasa con cada orden (Priority: P1) 🎯 MVP

Como operador de STA, necesito ver las órdenes reales y su estado para responder a un comercio o a un comprador sin pedir ayuda técnica.

**Why this priority**: Es la consulta más frecuente y no cambia ningún dato: da valor desde el primer día con el menor riesgo.

**Independent Test**: Registrar órdenes en preproducción, dejar que el worker las procese y comprobar que el panel muestra los mismos datos que la base de datos.

**Acceptance Scenarios**:

1. **Given** una orden completada, **When** el operador la busca por número de orden, correo del comprador o referencia de compra, **Then** ve comercio, bonos, kg de CO₂, valor cobrado, costo real, estado del correo y enlace al certificado.
2. **Given** una orden recién recibida, **When** el worker la completa, **Then** el panel muestra el nuevo estado en menos de 1 minuto.
3. **Given** órdenes reales y órdenes de prueba de los comercios (`sta_test_`), **When** el operador mira el resumen, **Then** ve solo las reales, y puede cambiar a las de prueba sin que se mezclen.
4. **Given** un mes elegido, **When** el operador mira el resumen, **Then** los totales de bonos, kg y valor cobrado corresponden a ese mes.

---

### User Story 3 - Resolver órdenes con error (Priority: P1)

Como operador de STA, necesito ver las órdenes que fallaron, entender la causa y devolverlas al proceso, para que ningún comprador que pagó se quede sin su certificado.

**Why this priority**: Hoy el reproceso existe, pero solo lo puede usar un técnico desde una consola.

**Independent Test**: Provocar un fallo en preproducción, reprocesar la orden desde el panel y comprobar que se completa con una sola compra y un solo cobro.

**Acceptance Scenarios**:

1. **Given** una orden en contingencia, **When** el operador la abre, **Then** ve comercio, comprador, paso que falló, causa en lenguaje claro, número de intentos y datos originales.
2. **Given** un fallo cuya causa ya se corrigió, **When** el operador pulsa Reintentar, **Then** la orden vuelve al worker, continúa desde el paso que falló y el evento queda resuelto a su nombre.
3. **Given** una orden de la que no se sabe si la compra se hizo, **When** el operador pulsa Reintentar, **Then** el panel le pide revisarla en ClimateTrade y decir si se compró o no; sin esa respuesta no la reprocesa.
4. **Given** dos operadores que reintentan la misma orden a la vez, **When** ambos confirman, **Then** solo uno la reprocesa y el otro recibe el aviso.
5. **Given** un evento que no se va a reprocesar, **When** el operador lo cierra, **Then** debe escribir el motivo, y quedan guardados motivo, persona y fecha.

---

### User Story 4 - Cobrar a los comercios (Priority: P2)

Como operador de STA, necesito ver cuánto debe cada comercio y registrar sus pagos para cerrar el mes sin hojas de cálculo aparte.

**Why this priority**: Los cobros ya se anotan solos. Falta verlos y registrar los pagos, algo que ocurre una vez al mes.

**Independent Test**: Tomar un comercio con cobros, registrar un pago y comprobar que el saldo baja exactamente ese valor y que el movimiento queda en su cuenta.

**Acceptance Scenarios**:

1. **Given** un comercio con cobros en el mes, **When** el operador abre Facturación, **Then** ve saldo anterior, cobros, pagos y ajustes del mes, y saldo final.
2. **Given** un comercio que debe 100.000 COP, **When** el operador registra un pago de 60.000 COP con su referencia bancaria, **Then** el saldo queda en 40.000 COP y el movimiento muestra quién lo registró.
3. **Given** un pago ya registrado, **When** alguien registra otro con la misma referencia para el mismo comercio, **Then** el panel lo rechaza y muestra el pago existente.
4. **Given** un pago registrado por error, **When** un administrador lo corrige, **Then** crea un ajuste con su motivo; el pago original sigue visible y no se borra.
5. **Given** un mes y un comercio elegidos, **When** el operador exporta los movimientos, **Then** descarga un archivo que abre en una hoja de cálculo y suma lo mismo que la pantalla.

---

### User Story 5 - Administrar comercios y sus llaves (Priority: P2)

Como administrador de STA, necesito crear comercios, fijar su tarifa, suspenderlos y renovar sus llaves para no depender de un técnico en cada alta.

**Why this priority**: Permite sumar comercios nuevos. Va después de la operación diaria porque las altas son poco frecuentes.

**Independent Test**: Crear un comercio en el panel, enviar una orden con su llave nueva y comprobar que se acepta; suspenderlo y comprobar que la siguiente se rechaza.

**Acceptance Scenarios**:

1. **Given** un administrador, **When** crea un comercio, **Then** recibe una llave real y una de prueba con sus secretos, que se muestran una sola vez, y el comercio puede enviar órdenes de inmediato.
2. **Given** un comercio activo, **When** el operador lo suspende, **Then** sus órdenes nuevas se rechazan desde ese momento y las ya recibidas se terminan de procesar.
3. **Given** una llave en uso, **When** el administrador la renueva, **Then** la anterior sigue sirviendo 24 horas para que la tienda no deje de vender; si la llave se filtró, puede anularla al instante.
4. **Given** un comercio con tarifa de 500 COP, **When** el administrador la cambia a 600 COP, **Then** solo cambian las órdenes nuevas; las anteriores conservan su valor.

---

### User Story 6 - Administrar usuarios y proyecto (Priority: P3)

Como administrador de STA, necesito dar y quitar accesos al panel y elegir qué año del proyecto se compra.

**Why this priority**: Son cambios esporádicos. Mientras tanto se resuelven con la cuenta de administrador inicial.

**Independent Test**: Crear una cuenta de operador, comprobar que entra y que no puede hacer tareas de administrador, y desactivarla.

**Acceptance Scenarios**:

1. **Given** un administrador, **When** crea una cuenta con un correo y un rol, **Then** esa persona puede fijar su propia contraseña y entrar, y nadie más la conoce.
2. **Given** un operador, **When** intenta crear cuentas, cambiar tarifas o elegir el proyecto, **Then** el panel no se lo permite, aunque use la dirección directa.
3. **Given** el proyecto 774 con año 2019 en uso, **When** el administrador elige otro año, **Then** las órdenes nuevas usan ese año y las anteriores no cambian.
4. **Given** el último administrador activo, **When** alguien intenta desactivarlo o bajarle el rol, **Then** el panel lo impide.

---

### Edge Cases

- **La base de datos no responde**: el panel avisa que no pudo cargar los datos y ofrece reintentar; nunca muestra ceros ni datos inventados en su lugar.
- **Doble clic o recarga al registrar un pago**: se registra un solo pago.
- **El saldo de un comercio no coincide con la suma de sus movimientos**: el panel muestra una alerta con la diferencia.
- **Pago mayor que la deuda**: se acepta tras una confirmación, y el comercio queda con saldo a favor.
- **Reintentar todas las órdenes con error**: se devuelven las que se pueden; las de compra incierta quedan pendientes y el panel dice cuántas son.
- **Evento de contingencia sin orden asociada**: se puede ver y cerrar con motivo, pero no reintentar.
- **Certificado aún no disponible**: el panel lo dice y no muestra un enlace roto ni un certificado de ejemplo.
- **Mes sin movimientos o comercio nuevo**: se muestran en cero con un texto que lo explica.
- **Dos personas editan el mismo comercio**: la segunda recibe un aviso de que los datos cambiaron, en lugar de sobrescribirlos.
- **Nombre de comercio o comprador con código o etiquetas**: aparece como texto y no se ejecuta, tampoco al abrir el archivo exportado.

---

## Requirements *(mandatory)*

### Functional Requirements

**Acceso**

- **FR-001**: El sistema DEBE exigir una sesión iniciada para ver cualquier pantalla o hacer cualquier cambio, salvo el inicio de sesión y la creación de contraseña.
- **FR-002**: El sistema DEBE permitir el ingreso con correo y contraseña a las cuentas activas.
- **FR-003**: En esta fase solo el equipo de STA DEBE poder entrar (roles `SUPERADMIN` y `STA_OPERATOR`). El sistema DEBE rechazar las cuentas de comercios (`MERCHANT_ADMIN` y `MERCHANT_VIEWER`) y no permitir crearlas desde el panel.
- **FR-004**: El sistema DEBE bloquear durante 15 minutos los intentos de una cuenta tras 5 contraseñas equivocadas seguidas.
- **FR-005**: La sesión DEBE cerrarse tras 30 minutos sin uso, y como máximo a las 8 horas. La actualización automática de una pantalla no cuenta como uso.
- **FR-006**: El sistema DEBE comprobar los permisos en cada consulta y cada cambio, no solo ocultar botones.
- **FR-007**: Los permisos DEBEN ser estos:

| Acción | Administrador (`SUPERADMIN`) | Operador (`STA_OPERATOR`) |
|--------|------------------------------|---------------------------|
| Ver órdenes, comercios, facturación y contingencia | Sí | Sí |
| Reintentar o cerrar órdenes con error | Sí | Sí |
| Registrar pagos y exportar movimientos | Sí | Sí |
| Suspender y reactivar comercios | Sí | Sí |
| Crear comercios, cambiar tarifas y renovar llaves | Sí | No |
| Registrar ajustes de cuenta | Sí | No |
| Administrar usuarios y elegir el proyecto | Sí | No |

**Datos reales**

- **FR-008**: Todas las cifras y listas del panel DEBEN salir de los datos guardados del sistema. No DEBE quedar ningún dato inventado, tampoco como relleno.
- **FR-009**: El panel NO DEBE mostrar indicadores que el sistema no mide, como el tiempo de respuesta de la API o el estado de conexión de ClimateTrade que hoy aparecen fijos.
- **FR-010**: El sistema DEBE separar siempre las órdenes reales de las de prueba (`sta_test_`), y solo las reales cuentan en saldos y totales.
- **FR-011**: Los meses y las fechas DEBEN corresponder a la hora de Colombia.
- **FR-012**: Las listas DEBEN poder filtrarse y recorrerse por páginas, sin límite en la cantidad de registros consultables.

**Órdenes y contingencia**

- **FR-013**: El operador DEBE poder buscar una orden por número, correo del comprador o referencia de compra, y filtrar por comercio, estado y mes.
- **FR-014**: El sistema DEBE mostrar la causa de cada fallo en lenguaje claro, junto al código técnico.
- **FR-015**: Al reintentar, la orden DEBE continuar desde el paso que falló, sin repetir compras, cobros ni correos ya hechos.
- **FR-016**: Si no se sabe si la compra se hizo, el sistema DEBE exigir que el operador lo confirme antes de reprocesar. Si la compra existe, DEBE pedir su referencia y su costo.
- **FR-017**: Cerrar un evento sin reprocesarlo DEBE exigir un motivo.

**Cobros**

- **FR-018**: El sistema DEBE mostrar por comercio y mes el saldo anterior, los cobros, los pagos, los ajustes y el saldo final.
- **FR-019**: Los pagos y ajustes DEBEN ser movimientos permanentes, en pesos enteros y mayores que cero. Nada en el panel DEBE poder editarlos ni borrarlos.
- **FR-020**: El sistema DEBE rechazar un pago cuya referencia ya exista para ese comercio, incluso si se envían dos a la vez.
- **FR-021**: El sistema DEBE pedir confirmación con comercio, valor y saldo resultante antes de registrar un pago o ajuste. Todo ajuste DEBE llevar motivo.
- **FR-022**: El sistema DEBE permitir exportar los movimientos filtrados, sin datos personales de compradores.

**Comercios y configuración**

- **FR-023**: El administrador DEBE poder crear comercios con código, nombre, correo de contacto y tarifa por bono.
- **FR-024**: El secreto de una llave DEBE mostrarse una sola vez, al crearla. El sistema NO DEBE poder mostrarlo después ni guardarlo en forma legible.
- **FR-025**: Al renovar una llave, la anterior DEBE vencer a las 24 horas, o de inmediato si el administrador lo elige.
- **FR-026**: El bloqueo de un comercio DEBE ser siempre una decisión manual; el sistema NO DEBE suspender por saldo.
- **FR-027**: Siempre DEBE haber exactamente un proyecto y año en uso para las órdenes nuevas.
- **FR-028**: Las cuentas nuevas DEBEN recibir un enlace de un solo uso, válido 24 horas, para fijar su contraseña. El mismo mecanismo DEBE servir para recuperarla.

**Privacidad, registro y entorno**

- **FR-029**: El sistema DEBE guardar quién hizo cada cambio, qué cambió y cuándo, sin que nadie pueda alterarlo desde el panel.
- **FR-030**: Las listas DEBEN mostrar el correo del comprador parcialmente oculto; el dato completo solo aparece al abrir la orden.
- **FR-031**: Las contraseñas, los secretos y los datos personales de los compradores NO DEBEN aparecer en los registros de actividad ni en las direcciones de las páginas.
- **FR-032**: En esta fase el panel DEBE operar solo con datos de preproducción, negarse a arrancar con datos de producción y mostrar siempre en qué entorno está.
- **FR-033**: El panel NO DEBE comprar bonos ni escribir a compradores por su cuenta: esas tareas son solo del worker.

### Key Entities

- **Cuenta de usuario**: persona que entra al panel. Tiene correo, rol y estado.
- **Comercio**: tienda aliada. Tiene código, nombre, contacto, tarifa por bono, saldo y estado (activo, inactivo o suspendido).
- **Llave de comercio**: credencial con la que la tienda envía órdenes; es real o de prueba, y puede vencer.
- **Orden de compensación**: lo que pagó el comprador, con el resultado de la compra, el cobro y el correo.
- **Movimiento de cuenta**: cobro, pago o ajuste de un comercio. Es permanente; el saldo es la suma de los movimientos.
- **Evento de contingencia**: orden que no se pudo procesar, con causa, intentos y resolución.
- **Proyecto**: origen y año del bono, con su precio por tonelada.
- **Registro de cambios**: quién hizo qué y cuándo en el panel. Es nuevo.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: El 100 % de las cifras del panel coincide con los datos guardados al comparar al menos 20 órdenes, 5 comercios y 2 meses.
- **SC-002**: Un operador encuentra una orden y explica su estado en menos de 30 segundos.
- **SC-003**: Un operador devuelve al proceso una orden con error en menos de 2 minutos, sin ayuda técnica.
- **SC-004**: Un administrador crea un comercio y entrega sus llaves en menos de 5 minutos.
- **SC-005**: Las pantallas muestran sus datos en menos de 2 segundos con 100.000 órdenes guardadas.
- **SC-006**: Cero pagos duplicados y cero compras o cobros duplicados al repetir 50 veces, en paralelo, el mismo pago y el mismo reintento.
- **SC-007**: El 100 % de los intentos de entrar sin sesión, o de hacer algo fuera del propio rol, es rechazado.
- **SC-008**: Después de cada ronda de pruebas, el saldo de cada comercio coincide con la suma de sus movimientos (diferencia de 0 COP).

---

## Assumptions

- **Solo STA**: decisión del usuario del 2026-12-30. El acceso de los comercios se deja para una fase posterior.
- **Pantallas actuales**: se conserva el diseño del prototipo; solo cambia lo necesario para mostrar datos reales.
- **Ingreso con correo y contraseña**: las cuentas ya existen así en el sistema. El botón de Google y el aviso de "MFA protegido" se retiran, porque hoy no hacen nada.
- **Nombre de las personas**: las cuentas solo guardan el correo, así que el panel identifica a cada persona por su correo.
- **Primer administrador**: se usa la cuenta inicial del sistema, cuya contraseña de ejemplo se debe cambiar antes de abrir el panel a otras personas.
- **Precio y disponibilidad del proyecto**: los define ClimateTrade, así que el panel los muestra y no los edita.
- **Correos del panel**: solo se envían a cuentas del panel (crear o recuperar contraseña), con la misma cuenta de Brevo del certificado.
- **Volumen**: hasta 20 personas a la vez.
- **Reglas del proyecto**: aplica la Constitución v1.1.0, con pago a mes vencido, movimientos permanentes y suspensión manual.

### Dependencies

- El worker (Spec 003) en funcionamiento, para que haya órdenes procesadas y se atiendan los reintentos.
- Una base de datos de preproducción con la última versión del esquema.
- Hasta que ClimateTrade corrija el error de compras en preproducción, el panel se prueba con órdenes procesadas por simuladores.

### Out of Scope

- Salida a producción.
- Acceso de los comercios al panel.
- Ingreso con Google y doble verificación.
- Factura electrónica (DIAN) y cobro automático a los comercios.
- Avisos automáticos a los sistemas del comercio (*webhooks*). El campo se retira de la pantalla, porque nada los envía todavía.
- Versión para celular.
