<!--
Sync Impact Report:
- Version change: 1.0.0 -> 1.1.0 (Minor Amendment - Ratified Rolling Debt & Atomic Ledger Hardening)
- List of modified principles:
  - Ley I (punto 4): Reemplazado el modelo preliminar de bloqueo por sobregiro prepago (`rejected_insufficient_funds`) por el modelo financiero ratificado de Post-pago Mensual con Saldo Rodante (Rolling Debt), serialización atómica en `merchant_ledger` (`FOR UPDATE` + índice único parcial anti-doble cobro) y suspensión manual (`SUSPENDED`) gobernada exclusivamente por operadores de STA.
- Added sections: Ninguna (enmienda puntual sobre Ley I.4; las 4 Leyes Arquitectónicas y todos los estándares de seguridad, calidad y testing se mantienen intactos).
- Removed sections: Ninguna.
- Follow-up TODOs: Ninguno. Sincronizado con `database/ddl.sql`, `specs/001-postgres-database-schema/spec.md` y `data-model.md`.
-->

# Constitución del Proyecto Treetokens

Esta Constitución define los principios no negociables, estándares técnicos, directrices de seguridad y normas operativas que rigen el diseño, implementación y evolución del sistema **Treetokens** para **Saving The Amazon**. Aplica con fuerza vinculante para todos los desarrolladores humanos, revisores y agentes autónomos de Inteligencia Artificial (AGY / Antigravity) bajo la metodología **Spec-Driven Development (SDD / SpecKit)** y el marco **Organizational Knowledge Framework (OKF)**.

---

## 1. Metadatos y Propósito del Sistema

### 1.1 Metadatos del Proyecto
- **Nombre Oficial**: Treetokens
- **Organización / Iniciativa**: Saving The Amazon (STA) en alianza estratégica con ClimateTrade
- **Entorno Metodológico**: Spec-Driven Development (SpecKit) & Organizational Knowledge Framework (OKF)
- **Estado de Gobernanza**: Ratificado y Vinculante
- **Versión Constitucional**: 1.1.0

### 1.2 Misión y Propósito
Treetokens provee la infraestructura tecnológica y la capa de integración transaccional que permite a plataformas de comercio electrónico (*e-commerces*) externas calcular, cobrar y compensar la huella de carbono generada en sus procesos comerciales a partir de micro-montos (ej. desde $500 COP por transacción). 

El sistema garantiza que cada aporte económico se traduzca de forma auditable, transparente e irrefutable en la adquisición y emisión de certificados oficiales de mitigación de carbono expedidos a través de la API institucional de **ClimateTrade**, asegurando simultáneamente la siembra de árboles y la protección de comunidades indígenas amazónicas a través de **Saving The Amazon**.

### 1.3 Alcance y Componentes Arquitectónicos
El sistema comprende cinco componentes desacoplados de alta disponibilidad:
1. **API de Ingesta (Ingestion Gateway)**: Servicio HTTP REST público y seguro en Google Cloud Run. Su función es autenticar comercios externos mediante HMAC, validar DTOs, registrar órdenes en estado `pending`, publicar eventos a Pub/Sub y retornar respuesta de baja latencia al e-commerce.
2. **Worker Asíncrono de Procesamiento (Async Worker)**: Servicio en segundo plano desplegado en Google Cloud Run, activado por suscripciones de Cloud Pub/Sub. Orquesta la emisión de certificados en ClimateTrade, el registro en el libro mayor contable y el despacho de notificaciones transaccionales vía Brevo.
3. **Base de Datos Transaccional (Cloud SQL PostgreSQL)**: Almacén de datos relacional primario que implementa el libro mayor (*merchant ledger*), el catálogo de merchants, el estado de órdenes y los registros de auditoría y DLQ.
4. **Capa de Mensajería y Eventos (Google Cloud Pub/Sub)**: Bus de eventos asíncrono para desacoplamiento con políticas de reintento, buffer de carga y Dead Letter Queue (DLQ).
5. **Dashboard Administrativo (Admin Panel)**: Interfaz web segura (Next.js / React) para la administración de comercios, emisión/rotación de credenciales criptográficas, consulta de ledger, monitoreo operacional en tiempo real y conciliación asistida de eventos fallidos en DLQ.

---

## 2. Leyes Arquitectónicas No Negociables

