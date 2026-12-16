# Mise Comanda: contrato de API (v0.2, APROBADO por Víctor el 13 de diciembre de 2026)

> **Estado: aprobado con 4 cambios** (pago tardío, `/demo/reset`, límite de creación de QR, CORS fijo) y decisiones D1–D6 resueltas (§8).
> Es el acuerdo entre `apps/api`, `apps/tablet` y `apps/admin`. Lo que no esté aquí no se implementa; lo que cambie se cambia aquí primero.

Convenciones: identificadores y JSON en inglés, textos de interfaz en español. Los `TODO(decisión)` son preguntas para Víctor.

---

## 0. Lo que dice la documentación de pey (leída el 13 de diciembre de 2026)

Fuentes: `https://docs.pey.mx/openapi.json` (versión de la API `2026-10-20`) y las páginas de webhooks y tutoriales de `docs.pey.mx`. Esto **corrige varias suposiciones del prompt v2**:

| # | Hecho documentado | Consecuencia para Mise |
|---|---|---|
| 1 | Solo existe producción: `https://api.pey.mx`. No hay claves test/live. pey recomienda probar en producción con montos como $0.01 MXN. "Pronto" habrá entorno de pruebas. | Una sola API key. Todo cobro de prueba es real. Un flag `PEY_MAX_AMOUNT_CENTS` en el backend evita cobrar más de lo debido durante el desarrollo. |
| 2 | Registrar una cuenta bancaria CoDi **tarda 5 días hábiles** con Banxico. Mientras tanto, la guía publica una cuenta de pruebas de pey que se activa al instante; los pagos a ella **no se devuelven**. | **Riesgo de calendario**: hoy es domingo 13, y 5 días hábiles desde el lunes 14 llegan al viernes 18. Si la CLABE de Esteban no se registró ya, no estará `ACTIVE` el 15. Ver decisión D1. |
| 3 | `POST /codi/qr` devuelve `id` (IDC de Banxico), `qrString` y, opcional, `qrImage`. **No hay endpoint para cancelar un QR.** | No podemos invalidar un QR. Ver §4.4 (pagos duplicados). |
| 4 | Un QR (con o sin monto) **se puede pagar más de una vez** hasta que expira. Cada pago manda su propio webhook con `transactionId` distinto. | La cuenta se cierra con el primer pago; los siguientes se registran como duplicados para conciliar (§4.4). |
| 5 | `expiration` en segundos: `0` = sin expiración; si se manda, mínimo **360** (6 min). | Usamos 600 s por defecto. No se puede un QR de menos de 6 minutos. |
| 6 | Un solo evento para QR: `codi.qr.payment_received`. **No hay evento de "escaneado" ni de "expirado".** | La tablet nunca muestra "escaneado". La expiración la calcula nuestro backend con su propio reloj. |
| 7 | Webhooks firmados con **Standard Webhooks** (`webhook-id`, `webhook-timestamp`, `webhook-signature`, secreto `whsec_…`). `webhook-id` es la clave de idempotencia. | Verificación en el backend con la librería oficial `standardwebhooks`, sobre el cuerpo **crudo**. |
| 8 | **Una API key tiene un solo webhook** (una sola URL). | Desarrollo local y producción no pueden compartir key sin cambiar la URL. Ver D3. |
| 9 | No se documentan política de reintentos de webhooks ni límites de peticiones (solo el código `429`). | El respaldo por consulta es obligatorio y debe tolerar `429` con retroceso. |
| 10 | Respaldo de consulta: `GET /transaction/codi/qr/{idc}` lista las transacciones del QR (`status`: `PENDING` o `PAID`), 20 por página con `nextToken`. | Es lo que usa el respaldo (§4.3). |
| 11 | pey ofrece logotipos oficiales descargables en `docs.pey.mx/brand-assets` ("descárgalos en lugar de recrearlos") sin reglas de uso escritas. | No se usa marca pey ni CoDi hasta revisar lineamientos de Banxico. Mientras, el botón dice "Pagar con CoDi" en texto. |
| 12 | Ni la documentación ni el changelog de pey mencionan las nuevas reglas nacionales de CoDi del 14 de diciembre. | Reportar cualquier cambio de comportamiento el lunes. |

