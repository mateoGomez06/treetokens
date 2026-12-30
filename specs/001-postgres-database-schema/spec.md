# Feature Specification: PostgreSQL Database Schema & Persistence Layer

**Feature Branch**: `001-postgres-database-schema`

**Created**: 2026-09-23

**Status**: Ready for Planning

**Input**: User description: "Actúa como Administrador de Base de Datos PostgreSQL Senior y Arquitecto Backend en Treetokens. Habiendo ratificado la Constitución v1.0.0 en .specify/CONSTITUTION.md, tu objetivo en este paso es crear el esquema DDL formal, el script de datos semilla y la guía de despliegue para PostgreSQL 18 y pgAdmin 4."

---

## Clarifications

### Session 2026-09-24

- Q: ¿Cómo debe calcularse y persistirse el saldo de los comercios para conciliar el requisito de rendimiento en checkout con la regla de libro mayor inmutable? (FR-003) → A: Almacenar `current_balance_cop` en `merchants`, actualizado de forma estricta y automática por un disparador de base de datos tras cada inserción en `merchant_ledger` (bloqueando modificaciones manuales directas).
- Q: ¿Debe la tabla de compensaciones persistir el hash SHA-256 del payload y el cuerpo original para validar la idempotencia estricta de la API? (FR-006) → A: Almacenar `payload_hash VARCHAR(64)` y `request_payload JSONB` en `compensations` para garantizar verificación rápida de idempotencia y auditoría forense completa.
- Q: ¿Cuáles deben ser los valores canónicos exactos para los tipos enumerados de ciclo de vida `compensation_status`, `email_status` y `ledger_entry_type`? (FR-002) → A: `compensation_status` (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), `email_status` (`PENDING`, `SENT`, `FAILED`), `ledger_entry_type` (`DEBIT_OFFSET`, `CREDIT_PAYMENT`, `ADJUSTMENT`).
- Q: ¿Qué estándar de clave primaria debe adoptarse en las tablas del esquema considerando el soporte nativo de PostgreSQL 18 y el mandato constitucional de UUIDv7? (FR-001) → A: Usar `uuidv7()` nativo de PostgreSQL 18 (`DEFAULT uuidv7()`) como estándar homogéneo de clave primaria en todas las tablas del esquema, prescindiendo de la extensión `uuid-ossp` (manteniendo `pgcrypto` para funciones criptográficas).
- Q: ¿Cuál debe ser la política de integridad referencial ante intentos de borrado físico de entidades maestras (`merchants`, `projects`, `users`) que ya cuentan con compensaciones o asientos contables? (FR-008) → A: Aplicar `ON DELETE RESTRICT` en todas las relaciones transaccionales y de auditoría, prohibiendo el borrado físico y administrando el retiro exclusivamente mediante estados lógicos (`status` / `is_active`).
- Q: ¿Cómo opera la facturación mensual y el saldo rodante en el libro mayor? (FR-008) → A: Al corte mensual se factura la deuda acumulada; los abonos (`CREDIT_PAYMENT`) reducen el saldo deudor según el valor pagado con `reference_id` de la factura, manteniendo como saldo pendiente rodante las compensaciones emitidas con posterioridad al corte (el saldo no se resetea arbitrariamente a 0).
- Q: ¿Debe persistirse el desglose de productos del carrito de compras en compensaciones? (FR-007) → A: NO. Se elimina la tabla `compensation_items` por principio de minimización de datos, privacidad (Habeas Data) y optimización de latencia en checkout.

---

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Aprovisionamiento Confiable del Almacén Transaccional (Priority: P1)

Como Administrador de Base de Datos o Ingeniero DevOps, necesito desplegar el esquema relacional completo, sus extensiones criptográficas y las restricciones de integridad sobre PostgreSQL 18 para habilitar el backend transaccional de Treetokens sin inconsistencias estructurales.

**Why this priority**: Es la base fundacional de todo el sistema. Ningún servicio (API de Ingesta, Worker asíncrono, Dashboard) puede persistir ni consultar información sin este modelo.

**Independent Test**: Puede validarse de forma autónoma ejecutando el script DDL sobre una instancia limpia de PostgreSQL 18, verificando que todas las tablas, tipos enumerados, índices y disparadores se compilen sin errores.

