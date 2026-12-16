# Declaración de componentes previos y de terceros

Lo que no esté aquí se presume construido durante el hackatón. Se actualiza en cada bloque.

## Previo al hackatón (hecho por el equipo)
| Qué | Dónde | Nota |
|---|---|---|
| Logo de Mise, paleta, portada y prototipo de pantallas de WhatsApp | `docs/brand/` | Salieron del proyecto final "Mise" (3 de diciembre de 2026) para Formulación y Evaluación de Proyectos Informáticos, UPIIZ-IPN. |
| Código del POS de Crazy Copy | – | **Ninguno reutilizado hasta la fecha.** Si se reutiliza algo, se lista aquí con archivo y alcance. |

## Hecho durante el hackatón
| Qué | Dónde |
|---|---|
| Vectorización del logo a SVG | `packages/brand/logo_mise.svg` |
| Tokens de marca y su generador | `packages/brand/` |
| Backend NestJS: auth, menú, mesas, pedidos, comandas, cuentas, Socket.IO, seed y `/demo/reset` | `apps/api/` |
| Tablet del mesero (Flutter): mesas, pedido con comentarios, comanda, cuenta | `apps/tablet/` |
| Contrato de API | `docs/api-contract.md` |

## Herramientas de terceros (desarrollo, no forman parte del producto)
| Herramienta | Autor y licencia | Versión | Uso |
|---|---|---|---|
| Impeccable | pbakaus, Apache-2.0 | 4.13.8 (commit `8bffc9d`) | Skill de diseño en `.claude/skills/impeccable`. Engine v0.1.42 descargado a `.tools/` (no se versiona); SHA-256 `1f8e4e52…c16a1` verificado contra `engine-checksums.txt`. Telemetría desactivada. |
| Taste skill v2-experimental y v1 | Leonxlnx, MIT | commit `5e08c93` | Skills de diseño opt-in en `.claude/skills/design-taste-frontend-*`. |
| Playwright MCP | Microsoft | `@playwright/mcp@latest` | Capturas y revisión de consola. Config en `.mcp.json`. |

## APIs y servicios de terceros
| Servicio | Uso |
|---|---|
| API CoDi de pey (`api.pey.mx`) | Crear QR CoDi y recibir webhooks de pago. Documentación: `docs.pey.mx`. |
| MongoDB | Base de datos. En desarrollo: `mongod` 7.0 local. Producción: pendiente (decisión D3: Railway). |

## Fuentes tipográficas, librerías y paquetes
**Tipografía:** Marcellus (display) y Source Sans 3 (texto y cifras), ambas SIL Open Font License, de Google Fonts (repo `google/fonts`). Archivos y licencias en `apps/tablet/assets/fonts/`.

**`apps/api`** (npm, todos de código abierto; se listan solo los directos):
| Paquete | Para qué |
|---|---|
| `@nestjs/common`, `core`, `platform-express`, `platform-socket.io`, `websockets` (11.x) | Framework del backend y tiempo real. Se usa la 11 y no la 12 porque la 12 es solo ESM y no corre bajo Jest (ver `docs/decisiones.md`). |
| `@nestjs/mongoose` 11, `mongoose` 8.x | Acceso a MongoDB. Mongoose 8 y no 9 porque el driver de la 9 falla dentro de Jest. |
| `@nestjs/jwt` 11 | Sesión por token. |
| `class-validator`, `class-transformer` | Validación de cuerpos de petición. |
| `socket.io` 4 | Eventos en vivo. |
| `dotenv` | Variables de entorno (las credenciales viven solo ahí). |
| `standardwebhooks` 1.4 (MIT, del estándar Standard Webhooks) | Verificar la firma de los webhooks de pey sobre el cuerpo crudo. No se escribió una verificación propia. |
| Desarrollo: `jest`, `ts-jest`, `supertest`, `socket.io-client`, `typescript`, `@nestjs/cli`, `@nestjs/testing` | Compilar y probar. |