**TODO(verificar con el primer cobro real de $0.01):** que `codiQrId` del webhook sea idéntico al `id` que devolvió `POST /codi/qr`; que `metadata` enviada vuelva en `metadata.externalMetadata`; si aparece una transacción `PENDING` al escanear.

---

## 1. Reglas generales

- **Base**: `https://<api-publica>/api/v1`. JSON UTF-8. El webhook de pey cuelga de `/webhooks/pey` (sin `/api/v1`).
- **Dinero**: enteros en **centavos MXN** (`priceCents`, `totalCents`). Hacia pey se convierte a pesos con dos decimales: `amount = Number((cents / 100).toFixed(2))`. Nunca se hacen cuentas con decimales flotantes.
- **Fechas**: ISO 8601 UTC (`2026-12-14T18:30:00.000Z`). pey manda segundos Unix (`datePaid`); el backend los convierte.
- **IDs**: cadenas (ObjectId de Mongo) salvo los de pey, que se guardan tal cual (`peyQrId`, `peyTransactionId`).
- **Auth**: `Authorization: Bearer <jwt>`. El demo público entra con `POST /auth/demo` (sin contraseña). Las credenciales de pey y el secreto del webhook viven **solo** en variables de entorno del backend.
- **Errores**: HTTP adecuado y cuerpo
  ```json
  { "error": { "code": "BILL_NOT_PAYABLE", "message": "La cuenta ya está pagada.", "requestId": "…" } }
  ```
  Códigos: `VALIDATION_ERROR` 400, `UNAUTHORIZED` 401, `NOT_FOUND` 404, `TABLE_ALREADY_OPEN` 409, `ORDER_NOT_OPEN` 409, `LINE_ALREADY_SENT` 409, `BILL_NOT_PAYABLE` 409, `PAYMENT_IN_PROGRESS` 409, `AMOUNT_OVER_LIMIT` 422, `PEY_REJECTED` 502 (incluye `peyType`: `INVALID_REQUEST`, `INVALID_AMOUNT`, `INVALID_PARAMETER`, `INVALID_STATE`, `PEY_CONSISTENCY_ERROR`), `PEY_UNAVAILABLE` 503 (pey 429/500/503, reintentable), `PRINTER_UNAVAILABLE` 503, `FORBIDDEN` 403, `RATE_LIMITED` 429 (con `retryAfterSeconds`).
- **CORS con orígenes fijos**: el backend solo acepta los orígenes listados en `CORS_ORIGINS` (lista separada por comas, **sin comodín `*`**), tanto en REST como en Socket.IO. Aplican a la demo web de Flutter y al admin; la app Android nativa no manda `Origin`. `/webhooks/pey` no usa CORS. Un origen fuera de la lista recibe error de CORS y el arranque falla si `CORS_ORIGINS` está vacío en producción.
- **Idempotencia**: `POST /bills/:id/pay/codi` exige cabecera `Idempotency-Key` (UUID generado por la tablet). Misma clave = misma respuesta, sin crear otro QR.
- **Tiempo real**: Socket.IO (§6). Tras reconectar, el cliente vuelve a pedir el estado por REST; los eventos no se reenvían.

---

## 2. Modelo de dominio

