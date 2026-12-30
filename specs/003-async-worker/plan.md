# Implementation Plan: Worker de Compensaciones

**Branch**: `003-async-worker` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-async-worker/spec.md`

## Summary

Servicio `services/async-worker/` que completa cada orden pendiente en tres pasos: compra el bono en ClimateTrade, registra la compra junto con el cobro al comercio y envía el certificado con Brevo.

La base de datos guarda el estado y los reintentos. Pub/Sub avisa de cada orden nueva y un barrido por minuto recoge lo que quedó pendiente. Antes de comprar se deja una marca, de modo que una interrupción nunca cause una segunda compra. Esta fase funciona solo en preproducción.

## Technical Context

**Language/Version**: Node.js 20 LTS, TypeScript 5 estricto (8 banderas constitucionales, sin `any`)

**Primary Dependencies**: Fastify 5, Zod 3, `pg` 8, `dotenv`; `fetch` nativo para servicios externos. Las mismas de la API de Ingesta, sin librerías nuevas.

**Storage**: PostgreSQL 18. Se agregan 4 columnas y 1 índice a `compensations` ([data-model.md](data-model.md))

**Testing**: Jest + `ts-jest`, `fastify.inject()`, reloj simulado y simuladores de ClimateTrade, Brevo y TRM. Cobertura mínima de 85 %. La concurrencia se prueba contra PostgreSQL 18 real.

**Target Platform**: Contenedor `node:20-alpine` en Cloud Run (no público); Windows, macOS y Linux en local

**Project Type**: Servicio en segundo plano dentro del monorepo

**Performance Goals**: 95 % de las órdenes completas en menos de 5 minutos (SC-001)

**Constraints**: Cero compras, cobros o correos duplicados; máximo exacto de 5 intentos por paso; ninguna llamada externa dentro de una transacción; producción bloqueada

**Scale/Scope**: 4 rutas HTTP, 1 comando de reproceso, 3 servicios externos. Lotes de 20 órdenes por barrido, 5 en paralelo.

## Constitution Check

*GATE: evaluado contra la Constitución v1.1.0 antes de investigar y otra vez después del diseño.*

| Regla | Cómo se cumple | Antes | Después |
|---|---|---|---|
| **Ley I**: libro mayor inmutable | Solo `INSERT` en `merchant_ledger`; el trigger calcula el saldo. Compra y cobro van en la misma transacción. | PASS | PASS |
| **Ley II**: sin compra doble | Reserva atómica, marca previa a la compra y comprobación de casos inciertos. El correo es un paso independiente. | PASS | PASS |
| **Ley III**: checkout desacoplado | Servicio separado; no cambia la API de Ingesta. | PASS | PASS |
| **Ley IV**: reintentos y contingencia | 5 intentos con espera creciente y variable; los fallos finales van a `dlq_events` y se pueden reprocesar. | PASS | PASS, con 2 precisiones (ver *Complexity Tracking*) |
| **3.3** Secretos | Secret Manager; nada en código, `.env.example` ni imagen. | PASS | PASS |
| **3.4** Datos seguros en correos | Neutralización de HTML con pruebas; Zod `.strict()` en la configuración y en el evento. Las respuestas externas también se validan. | PASS | PASS |
| **4.1 / 4.2** Tipado y pruebas | 8 banderas estrictas, sin `any`, cobertura de 85 % o más. | PASS | PASS |
| **5.3** Adaptadores | Cada servicio externo tiene puerto, adaptador real y simulador. Las pruebas nunca usan claves reales. | PASS | PASS |

**Resultado**: sin violaciones sin justificar.

## Project Structure

### Documentation (this feature)

```text
specs/003-async-worker/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── climatetrade.contract.md        # Lo confirmado y lo pendiente
│   └── worker-interfaces.contract.md   # Rutas, correo, reproceso y configuración
├── checklists/requirements.md
└── tasks.md                            # Lo genera /speckit-tasks
```

### Source Code (repository root)

```text
services/async-worker/
├── package.json, tsconfig.json, tsconfig.build.json, jest.config.ts
├── Dockerfile, .dockerignore, .env.example
├── scripts/
│   ├── simulate-worker.ts              # 11 escenarios del quickstart
│   └── reprocess-dlq.ts                # Reproceso por línea de comandos
├── src/
│   ├── domain/
│   │   ├── entities/                   # Compensación, compra, evento de contingencia
│   │   ├── offset-calculator.ts        # 10 kg por bono
│   │   ├── processing-step.ts          # Deduce el paso a partir de los datos
│   │   ├── retry-policy.ts             # 5 intentos; 1, 5, 15 y 60 min ±20 %
│   │   ├── html-escape.ts
│   │   └── schemas/event.schema.ts
│   ├── application/
│   │   ├── ports/                      # Repositorio, bono, correo, tasa, reloj
│   │   ├── templates/certificate-email.ts   # Español e inglés
│   │   └── use-cases/
│   │       ├── process-compensation.use-case.ts
│   │       ├── handle-notice.use-case.ts
│   │       ├── sweep-due-compensations.use-case.ts
│   │       ├── handle-dead-letter.use-case.ts
│   │       └── reprocess-dlq-event.use-case.ts
│   └── infrastructure/
│       ├── config/env.ts               # Bloqueo de producción
│       ├── clients/                    # Llamadas HTTP y reloj
│       ├── postgres/                   # Conexión, repositorios, revisión de app.stage
│       ├── climatetrade/               # Adaptador real y simulador
│       ├── email/                      # Brevo y simulador
│       ├── fx/                         # TRM y simulador
│       ├── http/                       # Servidor y rutas
│       ├── sweep-timer.ts              # Barrido local
│       └── main.ts
└── tests/
    ├── unit/
    └── integration/                    # HTTP y concurrencia con PostgreSQL 18