**Acceptance Scenarios**:
1. **Given** un motor PostgreSQL 18 en ejecución con base de datos limpia `treetokens_db`, **When** se ejecuta el script DDL, **Then** la extensión `pgcrypto` queda aprovisionada, todas las tablas utilizan claves primarias basadas en `uuidv7()` nativo, y se definen los 5 tipos enumerados y las 7 tablas principales con sus restricciones de clave foránea.
2. **Given** el esquema DDL recién ejecutado, **When** se ejecuta el script de datos semilla, **Then** se inserta el merchant de prueba (`tienda-demo`), sus dos API Keys activas (Live `sta_live_` y Sandbox `sta_test_`), el proyecto ClimateTrade `774` (REDD+ JIGRANTU) con una fila por año (2019 a 2022, solo 2019 activo) y el usuario administrador inicial.

---

### User Story 2 - Idempotencia Estricta en Registro de Compensaciones (Priority: P1)

Como Servicio de Ingesta y Procesamiento de Órdenes, necesito garantizar que ninguna orden de compra de un e-commerce se duplique en base de datos ni provoque doble cobro o doble emisión de certificados de carbono en ClimateTrade, aislando además los entornos de Sandbox y Producción.

**Why this priority**: Cumple la Ley II y la Ley III de la Constitución. La duplicación accidental de órdenes generaría pérdidas monetarias reales e inconsistencias con los clientes y proveedores ambientales, mientras que el desacoplamiento de ingesta protege el SLA de checkout (`p99 <= 250ms`).

**Independent Test**: Intentar insertar dos registros con la misma tupla `(merchant_id, is_test, external_order_id)`, comprobando que el motor de base de datos permita coexistencia entre Sandbox (`is_test = true`) y Producción (`is_test = false`) pero rechace toda colisión dentro del mismo entorno mediante restricción de unicidad, y que acepte órdenes iniciales `PENDING` con `fx_rate = NULL` y `kg_co2_offset = NULL`.

**Acceptance Scenarios**:
1. **Given** una orden ya registrada para un merchant con `external_order_id = 'ORD-12345'` en un entorno (`is_test`), **When** llega una nueva petición con la misma tupla `(merchant_id, is_test, external_order_id)`, **Then** el sistema compara el `payload_hash`: si el hash es idéntico responde `200 OK` con los datos existentes; si el hash difiere, rechaza la solicitud con `409 Conflict` preservando la integridad de la orden original. Si la misma orden llega en el entorno opuesto (`is_test = true` vs `false`), coexiste sin colisión.
2. **Given** una compensación ingresada en estado `PENDING` con `fx_rate = NULL` y `kg_co2_offset = NULL` (Ley III), **When** el worker asíncrono completa el cálculo FX/CO2 y la emisión del certificado oficial en ClimateTrade, **Then** se actualiza el registro con `fx_rate`, `kg_co2_offset`, `climatetrade_tx_id`, `climatetrade_tx_hashes`, `climatetrade_cost_amount`, `climatetrade_cost_currency`, `certificate_url` y el estado transiciona a `COMPLETED`.

---

### User Story 3 - Integridad y Auditoría del Libro Mayor Contable (Priority: P1)

Como Auditor Financiero y Responsable de Conciliación, necesito que todo movimiento monetario (deuda acumulada por emisión de bonos de carbono, pagos de facturas a fin de mes o ajustes) se registre en un libro mayor estrictamente inmutable (*append-only*), de modo que los saldos históricos no puedan ser manipulados ni borrados y se mantenga el esquema de saldo rodante (*rolling debt*).

**Why this priority**: Cumple la Ley I de la Constitución (Cero Pérdida Financiera). Es la garantía contable y legal de los fondos y deudas acumuladas de los comercios aliados.

**Independent Test**: Insertar un asiento en `merchant_ledger` y posteriormente intentar ejecutar una sentencia `UPDATE` o `DELETE` sobre el registro, verificando que un disparador activo aborte la operación con error.