> [!IMPORTANT]
> Las cuatro leyes arquitectónicas expuestas a continuación constituyen mandatos absolutos. Ningún requerimiento funcional, fecha de entrega o simplificación temporal de código justificará su violación o relajación.

### Ley I: Cero Pérdida Financiera & Ledger Inmutable (Immutable Merchant Ledger)
**Queda estrictamente prohibido manejar saldos deudores o acreedores de las tiendas mediante mutaciones directas de campos numéricos (ej. `UPDATE merchants SET balance = balance - amount`).**

1. **Inmutabilidad Absoluta**: Todo evento con impacto financiero (débito por emisión de certificado, crédito por recarga o anticipo, comisión por transacción, reversión o ajuste manual de conciliación) **DEBE** registrarse como un asiento contable inmutable de tipo append-only en la tabla `merchant_ledger`.
2. **Estructura de Asiento**: Cada asiento debe contener al menos: `ledger_id` (UUIDv7), `merchant_id`, `amount_cents` (entero sin decimales flotantes), `currency` (ISO-4217), `movement_type` (`DEBIT`, `CREDIT`, `ADJUSTMENT`), `reference_id` (ID de orden o ID de transacción externa), `created_at` (UTC) y `metadata` criptográfica/auditable.
3. **Consolidación de Saldo**: El balance disponible de una tienda se calcula exclusivamente mediante la agregación acumulativa de sus asientos o a través de snapshots periódicos auditados validados contra la suma histórica de transacciones.
4. **Post-pago Mensual con Saldo Rodante (*Rolling Debt*), Bloqueo Atómico en Ledger y Suspensión Manual (`SUSPENDED`) por STA**: Los comercios aliados operan bajo modalidad de facturación post-pago a mes vencido con saldo rodante acumulativo en pesos enteros (`COP`), sin reinicios arbitrarios a cero y sin bloqueos algorítmicos automáticos por sobregiro. Todo asiento en `merchant_ledger` debe serializarse atómicamente a nivel de fila sobre el comercio (`SELECT ... FOR UPDATE` en trigger `BEFORE INSERT` `trg_apply_ledger_entry`) para calcular y sincronizar `resulting_balance_cop` y `merchants.current_balance_cop` libres de *race conditions*, complementado por el índice único parcial `uq_ledger_debit_per_order` que impide matemáticamente cobrar dos veces la misma orden (`DEBIT_OFFSET`). El bloqueo operativo de un comercio por mora o incumplimiento es gobernado exclusivamente mediante suspensión manual (`status = 'SUSPENDED'`) por operadores autorizados de STA desde el Dashboard Administrativo, provocando rechazo inmediato `403 Forbidden` en la API de Ingesta sin incurrir en costos en ClimateTrade.

### Ley II: Idempotencia Multicapa (Multi-tier Idempotency)
**Todo el ciclo de vida de una orden debe ser rigurosamente idempotente frente a reintentos de red, duplicidad de mensajes en Pub/Sub o peticiones concurrentes del cliente.**

```
                             [ E-Commerce Request ]
                                       │
                                       ▼
                   ┌───────────────────────────────────────┐
                   │          Capa 1: Ingestion API        │
                   │  Clave: (merchant_id, external_order) │
                   └───────────────────┬───────────────────┘
                                       │
              ┌────────────────────────┴────────────────────────┐
              ▼                                                 ▼
      [ Clave Existente ]                               [ Nueva Orden ]
              │                                                 │
       ¿Payload Hash?                                           │
       ├── Idéntico   ──► 200 OK (Estado actual)                │
       └── Diferente  ──► 409 Conflict (Rechazo)                │
                                                                ▼
                                                        [ Cloud Pub/Sub ]
                                                                │
                                                                ▼
                                            ┌───────────────────────────────────────┐
                                            │        Capa 2: Async Worker           │
                                            │    Idempotencia Granular por Pasos    │
                                            └───────────────────┬───────────────────┘
                                                                │
                    ┌───────────────────────────────────────────┴───────────────────────────────┐
                    ▼                                                                           ▼
       [ Paso 1: ClimateTrade ]                                                    [ Paso 2: Email Brevo ]
¿Certificado ya emitido?                                                    ¿Email ya enviado?
├── SÍ ──► Omitir llamada externa                                           ├── SÍ ──► Omitir llamada externa
└── NO ──► Comprar certificado (Real Money)                                 └── NO ──► Despachar template transaccional
```