database/
├── ddl.sql                             # + 4 columnas y 1 índice
└── verify.sql                          # + 1 prueba
```

**Structure Decision**: Servicio autónomo con la misma arquitectura hexagonal de `services/ingestion-api/`. El repositorio no usa paquetes compartidos y lo que se repite es poco.

## Flujo de procesamiento

1. **Reservar** la orden durante 3 minutos. Si no se obtiene, terminar.
2. Si es de prueba (`sta_test_`), **completar como simulación** y terminar.
3. Si hay una compra incierta, **comprobarla**. Si existe, registrarla; si no existe, continuar; si no se puede saber, enviarla a contingencia.
4. Calcular los kg, validar el mínimo y obtener la TRM.
5. **Marcar** la compra como iniciada, **comprar** y registrar la compra con el cobro. Si se confirma que no hubo compra, borrar la marca y programar el reintento.
6. **Obtener el certificado**, si no llegó con la compra.
7. **Enviar el correo** y guardar su identificador.
8. Liberar la orden. Todo fallo temporal guarda la fecha del próximo intento.

**Límites de tiempo**: compra 60 s, correo 15 s, TRM 10 s; petición completa 120 s; confirmación de Pub/Sub 150 s; reserva 180 s. Cada límite contiene al anterior.

## Orden de construcción

| Fase | Entrega | Depende de |
|---|---|---|
| 1 | Compra de ensayo de 10 kg para resolver V2, V3, V5 y V7 | Causa del error `500`: revisar el saldo de la integración `prueba` y, si está cargado, consultar a ClimateTrade |
| 2 | Base del servicio y cambios de base de datos | — |
| 3 | Compra y cobro (US1) | Fase 2 |
| 4 | Certificado por correo (US2) | Fase 3 |
| 5 | Reintentos, contingencia y reproceso (US3) | Fase 3 |
| 6 | Bloqueo de producción (US4) y simulación completa | Fases 3 a 5 |
| 7 | Compra de ensayo en preproducción | Fases 1 y 6 |

Las fases 2 a 6 usan simuladores y no esperan a la fase 1. El bloqueo de producción se incluye desde la fase 2 y se prueba por completo en la 6.

## Riesgos

| Riesgo | Efecto | Qué se hace |
|---|---|---|
| El proyecto 774 declara un mínimo de 1.000 kg por compra (V3). La guía sugiere que no aplica a compras por API con saldo prepago, pero no está confirmado | Si aplica, una orden necesitaría 100 bonos para comprarse sola | Resolverlo antes de programar la compra real. Si aplica, STA decide entre subir los kg por bono o agrupar órdenes |
| La consulta de compras no permite identificar la nuestra (V2) | Cada compra incierta requiere revisión humana y SC-005 no llega al 100 % | Probar la referencia propia en la compra de ensayo |
| Cuenta de Brevo sin definir | No se puede probar el correo real | Simulador hasta que STA decida |
| La API de Ingesta aún no conecta el cliente real de Pub/Sub | En la nube no llegarían avisos | El barrido procesa las órdenes; conectarlo es un cambio aparte, previo al despliegue |

## Complexity Tracking

| Desviación | Por qué hace falta | Alternativa más simple, descartada porque |
|---|---|---|
| Un `502` o `504` durante la compra no se reintenta directamente (Ley IV.1) | La compra pudo haberse hecho; la Ley II prohíbe duplicarla | Reintentar siempre arriesga una segunda compra |
| Los reintentos se cuentan en la base de datos y no en Pub/Sub (Ley IV.2) | Se exige un máximo exacto por paso, y el de Pub/Sub es aproximado | Usar solo Pub/Sub no distingue pasos ni garantiza el máximo. Su cola de fallidos se conserva para avisos que el worker no pudo atender |