**Acceptance Scenarios**:
1. **Given** un movimiento financiero generado por una compensación de bonos de carbono o pago de liquidación mensual, **When** se registra en `merchant_ledger`, **Then** se guarda como un nuevo registro inmutable con su respectivo tipo de movimiento (`DEBIT_OFFSET` para deuda por bonos emitidos, `CREDIT_PAYMENT` para abono de factura mensual), monto positivo en COP, balance deudor resultante y referencia.
2. **Given** un registro existente en `merchant_ledger`, **When** un usuario o proceso intenta modificar (`UPDATE`) o eliminar (`DELETE`) dicho registro, **Then** el disparador de inmutabilidad genera una excepción abortando la transacción.
3. **Given** una deuda acumulada al corte mensual (ej. $5.000 COP al 30 de septiembre) y nuevas compensaciones emitidas al inicio del siguiente mes (ej. $4.000 COP el 1-2 de octubre, saldo deudor total de $9.000 COP), **When** se registra el pago de la factura de septiembre (`CREDIT_PAYMENT` por $5.000 COP con `reference_id` de factura), **Then** el saldo resultante rodante refleja exactamente los $4.000 COP correspondientes a octubre sin reiniciarse a 0 arbitrariamente.

---

### User Story 4 - Resiliencia Operativa y Trazabilidad de Fallos en DLQ (Priority: P2)

Como Operador de Plataforma en Saving The Amazon, necesito un repositorio centralizado de eventos fallidos (Dead Letter Queue) para inspeccionar errores de comunicación con terceros (ClimateTrade, Brevo) y realizar conciliaciones asistidas.

**Why this priority**: Cumple la Ley IV de la Constitución. Garantiza que ninguna transacción legítima se pierda ante caídas externas prolongadas.

**Independent Test**: Registrar un evento de falla en `dlq_events`, verificar que almacene el payload original, el stack de error y que pueda consultarse rápidamente filtrando por estado de resolución.

**Acceptance Scenarios**:
1. **Given** un mensaje de compensación que falló tras agotar los reintentos automáticos, **When** el sistema lo redirige a contingencia, **Then** se persiste en `dlq_events` con `is_resolved = false`, su código de error y el payload crudo en formato JSONB.
2. **Given** un evento en `dlq_events`, **When** un operador administrativo resuelve manualmente la incidencia, **Then** el registro se actualiza con `is_resolved = true`, marca de tiempo `resolved_at` y el usuario responsable en `resolved_by`.

---

### User Story 5 - Control de Acceso y Gestión de Identidades (Priority: P2)

Como Administrador de la Plataforma, necesito autenticar operadores de Saving The Amazon y administradores de tiendas con roles diferenciados para gobernar el acceso al panel administrativo.

**Why this priority**: Salvaguarda la seguridad y confidencialidad de la información comercial de cada e-commerce y protege las operaciones críticas del sistema.

**Independent Test**: Consultar usuarios y verificar que se almacene el hash seguro de contraseñas y los roles correspondientes del sistema (`SUPERADMIN`, `STA_OPERATOR`, `MERCHANT_ADMIN`, `MERCHANT_VIEWER`).

**Acceptance Scenarios**:
1. **Given** las credenciales del usuario semilla, **When** se verifica contra la base de datos, **Then** el hash de contraseña corresponde a un algoritmo criptográfico robusto (bcrypt vía `pgcrypto`) y su rol asignado es `SUPERADMIN`.

---

### Edge Cases