```ts
type Cents = number;            // entero, MXN
type Iso = string;

interface MenuCategory { id: string; name: string; sort: number }
interface MenuItem { id: string; categoryId: string; name: string; description?: string; priceCents: Cents; available: boolean }

interface Table {
  id: string; number: number; seats: number;
  status: 'free' | 'occupied' | 'billing' | 'paying';   // derivado de su cuenta/pedido abiertos
  openOrderId?: string; openBillId?: string;
  openedAt?: Iso;
  guests?: number;                                       // personas en la mesa; solo si no está libre
  totalCents?: Cents;                                    // total corriente del pedido/cuenta; solo si no está libre
}

interface OrderLine {
  id: string; menuItemId: string; name: string;          // name y precio se copian al agregar
  unitPriceCents: Cents; quantity: number;
  comment?: string;                                      // máx. 140 caracteres
  state: 'draft' | 'sent';                               // draft = aún no enviada a cocina
  ticketId?: string;
}
interface Order {
  id: string; tableId: string; status: 'open' | 'closed';
  lines: OrderLine[]; subtotalCents: Cents; guests?: number;
  openedAt: Iso; closedAt?: Iso;
}

interface KitchenTicket {                                // una "comanda" = un envío a cocina
  id: string; number: number; orderId: string; tableNumber: number;
  status: 'pending' | 'preparing' | 'ready';            // por preparar / en preparación / lista
  lines: { name: string; quantity: number; comment?: string }[];
  createdAt: Iso; updatedAt: Iso;
}

interface BillLine { name: string; quantity: number; unitPriceCents: Cents; totalCents: Cents; comment?: string }
interface Bill {
  id: string; number: number;                            // número consecutivo (sirve de numRef en pey)
  orderId: string; tableId: string; tableNumber: number;
  lines: BillLine[]; totalCents: Cents;                  // los precios ya incluyen IVA
  status: 'open' | 'paying' | 'paid' | 'void';
  currentPaymentId?: string; paidAt?: Iso;
}

interface Payment {
  id: string; billId: string; method: 'codi_qr'; amountCents: Cents;
  status: 'creating' | 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
  peyQrId?: string;                                      // IDC de Banxico (`id` de POST /codi/qr)
  peyTransactionId?: string;                             // se llena con el webhook
  numRef: string; expiresAt?: Iso; paidAt?: Iso;
  paidLate?: boolean;                                    // true si llegó el pago cuando el cobro ya estaba expired/cancelled
  idempotencyKey: string; failureReason?: string;
  duplicates: { peyTransactionId: string; amountCents: Cents; paidAt: Iso }[];   // pagos extra al mismo QR
}

interface PrintJob {
  id: string; kind: 'kitchen_ticket' | 'receipt'; ticketId?: string; billId?: string;
  status: 'queued' | 'sent' | 'printed' | 'failed'; error?: string;
  escposBase64: string;                                  // bytes ESC/POS listos para la impresora
  preview: { lines: { text: string; align: 'left' | 'center' | 'right'; bold?: boolean; size?: 1 | 2 }[] };
  createdAt: Iso;
}

interface Settings { printKitchen: boolean; printReceipt: boolean; printTransport: 'usb_host' | 'agent' | 'preview' }
```

**Máquina de estados del cobro**

```
POST /bills/:id/pay/codi
   └─> creating ─(pey 201)─> pending ─(webhook o respaldo: PAID)─> paid        [Bill: paying → paid, Table → free]
                    │            ├─(reloj: llega expiresAt sin pago)──> expired   [Bill: paying → open]
                    │            └─(POST /payments/:id/cancel)────────> cancelled [Bill: paying → open]
                    └─(pey rechaza o no responde)──────────────────────> failed    [Bill: paying → open]
```

**Pago tardío** (cambio aprobado): si el webhook o el respaldo traen un pago de un cobro que ya estaba `expired` o `cancelled`, y **la cuenta aún no está pagada** (`open` o `paying`) y el monto es igual, se **acepta como pagado**: `Payment → paid` con `paidLate: true`, `Bill → paid`, mesa libre. Si en ese momento la cuenta tenía otro cobro `pending` (un QR nuevo), ese cobro pasa a `cancelled` y, si luego también recibe un pago, este sí es duplicado. Solo es **duplicado** un pago que llega cuando la cuenta **ya estaba pagada**.

Una cuenta tiene como máximo **un** pago `creating`/`pending` a la vez (`PAYMENT_IN_PROGRESS`). Mientras está en `paying`, la cuenta no se puede editar. Mientras tanto la cuenta puede volver a `open` (cobro expirado o cancelado) y editarse; un pago tardío cuyo monto ya no coincide con el total nuevo se registra como `amount_mismatch` y **no** cierra la cuenta.

---

## 3. Endpoints REST (`/api/v1`)

### Auth
| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `POST /auth/demo` | – | `200 { token, user: { id, name, role: 'waiter' } }` (modo demo público) |
| `POST /auth/login` | `{ username, password }` | `200 { token, user }` |

### Menú, mesas y ajustes
| Método y ruta | Respuesta |
|---|---|
| `GET /menu` | `{ categories: (MenuCategory & { items: MenuItem[] })[] }` |
| `GET /tables` | `Table[]` (8 mesas en el seed) |
| `GET /settings` · `PATCH /settings` | `Settings` |

