# Quickstart: Panel de Administración con datos reales

**Feature**: `004-admin-panel` | **Date**: 2026-12-30 | **Plan**: [plan.md](plan.md)

Guía para comprobar que el panel funciona de punta a punta. Los comandos son para PowerShell, desde la raíz del repositorio.

Hoy están listas las **entregas 1 a 3** y los comercios de la 4 ([tasks.md](tasks.md)): recorridos 1 a 10. Los demás se activan con usuarios y proyecto.

---

## 1. Preparar

1. Base de datos de preproducción en el puerto 5433: sección 1 y 2 del [quickstart del worker](../003-async-worker/quickstart.md).
2. API de Ingesta y worker encendidos con simuladores, según sus propias guías.
3. Volver a ejecutar `database/ddl.sql` si la base ya existía: agrega las tablas del panel sin borrar datos.
4. Dejar el worker encendido: el botón Reintentar lo necesita. Las pruebas del navegador encienden el suyo, así que basta con haber ejecutado `npm install` en `services/async-worker`.
5. Copiar `apps/admin-dashboard/.env.example` a `apps/admin-dashboard/.env.local`.
6. Crear la llave de cifrado y poner **la misma** en `LOCAL_ENCRYPTION_KEY` de `apps/admin-dashboard/.env.local` y de `services/ingestion-api/.env`. Sin ella el panel no arranca:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

7. Para los recorridos 4, 9 y 10, la `DATABASE_URL` de la API debe ser la misma del panel (puerto 5433). Con otra base, la API responde `401` a las llaves creadas aquí.

## 2. Encender

```powershell
Set-Location apps/admin-dashboard
npm install
npm run dev
```

Abrir `http://localhost:3001`. Debe aparecer el inicio de sesión y el aviso **Preproducción**.

La cuenta inicial está en la sección 6 de [database/README.md](../../database/README.md). Hay que cambiar su contraseña con "¿Olvidaste tu contraseña?"; en local, el enlace aparece en la consola.

---

## 3. Recorridos

| # | Qué hacer | Qué debe pasar | Spec |
|---|---|---|---|
| 1 | Abrir `/compensaciones` sin sesión | Lleva al inicio de sesión | US1 |
| 2 | Escribir mal la contraseña 5 veces y luego bien | Sigue sin entrar durante 15 minutos | US1 |
| 3 | Entrar con una cuenta de comercio | La rechaza | US1 |
| 4 | Enviar una orden con la API y esperar | Aparece completada en menos de 1 minuto | US2 |
| 5 | Provocar un error de compra y pulsar Reintentar | La orden se completa con una compra y un cobro | US3 |
| 6 | Reintentar una orden de compra incierta | Pide decir si se compró; sin respuesta no continúa | US3 |
| 7 | Registrar un pago y repetirlo con la misma referencia | El segundo se rechaza y muestra el primero | US4 |
| 8 | Exportar el mes y sumar en Excel | Coincide con la pantalla | US4 |
| 9 | Crear un comercio y enviar una orden con su llave | La API la acepta | US5 |
| 10 | Suspender el comercio y enviar otra | La API responde `403` | US5 |
| 11 | Entrar como operador y abrir `/configuracion` | No tiene permiso | US6 |
| 12 | Desactivar al único administrador | El panel lo impide | US6 |

## 4. Pruebas automáticas

```powershell
npm run typecheck
npm run test:coverage   # Jest; usa PostgreSQL 18 en el puerto 5433
npm run test:e2e        # Compila y prueba en Chrome
npm run test:load       # 100.000 órdenes en una base temporal; mide SC-005 (después de test:e2e)
```

**Resultado esperado**: sin errores, cobertura de 85 % o más en `src/server/` y pantallas en menos de 2 segundos con 100.000 órdenes.

## 5. Comprobar los saldos

```powershell
docker exec treetokens-pre psql -U postgres -d treetokens_db -c "SELECT merchant_code, discrepancy_cop FROM v_merchant_balance_audit"
```

`discrepancy_cop` debe ser 0 en todas las filas.

## 6. Comprobar el bloqueo de producción

Con `APP_STAGE=production`, o con una base sin la marca `app.stage`, `npm run dev` debe terminar con un mensaje que explica el motivo.