- **Colisiones de Clave de Idempotencia (Sandbox-Safe)**: Intentos de registrar peticiones concurrentes o reintentadas con la misma clave externa desde el e-commerce son evaluados mediante la tupla `(merchant_id, is_test, external_order_id)` y `payload_hash`: si el hash coincide exactamente con la orden existente dentro del mismo entorno se retorna el estado registrado previamente (HTTP 200 OK); si el hash difiere, se rechaza inmediatamente por colisión/conflicto de datos (HTTP 409 Conflict). Un mismo `external_order_id` sí puede coexistir entre Sandbox (`is_test = true`) y Producción (`is_test = false`).
- **Violación de Inmutabilidad en Ledger**: Comandos manuales `UPDATE` o `DELETE` en la tabla contable son bloqueados por disparadores a nivel de base de datos independientemente de los permisos del usuario de aplicación.
- **Valores Financieros Negativos**: La columna `amount_cop` en `merchant_ledger` cuenta con restricción `CHECK (amount_cop > 0)` para impedir registros contables con montos negativos arbitrarios; la dirección del flujo la determina estrictamente `entry_type`.
- **Pérdida de Conexión o Fallo de Proveedor Externo**: Los estados de orden distinguen claramente entre `PENDING`, `PROCESSING`, `COMPLETED` y `FAILED`, permitiendo desacoplar la orden del estado de notificación por correo (`email_status`).
- **Comercio Suspendido Manualmente**: Si un comercio es suspendido manualmente en el Dashboard por un operador de STA (`status = 'SUSPENDED'`), la API de Ingesta rechaza de inmediato cualquier solicitud entrante con `403 Forbidden` sin generar transacciones ni bonos.
- **Intento de Borrado Físico de Entidades con Historial**: Cualquier intento de ejecutar sentencias `DELETE` sobre registros maestros de `merchants`, `projects` o `users` vinculados a compensaciones o asientos de ledger es bloqueado a nivel de motor mediante restricciones de clave foránea `ON DELETE RESTRICT`; su retiro se gestiona exclusivamente mediante estados lógicos (`merchant_status = 'INACTIVE' | 'SUSPENDED'`, `is_active = false`).
- **Facturación Rodante y Pagos Parciales**: Si un comercio realiza abonos superiores o inferiores al monto facturado, `merchant_ledger` registra el valor exacto del abono como `CREDIT_PAYMENT`, recalculando el `resulting_balance_cop` de forma continua y acumulativa sin alterar el histórico previo.