### Pedido
| Método y ruta | Cuerpo | Respuesta / reglas |
|---|---|---|
| `POST /tables/:id/open` | `{ guests?: number }` | `201 Order`. `409 TABLE_ALREADY_OPEN` si ya hay pedido. |
| `GET /orders/:id` | – | `Order` |
| `POST /orders/:id/lines` | `{ menuItemId, quantity (1–99), comment? }` | `201 Order` con la línea en `draft`. |
| `PATCH /orders/:id/lines/:lineId` | `{ quantity?, comment? }` | `Order`. Solo líneas `draft` (`409 LINE_ALREADY_SENT`). |
| `DELETE /orders/:id/lines/:lineId` | – | `Order`. Solo líneas `draft`. |
| `POST /orders/:id/confirm` | – | `201 { ticket: KitchenTicket, printJobs: PrintJob[] }`. Pasa las líneas `draft` a `sent`, crea la comanda y, si `printKitchen`, un `PrintJob`. `409 ORDER_NOT_OPEN` si no hay líneas por enviar. |
| `POST /orders/:id/bill` | – | `201 Bill`. Congela el pedido (`status: closed` al pagar). Si ya hay cuenta `open`, la devuelve. |

### Cuenta y pago CoDi
| Método y ruta | Cuerpo | Respuesta / reglas |
|---|---|---|
| `GET /bills/:id` | – | `Bill` (con `payment?` resumido) |
| `POST /bills/:id/pay/codi` | cabecera `Idempotency-Key` | `201 CodiPaymentResponse` (abajo). Errores: `BILL_NOT_PAYABLE`, `PAYMENT_IN_PROGRESS`, `AMOUNT_OVER_LIMIT`, `PEY_REJECTED`, `PEY_UNAVAILABLE`. |
| `GET /payments/:id` | – | `Payment` (la tablet lo consulta si pierde el WebSocket) |
| `POST /payments/:id/cancel` | – | `Payment` en `cancelled`. **El QR sigue vivo en pey hasta expirar** (§4.4). |

```ts
interface CodiPaymentResponse {
  payment: Payment;                // status 'pending'
  qr: {
    qrString: string;              // la tablet dibuja el QR a partir de esto (no se pide qrImage a pey)
    expiresAt: Iso;                // ahora + 600 s; mínimo permitido por pey: 360 s
    amountCents: Cents;
    concept: string;               // lo que verá el pagador, ≤40 caracteres
  };
}
```

### Cocina
| Método y ruta | Respuesta |
|---|---|
| `GET /kitchen/tickets?status=pending,preparing,ready` | `KitchenTicket[]` |
| `PATCH /kitchen/tickets/:id` `{ status }` | `KitchenTicket` (solo avanza: pending → preparing → ready) |

### Impresión
| Método y ruta | Descripción |
|---|---|
| `GET /print-jobs?status=` · `GET /print-jobs/:id` | Lista / detalle (con `escposBase64` y `preview`). |
| `POST /print-jobs/:id/ack` `{ status: 'sent'\|'printed'\|'failed', error? }` | La tablet (USB host) o el Print Agent reportan el resultado. |
| `POST /print-jobs/:id/reprint` | Crea un nuevo `PrintJob` con el mismo contenido. |
| `POST /bills/:id/print` | `201 PrintJob` (`kind: 'receipt'`). Imprime la cuenta: con el QR de cobro como imagen si hay un cobro CoDi vigente, como comprobante «PAGADO» si ya se pagó, o simple si no hay cobro. `404 NOT_FOUND`. |
| `POST /print-jobs/test` | `201 PrintJob`. Ticket de prueba (ancho, estilos, acentos en varias páginas de códigos, logo y QR) para verificar la impresora. |

El `ack` solo avanza (`queued → sent → printed`; `failed` no sobrescribe un `printed`). `sent` = el spooler/la tableta lo aceptó; `printed` = salió de la cola de impresión. La comanda sale con `printKitchen`, el ticket final con `printReceipt`; un fallo al generarlos nunca tumba la comanda ni el cobro (se registra en el log).

### Admin (datos reales)
Solo `role: 'admin'` (`403 FORBIDDEN` para el mesero demo).