1. **Idempotencia en API (Ingest Edge)**:
   - Se define una restricción única compuesta por `(merchant_id, external_order_id)`.
   - Cada solicitud calcula el `payload_hash` mediante `SHA-256(canonical_payload_json)`.
   - **Caso Petición Idéntica**: Si la tupla `(merchant_id, external_order_id)` ya existe y su `payload_hash` coincide exactamente, la API **DEBE** retornar `200 OK` con el estado y payload registrado previamente, garantizando neutralidad ante reintentos automáticos del e-commerce.
   - **Caso Conflicto de Payload**: Si la tupla existe pero el `payload_hash` difiere, la API **DEBE** responder de forma síncrona `409 Conflict` impidiendo la corrupción de datos o la ambigüedad en la compensación.

2. **Idempotencia en Worker (Granular Step Idempotency)**:
   - Los reintentos de entrega de Pub/Sub (*at-least-once delivery*) **NUNCA** deben provocar una doble compra de certificados en ClimateTrade.
   - Antes de realizar la llamada HTTP a ClimateTrade, el worker verifica el estado del registro `orders`. Si `climatetrade_tx_id` o `certificate_url` ya han sido asignados, el paso de compra externa se marca como cumplido y **NO SE INVOCA** la API de ClimateTrade.
   - El despacho del correo electrónico con Brevo se administra como un paso independiente con su propio campo de idempotencia (`brevo_message_id`). Un fallo en el envío de correo jamás debe invalidar o repetir una compra ya completada en ClimateTrade.

### Ley III: Desacoplamiento y SLA de Checkout (Decoupled Checkout SLA)
**La API de Ingesta no debe depender síncronamente de ClimateTrade, Brevo ni de servicios externos de terceros durante el checkout.**

1. **Presupuesto de Tiempo (SLA)**: El percentil 99 (p99) de tiempo de respuesta de la API de Ingesta **DEBE** ser inferior a **250 ms**.
2. **Procesamiento Síncrono Mínimo**: El gateway de ingesta tiene como única y exclusiva responsabilidad:
   - Validar la firma HMAC-SHA256 y la ventana anti-replay.
   - Validar la conformidad del DTO contra el esquema Zod estricto.
   - Verificar la idempotencia en Cloud SQL y persistir el registro con estado `pending`.
   - Publicar el evento transaccional en el topic correspondiente de Cloud Pub/Sub.
   - Retornar inmediatamente al cliente la respuesta HTTP `202 Accepted` (o `200 OK` si fue idempotente).
3. **Aislamiento de Caídas Externas**: Una degradación, lentitud o caída total de ClimateTrade o Brevo no debe degradar la latencia ni causar la indisponibilidad de la API de Ingesta.

### Ley IV: Resiliencia, Backoff y Dead Letter Queue (DLQ & Self-Healing Operations)
**Ningún evento transaccional válido puede perderse o descartarse silenciosamente ante fallos del sistema o de integraciones externas.**

1. **Política de Reintentos**: Los fallos transitorios en el worker (errores de red, HTTP 502/503/504 o rate limits HTTP 429 de APIs de terceros) se reintentarán automáticamente mediante retroceso exponencial con jitter (*exponential backoff with jitter*).
2. **Enrutamiento a Dead Letter Queue (DLQ)**: Si una orden no logra procesarse tras agotar el umbral máximo de reintentos configurado en Cloud Pub/Sub (ej. 5 intentos), el mensaje debe enviarse a la Dead Letter Queue.
3. **Persistencia y Visibilidad en Base de Datos**: Todo mensaje enrutado a la DLQ debe persistirse en la tabla `dlq_events`, registrando: `event_id`, `order_id`, `merchant_id`, `payload_raw`, `error_code`, `error_stack`, `retry_count` y `status` (`UNRESOLVED`, `RESOLVED`, `IGNORED`).
4. **Resolución Asistida**: El Dashboard administrativo debe proporcionar herramientas para inspeccionar los eventos en DLQ, diagnosticar la causa raíz y gatillar reintentos controlados con un solo clic una vez restablecido el servicio externo.

---

## 3. Estándares de Seguridad y Criptografía

> [!WARNING]
> Cualquier brecha en el manejo de firmas o filtración de credenciales compromete la viabilidad legal y financiera de la plataforma. Los siguientes estándares son de verificación obligatoria en CI/CD y revisiones de código.

