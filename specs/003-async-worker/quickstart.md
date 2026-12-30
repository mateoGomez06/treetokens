# Quickstart: validar el worker

Guía para comprobar que el worker cumple la [spec](spec.md).

---

## 1. Requisitos

- Node.js 20 o superior.
- Docker Desktop encendido. El esquema necesita **PostgreSQL 18**; con la versión 17 falla por `uuidv7()`.

## 2. Base de datos de preproducción

Se usa el puerto **5433** para no chocar con otro PostgreSQL instalado en el 5432.

```powershell
docker run -d --name treetokens-pre -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=treetokens_db -p 5433:5432 postgres:18-alpine

docker cp database treetokens-pre:/tmp/
docker exec treetokens-pre psql -q -U postgres -d treetokens_db -v ON_ERROR_STOP=1 -f /tmp/database/ddl.sql -f /tmp/database/seed.sql -f /tmp/database/verify.sql

docker exec treetokens-pre psql -U postgres -c "ALTER DATABASE treetokens_db SET app.stage = 'preproduction'"
```

**Esperado**: todas las pruebas de `verify.sql` aprobadas. No dejan órdenes ni cobros en la base de datos.

## 3. Pruebas automáticas

```powershell
cd services/async-worker
npm install
npm run typecheck
npm run test:coverage
```

**Esperado**: 0 errores de tipos, todas las pruebas aprobadas y cobertura de 85 % o más. No se hace ninguna llamada externa.

Las pruebas de integración crean sus propias bases, `treetokens_worker_test_*`, en el contenedor del paso anterior. Para usar otro servidor, define `TEST_DATABASE_URL`.

## 4. Ciclo completo con simuladores

```powershell
npm run simulate
```

Usa simuladores y una base propia, `treetokens_worker_test_simulation`, que se crea de nuevo en cada ejecución.

| # | Escenario | Resultado esperado | Requisitos |
|---|---|---|---|
| 1 | Orden de 2 bonos | `COMPLETED`, 20 kg, saldo +1.000 COP, 1 correo | FR-002, 006, 009, 012 |
| 2 | 100 órdenes, cada una avisada 3 veces en paralelo | 100 compras, 100 cobros, 100 correos | FR-003, SC-002 |
| 3 | Orden `sta_test_` | `COMPLETED`, sin compra, cobro ni correo | FR-004 |
| 4 | Orden sin aviso | La toma el barrido | FR-001 |
| 5 | ClimateTrade caído y recuperado | Se completa sola | FR-015, SC-005 |
| 6 | ClimateTrade caído de forma permanente | `FAILED` y 1 evento tras 5 intentos | FR-016 |
| 7 | Respuesta perdida después de comprar | 1 sola compra; `PURCHASE_OUTCOME_UNKNOWN` | FR-008 |
| 8 | Brevo caído | Compra y cobro intactos; solo se repite el correo | FR-013 |
| 9 | Reproceso desde contingencia | Continúa desde el paso que falló | FR-017 |
| 10 | Nombre `<script>` en el comprador | Aparece como texto en el correo | FR-014 |
| 11 | Configuración con datos de producción | El worker no arranca y explica el motivo | FR-019 |

El simulador adelanta el reloj, así que no hay que esperar los reintentos reales. Después de cada escenario comprueba que los saldos cuadren con esta consulta, que debe devolver 0 filas:

```sql
SELECT * FROM v_merchant_balance_audit WHERE discrepancy_cop <> 0;
```

## 5. Compra de ensayo en ClimateTrade

Solo después de aprobar la sección 4 y verificar el [contrato](contracts/climatetrade.contract.md).

1. Cargar la clave en la sesión, sin escribirla en ningún archivo:
   ```powershell
   $env:CLIMATETRADE_API_KEY = gcloud secrets versions access latest --secret=treetokens-climatetrade-key-pre --project=<proyecto-gcp>
   ```
2. Configurar `CLIMATETRADE_PROVIDER=http` y `FX_PROVIDER=trm`, y dejar el correo en `mock`.
3. Comprobar que no haya otras órdenes pendientes en la base de datos, porque también se comprarían. Después, enviar **una** orden de 1 bono desde la API de Ingesta.
4. Comprobar en ClimateTrade que hay una sola compra de 10 kg, del año 2019, en la integración `prueba`.
5. Activar `EMAIL_PROVIDER=brevo` y repetir con otra orden. El certificado debe llegar al buzón de pruebas.