| Método y ruta | Respuesta |
|---|---|
| `GET /admin/summary?date=YYYY-MM-DD` | `{ date, codiSalesCents, paymentsCount, openTables, kitchenTickets: { pending, preparing, ready }, avgTicketCents }` (la fecha se interpreta en `America/Mexico_City`) |
| `GET /admin/payments?from=&to=&status=&cursor=&limit=` | `{ items: (Payment & { tableNumber, billNumber, createdAt })[], nextCursor: string \| null }`. `from`/`to` aceptan `AAAA-MM-DD` (día de CDMX) o fecha-hora ISO; `status` acepta varios separados por coma; `limit` 1–100 (50 por defecto). Del más reciente al más antiguo. |
| `GET /admin/closing?date=` | `{ date, codiPaidCents, closedBillsCents, differences: Difference[] }` |

```ts
interface Difference {
  type: 'paid_without_closed_bill' | 'closed_bill_without_payment' | 'amount_mismatch' | 'duplicate_payment' | 'orphan_webhook';
  billId?: string; paymentId?: string; peyTransactionId?: string; expectedCents?: Cents; receivedCents?: Cents; note: string;
}
```

### Admin (vista previa, datos de ejemplo)
Todas las respuestas incluyen `"preview": true` y `"label": "Vista previa de Mise · datos de ejemplo"`; la interfaz muestra la insignia siempre.

| Método y ruta | Respuesta |
|---|---|
| `GET /admin/preview/dishes` | `{ preview, label, items: { name, priceCents, costCents, marginCents, marginPct, alert?: { text, suggestedPriceCents } }[] }` |
| `GET /admin/preview/inventory` | `{ preview, label, items: { name, unit, stock, minStock, status: 'ok'\|'low'\|'out' }[] }` |

### Sistema
| Método y ruta | Descripción |
|---|---|
| `GET /health` | `{ ok, pey: { configured: boolean } }` (nunca expone claves) |
| `POST /demo/reset` | Reinicia mesas y pedidos del seed. Exige `DEMO_MODE=true` **y** una de dos: JWT con `role: 'admin'`, o cabecera `X-Demo-Reset-Token` igual a `DEMO_RESET_TOKEN` (comparación en tiempo constante). El mesero demo público **no** puede llamarlo (`403 FORBIDDEN`). Nunca borra cobros ni eventos de webhook. |
| `POST /webhooks/pey` | Webhook de pey (§4.2). Fuera de `/api/v1`, sin JWT. |

---

## 4. Integración con pey

### 4.1 Crear el cobro (`POST /bills/:id/pay/codi`)

El backend llama a `POST https://api.pey.mx/codi/qr` con `Authorization: Bearer <PEY_API_KEY>`:

| Campo pey | Valor |
|---|---|
| `amount` | `totalCents / 100` (siempre > 0; **nunca 0**, que dejaría al pagador escribir el monto) |
| `concept` | `Mise Mesa {n} Cuenta {número}`, truncado a 40 caracteres |
| `expiration` | `600` (pey exige ≥ 360) |
| `numRef` | número de cuenta, solo dígitos, 1–7 (`^[0-9]{1,7}$`) |
| `generateImage` | `false` (más rápido; el QR se dibuja en la tablet desde `qrString`) |
| `bankAccountId` | `PEY_BANK_ACCOUNT_ID` si está definido; si no, la cuenta ligada a la API key |
| `metadata` | `{ billId, paymentId, tableNumber }` (escalares ≤ 500 caracteres) |

**Límites antes de llamar a pey** (cambio aprobado): (a) tope de monto: `totalCents ≤ PEY_MAX_AMOUNT_CENTS` (**5000**, es decir $50.00, **siempre**, también en la demo pública; el cliente no puede cambiarlo) o `422 AMOUNT_OVER_LIMIT`; (b) límite de creación de QR: máximo **5 por minuto por usuario** y **30 por hora en total** (valores en `QR_RATE_LIMIT_PER_MIN` y `QR_RATE_LIMIT_PER_HOUR`), más máximo 1 cobro `pending` por cuenta; excedido → `429 RATE_LIMITED`. Un reintento con la misma `Idempotency-Key` devuelve el cobro existente y **no** cuenta contra el límite. (c) Nunca se llama a pey sin pasar (a) y (b).

Guardar `id` → `Payment.peyQrId`. Si pey responde 400 → `PEY_REJECTED` (con su `error.type`); 429/500/503 o red caída → `PEY_UNAVAILABLE` (la tablet ofrece reintentar con la misma `Idempotency-Key`).