### 3.1 Autenticación HMAC-SHA256
Toda solicitud entrante de un comercio externo a la API de Ingesta debe acompañarse de los siguientes encabezados HTTP obligatorios:
- `X-API-Key`: Identificador público del merchant (`client_id` / UUID).
- `X-Signature`: Firma criptográfica en representación hexadecimal.
- `X-Timestamp`: Marca temporal en formato Unix Epoch en segundos o ISO-8601 UTC.

#### Algoritmo de Firma Canónica:
```
canonical_string = timestamp + "." + http_method.toUpperCase() + "." + request_path + "." + raw_body_string
signature = HMAC_SHA256(merchant_secret, canonical_string).hexDigest()
```
- La comparación entre la firma recibida y la calculada **DEBE** ejecutarse utilizando comparación de tiempo constante (`crypto.timingSafeEqual`), neutralizando cualquier vector de ataque por análisis de tiempos de respuesta (*timing attacks*).

### 3.2 Ventana Anti-Replay
- El servidor validará la diferencia absoluta entre el `X-Timestamp` provisto y el reloj del sistema en UTC:
  $$\Delta t = |t_{\text{servidor\_utc}} - t_{\text{request\_utc}}|$$
- La tolerancia máxima admisible es de **$\pm 300$ segundos (5 minutos)**.
- Cualquier petición donde $\Delta t > 300\text{ s}$ debe ser rechazada de inmediato con código `401 Unauthorized` registrando una advertencia de seguridad en el log de auditoría.

### 3.3 Protección y Ciclo de Vida de Secretos
1. **Cifrado en Reposo**: Las claves secretas de firma de los merchants (`merchant_secret`) no deben residir en texto plano en la base de datos; deben almacenarse cifradas mediante AES-256-GCM utilizando llaves administradas por Google Cloud KMS.
2. **Prohibición de Secretos en Código**: Ningún token de acceso, credencial de ClimateTrade, clave de Brevo, clave de cuenta de servicio de GCP o cadena de conexión a base de datos podrá residir en el código fuente, repositorios Git o Dockerfiles.
3. **Inyección en Tiempo de Ejecución**: Toda credencial sensible debe resolverse exclusivamente a través de **Google Cloud Secret Manager** y montarse como variables de entorno o volúmenes protegidos en Cloud Run.

### 3.4 Sanitización Estricta y Prevención de Inyecciones
1. **Esquemas Zod Rígidos (`.strict()`)**: Todos los DTOs de entrada procesados por la API de Ingesta deben validarse usando esquemas Zod con la directiva `.strict()`. Cualquier campo inesperado o no especificado provocará el rechazo síncrono con `400 Bad Request`.
2. **Sanitización para Plantillas de Correo (Brevo)**: Datos provistos por el usuario final (nombres, descripciones, notas del pedido) deben someterse a sanitización exhaustiva (escapado de caracteres HTML, sanitización de etiquetas) antes de poblar las plantillas transaccionales de Brevo, previniendo ataques de inyección HTML y XSS en clientes de correo.

---

## 4. Estándares de Código, Calidad y Testing

### 4.1 Tipado Estricto con TypeScript
1. **Configuración de Compilador**: Los proyectos backend y frontend deben compilarse bajo TypeScript con las siguientes banderas activas en `tsconfig.json`:
   ```json
   {
     "compilerOptions": {
       "strict": true,
       "noImplicitAny": true,
       "strictNullChecks": true,
       "strictFunctionTypes": true,
       "noUnusedLocals": true,
       "noUnusedParameters": true,
       "noFallthroughCasesInSwitch": true,
       "noUncheckedIndexedAccess": true
     }
   }
   ```
2. **Prohibición de `any`**: El uso del tipo `any` queda estrictamente prohibido. Si el tipo de un dato es dinámico o desconocido en tiempo de desarrollo, se debe utilizar `unknown` acompañado de type guards o esquemas Zod de validación.

### 4.2 Testing Unitario e Integración (Jest)
1. **Cobertura Obligatoria $\ge 85\%$**: La cobertura de pruebas unitarias debe ser igual o superior al 85% en las siguientes rutas y dominios críticos:
   - Módulo criptográfico (verificación HMAC, generación de firmas, timing-safe checks).
   - Validaciones de esquemas Zod y transformaciones canónicas de payload.
   - Motores de conversión de divisas (FX) y cálculo de micro-montos hacia kg de CO2e.
   - Máquina de estados de la orden y transiciones (`pending` $\rightarrow$ `processing` $\rightarrow$ `completed` / `failed`).
   - Operaciones de inserción y cálculo acumulado en `merchant_ledger`.
