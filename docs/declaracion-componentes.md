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
| Contrato de API | `docs/api-contract.md` |

## Herramientas de terceros (desarrollo, no forman parte del producto)
| Herramienta | Autor y licencia | Versión | Uso |
|---|---|---|---|
| Impeccable | pbakaus, Apache-2.0 | 4.13.8 (commit `8bffc9d`) | Skill de diseño en `.claude/skills/impeccable`. Engine sin descargar todavía. |
| Taste skill v2-experimental y v1 | Leonxlnx, MIT | commit `5e08c93` | Skills de diseño opt-in en `.claude/skills/design-taste-frontend-*`. |
| Playwright MCP | Microsoft | `@playwright/mcp@latest` | Capturas y revisión de consola. Config en `.mcp.json`. |

## APIs y servicios de terceros
| Servicio | Uso |
|---|---|
| API CoDi de pey (`api.pey.mx`) | Crear QR CoDi y recibir webhooks de pago. Documentación: `docs.pey.mx`. |
| MongoDB, Railway (u otro host) | Pendiente de decidir. |

## Fuentes tipográficas, librerías y paquetes
Pendiente: se llenará al elegir la pareja tipográfica y al crear cada app (nombre, licencia y para qué se instaló).

## Real contra ejemplo en Mise Admin
Pendiente de construir. Se declarará aquí página por página (`/platillos` e `/inventario` serán vista previa con datos de ejemplo).