### 4.2 Webhook `POST /webhooks/pey`

1. Leer el cuerpo **crudo** (sin parsear antes de verificar).
2. Verificar con `standardwebhooks` usando `PEY_WEBHOOK_SECRET` y las cabeceras `webhook-id`, `webhook-timestamp`, `webhook-signature`. Firma inválida o marca de tiempo fuera de tolerancia → `401` (no se procesa).
3. Guardar el evento (colección `WebhookEvent`, índice único en `webhook-id`) y **responder `200` de inmediato**; procesar después.
4. Si el `webhook-id` o el `transactionId` ya existen → no hacer nada (idempotente).
5. Para `type: "codi.qr.payment_received"`: buscar el `Payment` por `codiQrId` = `peyQrId` (respaldo: `numRef` + `metadata.externalMetadata.paymentId`).
   - **Encontrado y `pending`**: comparar `amount` (convertido a centavos) con `amountCents`. Si coincide → `paid`, `Bill → paid`, `Table → free`, imprimir ticket final si `printReceipt`, emitir `payment.paid`. Si no coincide → se registra `amount_mismatch` y la cuenta **no** se cierra.
   - **Encontrado, cobro `expired` o `cancelled`, cuenta aún `open`/`paying` y monto igual** (pago tardío): se acepta como pagado (`paidLate: true`), igual que arriba.
   - **Encontrado, cobro `expired`/`cancelled`, cuenta aún abierta pero monto distinto**: `amount_mismatch`, no se cierra.
   - **Encontrado y la cuenta ya estaba `paid`** (por este u otro cobro): agregar a `duplicates` y levantar `duplicate_payment` para `/admin/closing`. Nunca se reabre la cuenta.
   - **Cuenta `void`**: `orphan_webhook` con nota.
   - **No encontrado**: guardar como `orphan_webhook` y responder 200.
6. Cualquier otro `type` (`bank.account.updated`, link de pago): guardar y responder 200, sin efecto en cuentas.

### 4.3 Respaldo por consulta

Si el webhook no llega: tras 10 s desde la creación, el backend consulta `GET /transaction/codi/qr/{peyQrId}` cada 3 s durante el primer minuto y cada 5 s después, hasta `expiresAt + 15 s`. Un item con `status: "PAID"` se procesa igual que el webhook (misma lógica, misma idempotencia por `transactionId`). Ante `429`, retroceso exponencial (máx. 30 s). **Sin ráfagas ni pruebas de estrés** contra pey.

### 4.4 Lo que no se puede cancelar

pey no ofrece cancelar un QR. Por eso:
- Al reintentar tras `expired`/`cancelled` se crea **otro** QR; el anterior puede seguir vivo hasta 6–10 min.
- Si alguien paga un QR viejo y la cuenta **sigue abierta con el mismo monto**, el pago se acepta (pago tardío, §2). Si la cuenta **ya estaba pagada**, aparece en `/admin/closing` como `duplicate_payment` para devolverlo a mano. Nunca se reabre una cuenta ya cerrada.
- El texto de la tablet al cancelar lo dice: "Si el cliente ya escaneó, el pago aún puede llegar".

### 4.5 Variables de entorno del backend (solo nombres)

`PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `PEY_BASE_URL` (por defecto `https://api.pey.mx`), `PEY_BANK_ACCOUNT_ID` (opcional), `PEY_MAX_AMOUNT_CENTS` (**5000**, sin excepciones), `QR_RATE_LIMIT_PER_MIN` (5), `QR_RATE_LIMIT_PER_HOUR` (30), `CORS_ORIGINS`, `MONGODB_URI`, `JWT_SECRET`, `PUBLIC_BASE_URL`, `DEMO_MODE`, `DEMO_RESET_TOKEN`, `ADMIN_USERNAME`/`ADMIN_PASSWORD` (seed del usuario admin). Se entrega un `.env.example` sin valores.

---

## 5. Impresión