2. **Determinismo**: Las pruebas unitarias no deben realizar llamadas de red reales ni depender del tiempo del reloj del sistema sin simulación (*mock timers*).

### 4.3 Testing End-to-End (Playwright)
El Dashboard administrativo debe contar con suites de pruebas E2E automatizadas ejecutadas mediante Playwright, cubriendo de punta a punta:
- Flujo de autenticación y autorización con roles (RBAC).
- Panel de visualización de transacciones en vivo y filtrado por estado.
- Módulo de conciliación financiera y balance de cuentas de comercios.
- Flujo de generación, revelación única y rotación de API Keys y Secrets de merchants.
- Visualización de la Dead Letter Queue (DLQ), inspección del error y reejecución simulada del worker.

---

## 5. Directrices de Operación para Agentes IA (AGY / Antigravity)

> [!NOTE]
> Todo agente de IA que opere sobre este repositorio debe asumir el rol de Ingeniero de Software de Nivel Staff, actuando con máxima rigurosidad y respeto a las restricciones impuestas en este documento.

### 5.1 Consulta Constitucional Previa
Antes de planificar (`/speckit-plan`), desglosar tareas (`/speckit-tasks`) o implementar (`/speckit-implement`) cualquier funcionalidad o refactorización:
- El agente **DEBE** verificar explícitamente el cumplimiento de las Leyes Arquitectónicas (Ledger inmutable, Idempotencia, SLA < 250ms, DLQ).
- Cualquier inconsistencia entre un requerimiento solicitado por el usuario y los principios de esta Constitución debe ser señalada de inmediato al usuario, proponiendo la alternativa arquitectónicamente correcta.

### 5.2 Documentación Viva y Sincronización Continua
- Cada modificación a contratos de entrada/salida (DTOs), modelos de datos de base de datos o variables de entorno debe actualizar simultáneamente los archivos de especificación (`spec.md`), la documentación OpenAPI/Swagger y los esquemas de migración correspondientes.
- Queda prohibida la existencia de especificaciones desalineadas del código en producción (*spec drift*).

### 5.3 Patrón Adaptador (Adapter Pattern) & Aislamiento de Terceros
- Todas las dependencias con servicios externos (ClimateTrade API, Brevo API, Cloud Pub/Sub, servicios de tipo de cambio FX) **DEBEN** implementarse bajo el patrón Adapter (Arquitectura Hexagonal / Puertos y Adaptadores).
- Se debe proveer siempre una interfaz desacoplada (ej. `IClimateTradeAdapter`, `IBrevoMailAdapter`) acompañada de:
  1. Su implementación real de producción (`ClimateTradeHttpAdapter`).
  2. Su implementación de prueba/simulación en memoria (`MockClimateTradeAdapter`).
- **Garantía de Aislamiento Financiero**: Bajo ninguna circunstancia los entornos de pruebas automatizadas o ejecución de agentes IA deben instanciar o invocar credenciales reales de ClimateTrade que generen gastos reales no autorizados en cuentas corporativas.

---

## 6. Gobernanza y Procedimiento de Enmiendas

1. **Autoridad Suprema**: Esta Constitución prevalece sobre cualquier instrucción informal, guía de estilo previa o preferencia personal de desarrollo.
2. **Procedimiento de Modificación**:
   - Toda enmienda constitucional requiere una propuesta formal motivada, revisión de impacto arquitectónico y aprobación explícita de los líderes de ingeniería de Saving The Amazon.
   - Cada actualización debe registrar un **Sync Impact Report** al inicio del archivo indicando versión anterior, versión nueva, principios alterados y justificación.
3. **Reglas de Versionamiento Semántico de la Constitución**:
   - **MAJOR (X.0.0)**: Modificaciones que alteren o remuevan principios fundamentales, leyes arquitectónicas no negociables o que rompan la compatibilidad conceptual del sistema.
   - **MINOR (1.X.0)**: Adición de nuevos principios, integración de nuevos subsistemas o expansión sustancial de requisitos de seguridad o calidad sin relajar las leyes existentes.
   - **PATCH (1.0.X)**: Clarificaciones de redacción, correcciones ortográficas o precisiones técnicas no semánticas.

---

**Versión**: 1.1.0 | **Ratificado**: 2026-09-23 | **Última Enmienda**: 2026-12-01
