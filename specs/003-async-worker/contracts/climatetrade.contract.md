# Contract: ClimateTrade (preproducción)

**Estado**: solicitud y respuesta confirmadas con la documentación oficial. Lo marcado como *por verificar* se comprueba antes de la compra de ensayo.

**Fuentes** (públicas, consultadas el 2026-12-30): [guía de inicio](https://developers.climatetrade.com/getting_started/), [API de compras](https://developers.climatetrade.com/products/api/apis/2-offset/) y su [especificación de preproducción](https://pre.backend.climatetrade.com/api/swagger/?format=openapi), idéntica a la de producción salvo el servidor.

---

## 1. Confirmado

| Dato | Valor | Origen |
|---|---|---|
| Servidor | `https://pre.backend.climatetrade.com` | Especificación oficial; probado con nuestra clave el 2026-12-30 |
| Autenticación | `Authorization: Token <clave>` | Guía oficial |
| Clave | Secreto `treetokens-climatetrade-key-pre` en Secret Manager | Configuración de Treetokens |
| Proyecto | `774` | Correo de ClimateTrade |
| `integration_code` | `prueba` (obligatorio en nuestra cuenta) | Correo de ClimateTrade |
| `year` | `2019` (obligatorio; se admite de 2019 a 2022) | Correo de ClimateTrade |
| Precio | 4,40 USD por tonelada, más 15 % de comisión de plataforma | Correo de ClimateTrade y consulta del 2026-12-30 |
| Compras en kg | Permitidas: las compras usan saldo prepago de la integración | Guía oficial |
| Correo automático del certificado | Desactivado | Correo de ClimateTrade |
| Correo automático del recibo | **Activo** | Correo de ClimateTrade |

### 1.1 Compra: `POST /api/v1/offsets/`

```json
{
  "offsets": [
    {
      "co2_amount": 0.01,
      "project": 774,
      "year": 2019,
      "integration_code": "prueba",
      "extra_data": { "language": "es" }
    }
  ],
  "ticket_data": { "email": "<EMAIL_REDIRECT_TO>", "first_name": "…", "last_name": "…" }
}
```

- `co2_amount` va en **toneladas**: 10 kg = `0.01`.
- `ticket_data` y sus tres campos son obligatorios.
- Solo se envían campos documentados. Una referencia propia en `extra_data` se agregará si se comprueba que ClimateTrade la conserva (V2). Hasta entonces, una compra incierta se da por no hecha solo si la consulta muestra otras compras y ninguna es del mismo monto desde ese momento. En cualquier otro caso la revisa una persona. Una lista vacía no prueba nada: aún no se ha visto que las compras hechas por API aparezcan en ella.

| Respuesta | Uso |
|---|---|
| `201` | `id` → `climatetrade_tx_id`; `tx_hashes`; `certificate` → `certificate_url`; `total_amount` (con comisión e impuestos) → `climatetrade_cost_amount`; `currency_token` → divisa |
| `400` | Rechazo. `The selected project doesn't have enough available tCO2e` se registra como `CLIMATETRADE_INSUFFICIENT_BALANCE`; `Invalid project` es definitivo |

`currency_token` es un número. Su código de divisa se obtiene de `GET /api/v1/currency_tokens/{id}/`. Si esa consulta falla, la compra se registra igual, con `XXX` (sin divisa, según ISO 4217).

### 1.2 Consultas (solo lectura)

| Ruta | Para qué |
|---|---|
| `GET /api/v1/transactions/?integration_code=prueba&from_date=…&ordering=-created` | Comprobar compras inciertas y recuperar certificados. Devuelve `id`, `co2_amount`, `created`, `extra_data` y `certificate` |
| `GET /api/v1/projects/business/?integration_code=prueba` | Compra mínima (`kgco2_minimum_purchase`), precio y toneladas disponibles |

---

## 2. Por verificar

| ID | Pregunta | Cómo se comprueba | Si es desfavorable |
|---|---|---|---|
| **V2** | ¿`extra_data.reference` se conserva y aparece en `/transactions/`? | Compra de ensayo | Se compara por monto, fecha e integración; si queda duda, revisión humana |
| **V3** | El proyecto 774 declara una compra mínima de **1.000 kg**. ¿Aplica también a las compras por API con saldo prepago? La guía indica que el mínimo en toneladas es para compras directas | Compra de ensayo de 10 kg, o preguntar a ClimateTrade | STA decide entre subir los kg por bono o agrupar órdenes |
| **V4** | ¿Un `503` garantiza que no hubo compra? No está documentado | Preguntar a ClimateTrade | `503` pasa a tratarse como incierto |
| **V5** | ¿El enlace del certificado es público? | Compra de ensayo | Se descarga y se adjunta |
| **V7** | ¿A quién llega el correo del recibo? | Compra de ensayo | Se mantiene siempre el buzón de pruebas |
| **V8** | ¿Qué servidor se debe usar? La guía indica `pre.api.climatetrade.com`, que exige una *subscription key*; la especificación indica `pre.backend.climatetrade.com`, que acepta nuestra clave | Preguntar a ClimateTrade antes de producción | Cambiar `CLIMATETRADE_BASE_URL` y agregar la cabecera que indiquen |

Resueltos con la documentación: **V1** (campos y unidad) y **V6** (costo con comisión).

**Consulta del 2026-12-30** (solo lectura, autorizada por el responsable): el proyecto 774 está activo en la integración `prueba`, en Colombia, con 414.081 toneladas disponibles del año 2019. No se consultó el saldo prepago de la integración.

**Compras de ensayo del 2026-12-30** (10 kg salvo donde se indica, proyecto 774, año 2019, integración `prueba`):

| Hora (UTC) | Solicitud | Resultado |
|---|---|---|
| 14:09 | Con `extra_data.reference`, que no está documentado | `500` sin detalle |
| 14:30 | Solo campos documentados, igual que el [plugin oficial](https://wordpress.org/plugins/climatetrades-carbon-offset/) más `year` e `integration_code` | `500` sin detalle |
| 18:29 | Igual que la anterior, con **1.000 kg** en vez de 10 kg | `500` sin detalle |

Ninguna quedó registrada en `/transactions/` ni cambió las toneladas disponibles. V2, V3, V5 y V7 siguen abiertos.

**Lo que sí funciona**: la clave; el código `prueba`, la única integración de la cuenta con el proyecto 774 asignado; y `POST /api/v1/widget/calculate_offset_given_amount/`, que con 1 USD devuelve 0,21 t del proyecto 774. Ese cálculo, inferior a 1.000 kg, sugiere que el mínimo no aplica a esta vía, pero no lo confirma.

**Descartado como causa del `500`**: el mínimo de compra, porque con 1.000 kg falla igual; y la ruta, porque `/api/v1/offsets/` es la de la especificación y responde `200` a `OPTIONS`.

**Por revisar**: el saldo de CO₂ cargado en la integración `prueba`. No hay una consulta documentada para verlo; aparece en el panel de ClimateTrade, en *My Integrations* → *Projects*.

---

## 3. Puerto interno

El resto del worker depende solo de esta interfaz:

```ts
export interface CarbonOffsetProvider {
  purchase(request: PurchaseRequest): Promise<PurchaseResult>;
  /** Devuelve 'UNSUPPORTED' si no se puede identificar la compra con certeza (V2). Falla si no hay respuesta. */
  findPurchase(request: PurchaseRequest, requestedAt: Date): Promise<PurchaseLookupResult>;
  fetchCertificateUrl(txId: string): Promise<string | null>;
}

export interface PurchaseRequest {
  readonly reference: string;          // identificador de la compensación
  readonly projectId: number;          // 774
  readonly vintageYear: number | null; // 2019; nulo si el proyecto no vende por año
  readonly kgCo2: number;              // bonos × 10
  readonly certificateLanguage: 'es' | 'en';
  readonly customer: {
    readonly firstName: string;
    readonly lastName: string;
    readonly email: string;            // en preproducción, siempre EMAIL_REDIRECT_TO
  };
}

export type PurchaseResult =
  | { readonly kind: 'PURCHASED'; readonly purchase: PurchaseRecord }
  | { readonly kind: 'NOT_PURCHASED'; readonly retryable: boolean; readonly errorCode: string; readonly detail: string }
  | { readonly kind: 'UNKNOWN'; readonly errorCode: string; readonly detail: string };

export type PurchaseLookupResult =
  | { readonly kind: 'FOUND'; readonly purchase: PurchaseRecord }
  | { readonly kind: 'NOT_FOUND' }
  | { readonly kind: 'UNSUPPORTED' };

export interface PurchaseRecord {
  readonly txId: string;
  readonly txHashes: readonly string[];
  readonly certificateUrl: string | null;
  readonly costAmount: number;
  readonly costCurrency: string;
}
```

**Reglas del adaptador**

- Tiempo máximo por compra: 60 segundos.
- Clasifica los resultados según la tabla de [research.md, sec. 3](../research.md).
- Valida la respuesta con Zod. Una respuesta exitosa pero ilegible es `UNKNOWN`, nunca `NOT_PURCHASED`.
- Nunca registra la clave ni los datos del cliente.
- No reintenta por su cuenta ni sigue redirecciones.

**Simulador** (`MockClimateTradeAdapter`): produce a pedido compra correcta, caída, rechazo, saldo insuficiente, respuesta perdida después de comprar y certificado tardío. Cuenta las compras por referencia, para demostrar que no hay duplicados.