- Los `PrintJob` los crea el backend (`confirm` → comanda; pago confirmado → ticket final). Contienen los bytes ESC/POS y una `preview` para la demo web.
- **Transporte A (Android USB host)**: la tablet recibe `print.job.created` (solo actúa si `printTransport = 'usb_host'` y tiene una impresora USB conectada; si no, no responde y el trabajo sigue `queued`), envía `escposBase64` a la impresora y llama `POST /print-jobs/:id/ack` con `sent` (o `failed` + `error`). Al iniciar sesión pide `GET /print-jobs?status=queued` para recoger lo pendiente.
- **Transporte B (Print Agent)**: servicio Node en la laptop; se conecta **hacia el backend** por Socket.IO en el namespace `/agent` con `AGENT_TOKEN`. Recibe `print.job` `{ job }` (también los `queued`/`failed` de los últimos 15 min al conectarse) y responde `print.ack` `{ jobId, status, error? }` con acuse `{ ok }`. Sin `AGENT_TOKEN` en el backend, el namespace rechaza a todos. Solo recibe trabajos si `printTransport = 'agent'`. Los tickets son de 58 mm (384 puntos, 32 columnas), sin corte (avance de papel), con la página de códigos `PRINT_CODE_PAGE` (PC858 por defecto; `ASCII` quita los acentos) y el logo y el QR como imágenes de 1 bit. La decisión A o B se toma tras la prueba de la impresora real y se anota en `docs/decisiones.md`.
- En Flutter Web (demo pública) el transporte es `preview`: se muestra el ticket en pantalla y el job queda `printed` por simulación local, sin imprimir.

---

## 6. WebSocket (Socket.IO)

- Conexión a `<api-publica>/` namespace `/ws`, con `auth: { token }`. El servidor mete al cliente en la sala `restaurant`.
- Sobre de cada evento: `{ at: Iso, data: … }`.

| Evento (servidor → cliente) | `data` | Lo usa |
|---|---|---|
| `table.updated` | `Table` | tablet, admin `/mesas` |
| `order.updated` | `Order` | tablet |
| `ticket.created` / `ticket.updated` | `KitchenTicket` | admin `/comandas` |
| `bill.updated` | `Bill` | tablet |
| `payment.updated` | `Payment` (transiciones `pending → expired/failed/cancelled`) | tablet, admin `/pagos` |
| `payment.paid` | `{ payment: Payment, bill: Bill, table: Table, tableNumber: number }` | tablet (dispara la animación), admin feed |
| `print.job.created` / `print.job.updated` | `PrintJob` | tablet (USB host), admin |
| `summary.updated` | resumen de `/admin/summary` (con tope de 1 por segundo) | admin `/panel` |
| `reconciliation.flagged` | `Difference` | admin `/cierre` |

El cliente no envía eventos de negocio; todo cambio va por REST. Solo `ping`/`pong` del transporte.

---

## 7. Qué ve cada pantalla (para repartir el trabajo)

- **Tablet**: `/auth/demo` → `GET /menu`, `GET /tables` → `open` → líneas → `confirm` → `bill` → `pay/codi` → escucha `payment.paid`. Estados de pago visibles: espera con cuenta regresiva a `expiresAt`, expirado, error de red, impresora desconectada.
- **Admin**: `/panel` (`/admin/summary` + feed `payment.paid`), `/comandas` (`/kitchen/tickets`), `/mesas` (`/tables`), `/pagos` (`/admin/payments`), `/cierre` (`/admin/closing`); vistas previas con insignia: `/platillos`, `/inventario`.

---

## 8. Decisiones (resueltas por Víctor el 13 de diciembre de 2026)

- **D1**: opción **(c)**: Esteban registra su CLABE hoy y se entrega con la cuenta de pruebas de pey (solo $0.01; esos pagos no se devuelven). Si Esteban responde que el registro avanzó o ya está `ACTIVE`, se cambia `PEY_BANK_ACCOUNT_ID`. Pendiente: la respuesta de Esteban.
- **D2**: sí. Precios con IVA incluido. **Actualizado el 15-dic (v0.3): la propina sí existe**, se suma al monto del cobro y se reparte entre las subcuentas (ver apéndice v0.3).
- **D3**: desplegar primero en Railway, **una sola API key**, un solo ambiente. El webhook de la key apunta al backend desplegado.
- **D4**: Socket.IO (`socket_io_client` en Flutter).
- **D5**: tope por QR `PEY_MAX_AMOUNT_CENTS` (**subido de 5000 a 10000 el 15-dic**, $100 por código) **siempre**, también en la demo pública y en el video. Consecuencia: los precios del menú de demostración son bajos para que una cuenta típica no pase de $50.00.
- **D6**: sí. `/auth/demo` sin contraseña para el mesero; el admin con usuario fijo documentado en `docs/instrucciones-de-prueba.md`.