---

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: El sistema DEBE emplear la función nativa `uuidv7()` de PostgreSQL 18 como estándar de clave primaria (`DEFAULT uuidv7()`) para todas las entidades del dominio, y aprovisionar la extensión `pgcrypto` exclusivamente para operaciones de derivación de claves y hashing criptográfico, prescindiendo de la extensión `uuid-ossp`.
- **FR-002**: El sistema DEBE definir los tipos enumerados de dominio con sus valores canónicos: `merchant_status` (`ACTIVE`, `INACTIVE`, `SUSPENDED`), `compensation_status` (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), `email_status` (`PENDING`, `SENT`, `FAILED`), `ledger_entry_type` (`DEBIT_OFFSET`, `CREDIT_PAYMENT`, `ADJUSTMENT`) y `user_role` (`SUPERADMIN`, `STA_OPERATOR`, `MERCHANT_ADMIN`, `MERCHANT_VIEWER`).
- **FR-003**: La entidad `merchants` DEBE almacenar el perfil del comercio, su código único, divisa de facturación (defecto `COP`), tarifa acordada por bono de carbono en pesos enteros directos (`cost_per_offset_cop BIGINT`, configurable por tienda en el dashboard, ej. 500 COP, 700 COP), saldo deudor acumulado a mes vencido (`current_balance_cop BIGINT`, inicia en 0, serializado con bloqueo pesimista `FOR UPDATE` y actualizado atómicamente por el disparador `BEFORE INSERT` `trg_apply_ledger_entry` sobre `merchant_ledger`), estado de activación (`status`, gobernado exclusivamente de forma manual por operadores de STA sin suspensiones algorítmicas automáticas) y configuración de webhooks.
- **FR-004**: La entidad `merchant_api_keys` DEBE vincularse con un comercio, almacenar la clave pública única (`sta_live_` / `sta_test_`), el secreto cifrado en reposo, fecha de expiración, estado de activación (`is_active`) y bandera de entorno sandbox (`is_test`).
- **FR-005**: La entidad `projects` DEBE registrar el catálogo de proyectos certificados de mitigación de carbono alineado con el Swagger v1 de ClimateTrade: identificador numérico entero (`climatetrade_project_id INTEGER NOT NULL`, único junto con `vintage_year`: una fila por año), nombre, descripción, ubicación geográfica, precio por tonelada (`price_per_ton NUMERIC(10, 2)`), divisa del precio (`price_currency VARCHAR(3)`, defecto `'USD'`, valores `'USD'` o `'EUR'`), indicadores vintage (`is_vintage BOOLEAN DEFAULT false`, `vintage_year INTEGER NULL`), compra mínima en kg (`min_purchase_kg_co2 INTEGER DEFAULT 1`) y disponibilidad de tCO2 (`available_tons_co2`).
- **FR-006**: La entidad `compensations` DEBE registrar cada transacción de compensación por emisión de bonos de carbono (no siembra de árboles) con: cantidad de bonos (`bonos_quantity INTEGER DEFAULT 1 CHECK (bonos_quantity >= 1)`), monto cobrado al cliente final en pesos enteros (`amount_customer_cop BIGINT`), costo facturable a la tienda en pesos enteros (`cost_merchant_cop BIGINT`), divisa (`currency VARCHAR(3)`, defecto `'COP'`), tasa de cambio FX (`fx_rate NUMERIC(12,6) NULL`) y kg de CO2 compensados (`kg_co2_offset NUMERIC(12,4) NULL CHECK (kg_co2_offset IS NULL OR kg_co2_offset > 0)`) permitiendo `NULL` mientras el estado sea `PENDING` en cumplimiento de la Ley III, datos nominales de `ticket_data` (`customer_email`, `customer_first_name VARCHAR(120) NOT NULL`, `customer_last_name VARCHAR(120) NOT NULL`, `certificate_language VARCHAR(2) DEFAULT 'es'` en `'es'`/`'en'`), campos de trazabilidad, conciliación ClimateTrade y reintentos (`climatetrade_tx_id`, `climatetrade_tx_hashes JSONB NULL`, `climatetrade_cost_amount NUMERIC(12,4) NULL`, `climatetrade_cost_currency VARCHAR(3) NULL`, `certificate_url`, `retry_count INTEGER DEFAULT 0`, `last_error TEXT NULL`), marca de Patrón Outbox (`published_at TIMESTAMPTZ NULL` indexada parcialmente por `idx_compensations_unpublished` donde `status = 'PENDING' AND published_at IS NULL` para garantizar detección y re-publicación de órdenes `PENDING` olvidadas), estado de correo (`email_status`, `brevo_message_id`), bandera sandbox (`is_test`), el hash criptográfico SHA-256 (`payload_hash VARCHAR(64)`), el cuerpo crudo de la solicitud (`request_payload JSONB`) y la restricción de unicidad sandbox-safe `(merchant_id, is_test, external_order_id)`.
- **FR-007 [RETIRADO]**: Queda terminantemente PROHIBIDO recibir o almacenar el desglose de productos individuales del carrito de compras (SKUs, ítems) por principios de minimización de datos, privacidad (Habeas Data) y optimización de latencia en checkout. La tabla `compensation_items` queda excluida del esquema.
- **FR-008**: La entidad `merchant_ledger` DEBE implementar un libro mayor estrictamente inmutable con registros contables donde cada fila representa un débito (deuda por bono emitido `DEBIT_OFFSET`), crédito (pago mensual recibido `CREDIT_PAYMENT`) o ajuste contable auditado (`ADJUSTMENT`, cuya dirección se gobierna por `COALESCE(metadata->>'direction', 'DEBIT')`) con su balance deudor resultante rodante (`resulting_balance_cop BIGINT NOT NULL DEFAULT 0`), calculado y sobrescrito atómicamente mediante bloqueo pesimista `FOR UPDATE` por el disparador `BEFORE INSERT` `trg_apply_ledger_entry` y blindado contra doble cobro mediante el índice único parcial `uq_ledger_debit_per_order` sobre `(merchant_id, reference_id) WHERE entry_type = 'DEBIT_OFFSET'`.
- **FR-009**: El sistema DEBE contar con un disparador PL/pgSQL que impida terminantemente operaciones de modificación (`UPDATE`) o borrado (`DELETE`) en `merchant_ledger`.
- **FR-010**: La entidad `dlq_events` DEBE persistir eventos descartados o no procesables tras agotar reintentos, registrando el error, la pila de ejecución, el payload crudo y el estado de resolución.
- **FR-011**: La entidad `users` DEBE gestionar los usuarios del panel administrativo con asignación estricta de roles RBAC, estado de activación lógico (`is_active BOOLEAN`, defecto `true`) y contraseñas protegidas mediante algoritmos de derivación de claves criptográficas.
- **FR-012**: Todas las tablas mutables DEBEN poseer disparadores automáticos para actualizar la columna `updated_at` con la marca de tiempo UTC del servidor ante cualquier modificación.
- **FR-013**: El esquema DEBE implementar restricciones de clave foránea con política `ON DELETE RESTRICT` en todas las relaciones vinculadas a entidades transaccionales y de libro mayor para prohibir el borrado físico de registros maestros referenciados, así como índices de alto rendimiento para garantizar tiempos de respuesta en consultas de ingesta, auditoría de ledger y resolución de eventos en DLQ.
- **FR-014**: El sistema DEBE proveer un script de inicialización (`seed.sql`) que inserte un merchant de prueba (`tienda-demo`) con saldo inicial en 0 y tarifa pactada por bono en pesos enteros (500 COP), credenciales API Live y Sandbox (`sta_live_` y `sta_test_`), el proyecto ClimateTrade `774` (REDD+ JIGRANTU) con una fila por año (2019 a 2022, solo 2019 activo) y el usuario administrador inicial.
- **FR-015**: El sistema DEBE documentar la guía de instalación y despliegue tanto para la herramienta gráfica pgAdmin 4 como para el cliente de consola `psql`.