**`apps/tablet`** (pub.dev):
| Paquete | Para qué |
|---|---|
| `http` | Llamadas REST. |
| `socket_io_client` | Eventos en vivo del servidor. |
| `intl` | Formato de moneda MXN. |
| `flutter_svg` | Mostrar el logo SVG de la marca. |
| `qr` 4.0 (MIT, Dart puro) | Calcular los módulos del QR; la tablet los pinta ella misma (necesario para la animación QR → logo). |
| `mise_brand` (local, `packages/brand`) | Tokens y logo de Mise. |

**`apps/api` — impresión:** `qrcode-generator` 1.5 (MIT, Kazuhiko Arase): calcula la matriz del QR del cobro, que se imprime como imagen de 1 bit. Los comandos ESC/POS (`src/print/escpos.ts`) los escribimos nosotros a partir del conjunto de comandos estándar de impresoras térmicas (ESC @, ESC t, ESC a, ESC E, GS !, ESC d, GS v 0); el logo de 1 bit (`src/print/logo.ts`) se generó a partir de `packages/brand/logo_mise.svg`.

**`apps/tablet` — impresión por USB:** sin paquetes nuevos. `UsbPrinter.kt` usa la API estándar de Android `android.hardware.usb` (UsbManager); `lib/printing.dart` usa el `MethodChannel` de Flutter.

**`apps/print-agent`** (npm): `socket.io-client` 4 (MIT), para conectarse al backend. El envío a la cola de Windows usa la API del sistema `winspool.drv` desde PowerShell (sin paquetes).

**`apps/admin`** (npm, todos de código abierto; se listan solo los directos):
| Paquete | Para qué |
|---|---|
| `next` 16 (MIT), `react` y `react-dom` 19 (MIT) | Aplicación web del administrador (App Router). |
| `socket.io-client` 4 (MIT) | Recibir en vivo los cobros, comandas y mesas del backend. |
| Desarrollo: `typescript` 5, `@types/react`, `@types/node` | Tipos y compilación. |

No se usa Tailwind: los tokens de `packages/brand/tokens.css` (copiados con `npm run sync-brand`) bastan para esta interfaz y evitan una dependencia más. Las fuentes Marcellus y Source Sans 3 y sus licencias OFL se copiaron de la tablet a `apps/admin/public/fonts/`.

## Herramientas de verificación (no son dependencias del proyecto)
- **OpenCV (`opencv-python-headless`)**, Apache-2.0, en un entorno virtual aislado en `.tools/venv-qr/` (no se versiona). Solo decodifica el QR de las capturas y extrae fotogramas de la grabación del emulador, para comprobar con un lector independiente que el QR es escaneable.

## Cuentas separadas, propina y método de pago
Construido durante el hackatón (15 de diciembre): `apps/api/src/split.ts` (reparto exacto de la cuenta y la propina), subcuentas y cobros por subcuenta en `apps/api/src/payments.ts`, pantallas de cobro en `apps/tablet/lib/screens/checkout_screen.dart`. Sin paquetes nuevos. Efectivo y tarjeta son confirmaciones manuales del mesero: no hay integración con terminal de tarjeta.

## Real contra simulado en el cobro
- **Real (código del proyecto):** creación del QR, firma y webhook, idempotencia, expiración, pago tardío, conciliación, respaldo por consulta.
- **Aún no ejercitado contra pey de verdad:** falta la API key. Las pruebas usan un cliente de pey falso que imita los esquemas de la especificación OpenAPI de pey (2026-10-20).
- **Modo simulado (`PEY_SIMULATE=true`):** solo desarrollo. El QR que muestra no es válido en ningún banco, la tablet lo rotula como "Cobro SIMULADO" y el servidor no arranca con esa opción en producción. **No se usa en la demostración ni en el video.**

## Real contra ejemplo en Mise Admin
Pendiente de construir. Se declarará aquí página por página (`/platillos` e `/inventario` serán vista previa con datos de ejemplo).