**Fuera de este contrato (no se implementa en esta fase)**: notificación push CoDi (`POST /codi/pn`), links de pago, registro de cuentas bancarias por API, pago con tarjeta.

---

## Apéndice v0.3 (15 dic 2026): cuentas separadas, propina y método de pago

**Tope:** el máximo de **cada QR** es 10000 centavos ($100.00), siempre (antes 5000). Es por cobro, no por cuenta: una cuenta separada puede sumar más de $100 si cada subcuenta cabe. Límites de frecuencia por defecto: 12 QR por minuto por usuario y 80 por hora en total (al separar una cuenta se generan varios QR seguidos).

**Modelo.** `OrderLine.diner` y `BillLine.diner` (1..50, `null` = compartido). `Bill` suma `tipCents`, `tipPercent`, `printTicket` (`true`/`false`/sin valor), `parts[]` y, en los DTO, `grandTotalCents = totalCents + tipCents`. `totalCents` sigue siendo el consumo sin propina. Subcuenta (`BillPart`): `{ id, label, diner?, items[], subtotalCents, tipCents, totalCents, status: open|paying|paid, method?: codi|cash|card, paymentId?, paidAt? }`. Toda cuenta tiene al menos una subcuenta ("Cuenta completa", sin propina) en cuanto se cobra. `Payment` suma `partId` y `method` ahora es `codi_qr | cash | card`.

**Endpoints nuevos**
| Endpoint | Cuerpo | Respuesta |
|---|---|---|
| `POST /orders/:id/lines` y `PATCH /orders/:id/lines/:lineId` | suman `diner?: 1..50` (en PATCH, `null` = compartido) | `Order` |
| `POST /bills/:id/checkout` | `{ mode: 'none'\|'equal'\|'diners', n?: 2..12, tipPercent?: 0..100, tipCents?: int, printTicket?: bool, assignments?: [{ lineIndex, diner\|null }] }` | `Bill` con `parts`. `409 PAYMENT_IN_PROGRESS` si alguna subcuenta ya tiene cobro en curso o pagado. `422` si `diners` sin ningún platillo asignado, o si la propina supera el consumo. Se puede repetir hasta entonces. |
| `POST /bills/:id/parts/:partId/pay/codi` | cabecera `Idempotency-Key` | igual que `/bills/:id/pay/codi` (que sigue existiendo y solo sirve con una subcuenta) |
| `POST /bills/:id/parts/:partId/pay/manual` | `{ method: 'cash'\|'card' }` | `201 { payment, bill }`. No llama a pey. `409` si esa subcuenta tiene un QR en curso (cancélalo primero). |
| `GET /bills/:id` | – | `Bill` + `payment` + `payments[]` (el último cobro de cada subcuenta, con su QR si está pendiente) |

**Reparto.** `equal`: el consumo se reparte en `n` partes que difieren a lo más en un centavo. `diners`: cada comensal paga lo suyo; lo compartido (`diner = null`) se divide a partes iguales entre los comensales con platillos. La **propina** (`tipPercent` sobre el consumo, o `tipCents` fijo) se reparte en proporción al consumo de cada subcuenta con el método del mayor residuo, así que la suma es exacta. El monto de cada QR es `subtotal + propina` de su subcuenta.

**Cierre.** La cuenta pasa a `paid`, el pedido se cierra y la mesa se libera solo cuando **todas** las subcuentas están pagadas. `payment.paid` (Socket.IO) trae `partId` y `billPaid`. Mientras falten, la cuenta vuelve a `open` (o `paying` si queda algún QR vivo).

**Ticket.** Uno solo para toda la mesa, con las subcuentas dentro (cada una con sus platillos, propina, método y referencia CoDi). Se imprime una vez, cuando se paga la última subcuenta, si el ajuste general `printReceipt` está activo y la respuesta a "¿ticket impreso?" (`printTicket`) no fue "no".

**numRef.** Cuenta de una sola subcuenta: `número de cuenta`. Cuenta separada: `número × 100 + índice` (1-based).