---

### Key Entities *(include if feature involves data)*

- **Merchant**: Representa la tienda o comercio aliado que integra la API para compensar carbono con tarifa negociada por bono de carbono (`cost_per_offset_cop`) y saldo deudor post-pago mensual (`current_balance_cop`).
- **MerchantApiKey**: Credencial de autenticación criptográfica HMAC asociada a un comercio para firma de peticiones.
- **Project**: Proyecto certificado de conservación o mitigación de carbono en ClimateTrade promovido por Saving The Amazon.
- **Compensation**: Orden transaccional de compensación que relaciona la compra del cliente final con la emisión del certificado oficial de bonos de carbono (CO2 / tCO2e) expedido por ClimateTrade (no siembra de árboles). Almacena montos en COP enteros (`amount_customer_cop`, `cost_merchant_cop`), `payload_hash` y `request_payload` para control estricto de idempotencia y auditoría forense.
- **MerchantLedger**: Libro mayor financiero inmutable donde se asienta la deuda acumulada por bonos emitidos y los pagos recibidos con modelo de facturación mensual y saldo rodante (`amount_cop`, `resulting_balance_cop`).
- **DlqEvent**: Registro de auditoría y contingencia para mensajes y eventos transaccionales que presentaron errores definitivos.
- **User**: Cuenta de acceso administrativo para operadores de Saving The Amazon o representantes del merchant en el panel web, con control de activación lógico (`is_active`) y contraseña cifrada con bcrypt vía `pgcrypto`.

---

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: El script DDL se ejecuta en un tiempo menor a 5 segundos sobre una instancia limpia de PostgreSQL 18 sin arrojar advertencias de sintaxis ni errores.
- **SC-002**: El 100% de los intentos de mutación (`UPDATE` o `DELETE`) sobre `merchant_ledger` son bloqueados por el motor de base de datos.
- **SC-003**: La restricción de unicidad sandbox-safe rechaza el 100% de los intentos de inserción duplicada para una misma tupla `(merchant_id, is_test, external_order_id)`, permitiendo a su vez la coexistencia de un mismo `external_order_id` entre Sandbox (`is_test = true`) y Producción (`is_test = false`).
- **SC-004**: Los índices de rendimiento permiten consultar el balance y los últimos 50 asientos de un merchant en menos de 10 milisegundos bajo cargas concurrentes.
- **SC-005**: La guía de despliegue permite a un nuevo desarrollador o DBA aprovisionar y verificar completamente el entorno de base de datos en menos de 10 minutos siguiendo los pasos documentados.

---

## Assumptions

- El motor de base de datos es PostgreSQL 18 con soporte nativo para `uuidv7()` y extensión `pgcrypto` para hashing seguro.
- Los montos económicos en moneda local (`COP`) se almacenan como enteros directos en pesos (`BIGINT`, sufijo `_cop`) sin decimales ni factor de centavos, en conformidad con la práctica comercial en Colombia.
- Las cantidades de toneladas de carbono y precios en divisas internacionales (`USD` / `EUR`) emplean tipos decimales de precisión fija (`NUMERIC`).
- Los secretos de firma de las tiendas (`secret_key_encrypted`) se almacenarán cifrados antes de su persistencia en la base de datos de acuerdo con los lineamientos de seguridad de la Constitución.
