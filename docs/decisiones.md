# Decisiones

Una línea de contexto, la decisión y por qué. Lo más nuevo arriba.

## 2026-12-13 · Contrato aprobado (v0.2)
Víctor aprobó con 4 cambios, ya aplicados en `docs/api-contract.md`: (1) pago tardío con cuenta aún abierta y monto igual se acepta como pagado, solo es duplicado si la cuenta ya estaba pagada; (2) `/demo/reset` solo con admin o token; (3) límite de creación de QR (5/min por usuario, 30/h en total); (4) CORS con orígenes fijos, sin comodín. D1 = (c) (Esteban registra su CLABE hoy, se entrega con la cuenta de pruebas de pey; **esperando respuesta de Esteban**), D2 sí, D3 Railway primero con una sola key, D4 Socket.IO, D5 tope 5000 centavos siempre, D6 sí. También aprobó descargar el engine de Impeccable, dentro del proyecto y sin administrador.

**Consecuencia del tope de $50:** el menú de demostración tiene precios bajos (una cuenta típica de dos personas ≤ $50.00). Las cifras del prototipo de WhatsApp ($85 el taco) no se usan en el seed.

## 2026-12-13 · Bloque 1 (skills, repo, marca, contrato)

### Herramientas de diseño
- **Instalación manual de las skills.** `npx skills add …` falla: la CLI `skills@1.10.1` exige Node ≥ 22.20 y aquí hay Node 20.19. Se clonaron los repos en una carpeta temporal fuera del proyecto, se leyó cada `SKILL.md` y se copiaron a `.claude/skills/`. Mismo resultado que el comando, sin actualizar Node.
- **Impeccable** (`.claude/skills/impeccable`, v4.13.8, commit `8bffc9d`). Su launcher `scripts/impeccable` descarga un binario ("engine") de GitHub Releases la primera vez que corre. **No se ha ejecutado**: es una descarga ejecutable de un tercero y queda pendiente de aprobación explícita de Víctor. Sin el engine no corren `impeccable context`, `concept-seed` ni `font-fetch`.
- **Taste skill: no se instaló la 2.5.1.** El comando del prompt (`--skill "design-taste-frontend"`) hoy instala la 2.5.1, una reconstrucción para *sitios web de empresa*, que declara un hook `Stop` que ejecuta `scripts/gate.mjs` (69 KB, lanza procesos y borra carpetas) al terminar cada turno, y no tiene los diales del prompt. Se instalaron en su lugar `design-taste-frontend-v2-experimental` (la que describe el prompt) y `design-taste-frontend-v1` (el respaldo que nombra el prompt), de `Leonxlnx/taste-skill-classics` commit `5e08c93`: son un solo `SKILL.md` cada una, sin hooks ni scripts, y solo corren al invocarlas por nombre.
- **Aviso de la propia v2-experimental**: se declara para "landing pages, portfolios y rediseños, no dashboards, tablas de datos ni UI de producto multipaso". Se usará con cautela en el admin y en la tablet; en choque, manda Impeccable.
- **Regla de conflicto**: si Impeccable y Taste se contradicen, gana Impeccable y se anota aquí.
- **Diales de Taste** (se pasan al invocar la skill; no se editó su archivo): tablet → `DESIGN_VARIANCE` 5, `MOTION_INTENSITY` 8, `VISUAL_DENSITY` 5. Admin → `DESIGN_VARIANCE` 5, `MOTION_INTENSITY` 5, `VISUAL_DENSITY` 7.
- **Playwright MCP** registrado con alcance de proyecto (`.mcp.json`, no la configuración global del usuario). Queda **pendiente de aprobación** de Víctor al abrir Claude Code en esta carpeta.
- **Figma MCP**: omitido (no hay archivo de Figma).
- `PRODUCT.md` se escribió desde el brief sin la ronda de preguntas de `init`; datos inferidos marcados.

### Tipografía (pendiente)
La pareja la propone Impeccable, no se eligió a mano. `tokens.json → typography.families` está en `null` y los generadores emiten solo la pila de respaldo. El índice de fuentes de Impeccable es una tabla de formas de glifo y su lógica de selección vive en el engine. Se cierra cuando se apruebe la descarga del engine. Requisitos: gratuita, empaquetada en local, acentos y ñ, no Inter ni Roboto por defecto. Una para títulos con carácter y otra para cuerpo, números y tablas (cifras tabulares).

### Tokens
- **Fuente única**: `packages/brand/tokens.json`. `npm run build` en `packages/brand` genera `tokens.css` y `mise_tokens.dart`; `npm run check` falla si están desactualizados o si algún contraste declarado no llega al mínimo.
- **El naranja de marca no llega a AA como texto.** `#E8580A` sobre crema da 3.31:1 (mínimo 4.5 para texto normal). Consecuencias: la etiqueta del botón primario es **café** sobre naranja (4.61:1); crema sobre naranja solo en texto grande (≥24 px, o ≥18.66 px en negrita); el texto o enlace naranja usa `naranja_texto` `#BF4607` (4.71:1).
- **Se desvía de la tabla del prompt**: `naranja_rayas` (`#DC5008`) para el estado presionado da 4.11:1 con etiqueta café, así que el estado presionado usa `naranja_mosaico` (`#F2722C`). `naranja_rayas` queda solo para la textura.
- **Se agregó** `naranja_logo` (`#E55203`, viene en `paleta_mise.json` y es el color real de los mosaicos del logo) y colores derivados para texto secundario, bordes y estados (éxito, aviso, error, información), todos verificados.
- Los semánticos de estado se llaman `estado_*` porque `exito`, `aviso`, `error` e `info` ya existen en la paleta y producían variables CSS que se referenciaban a sí mismas; el generador ahora lo detecta.
- `mise_tokens.dart` pasa `dart format` (sintaxis válida); falta `dart analyze` completo cuando exista el proyecto Flutter.

### Logo
`packages/brand/logo_mise.svg`: ocho mosaicos, cada uno un `<path>` con id propio, marco aparte (`#marco`), sin fondo. Verificado en el navegador sobre el PNG: diferencias solo en bordes, de hasta ~2 px.

### pey (ver `docs/api-contract.md` §0)
- No hay claves test/live ni entorno de pruebas: se prueba en producción con $0.01.
- La cuenta bancaria nueva tarda 5 días hábiles en activarse: decisión **D1** abierta (bloqueante).
- Un QR no se puede cancelar y se puede pagar varias veces hasta expirar: se maneja como pago duplicado en la conciliación.
- Solo hay un webhook por API key: decisión **D3** abierta.

### Repositorio
Carpeta del proyecto: `C:\Users\Ensamble\Documents\mise`, git inicializado en `main`; el trabajo está en la rama `chore/brand-tokens-api-contract`. No se hicieron commits todavía.

## Pendientes con dueño
| Pendiente | Quién |
|---|---|
| Aprobar `docs/api-contract.md` y responder D1–D6 | Víctor |
| Aprobar descarga del engine de Impeccable (para elegir la tipografía) | Víctor |
| Aprobar el servidor Playwright MCP del proyecto | Víctor |
| Modelo de la impresora ESC/POS | Víctor |
| Cuenta bancaria CoDi activa y claves de pey | Esteban |
| Lineamientos de uso de la marca CoDi (Banxico / docs.pey.mx) antes de mostrar su logo | Víctor |
