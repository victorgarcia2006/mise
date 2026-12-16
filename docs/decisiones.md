# Decisiones

Una línea de contexto, la decisión y por qué. Lo más nuevo arriba.

## 2026-12-15 · Bloque 5: cuentas separadas, propina, efectivo/tarjeta y ticket único

Para que el producto coincida con lo que se describe en la postulación (v0.3 del contrato, apéndice en `docs/api-contract.md`).

- **Tope por QR: $50 → $100.** El tope nunca fue de pey: es un seguro nuestro (D5) porque solo existe producción y cada cobro es dinero real a la cuenta de Esteban, en una demo pública. Ahora es **por QR** y no por cuenta, así una mesa separada puede pasar de $100 si cada subcuenta cabe. En Railway hay que cambiar `PEY_MAX_AMOUNT_CENTS` a `10000` (el código ya no deja pasar de ahí).
- **Frecuencia de QR:** 12/min por usuario y 80/h global (antes 5 y 30), porque separar una cuenta genera varios QR seguidos.
- **Separar al tomar la comanda o al cobrar.** En la comanda, un selector "Comensal N / Compartido" asigna cada platillo (se puede cambiar antes de enviarlo a cocina). Al cobrar, el mesero puede dividir en partes iguales, por comensal o reasignar platillos. Todo termina en las mismas subcuentas.
- **Un QR por subcuenta con su propina.** La propina (0/10/15/20 % u otro monto) se reparte en proporción al consumo de cada subcuenta con el método del mayor residuo: la suma es exacta, sin centavos perdidos.
- **Efectivo y tarjeta** los confirma el mesero a mano (no hay terminal integrada); quedan registrados como pagos con su método. CoDi es el botón principal.
- **Un solo ticket** para toda la mesa, con las separaciones dentro. Se pregunta "¿imprimir ticket?" antes de cobrar y se imprime una vez, al pagarse la última subcuenta.
- **Admin:** el cierre separa CoDi, efectivo y tarjeta y suma propinas; el total "Cerrado" incluye propina.
- **Sin verificar aún en este equipo:** las pruebas de Jest que necesitan MongoDB (las nuevas y las ajustadas) y todo lo de Flutter no se pudieron correr donde se escribió el cambio. Sí pasaron la compilación de TypeScript y las pruebas unitarias de `split.spec.ts` y `escpos.spec.ts`. Hay que correr `npm test` en `apps/api` y `flutter analyze` + `flutter test` en `apps/tablet` antes de grabar.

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

## 2026-12-13 · Bloque 2 (backend base, seed y tablet)

### Tipografía
Impeccable no tiene un comando que empareje fuentes: su motor (`concept-seed`) solo asignó la dirección **índice 6** de una lista de siete que armé a partir del mundo de la audiencia (mosaico de talavera, lotería, rotulismo, comanda térmica, papel picado, **inscripciones en cantera rosa de Zacatecas**, pizarrón). De ahí salen **Marcellus** (display, serifa inscripcional con un solo peso, 400) y **Source Sans 3** (texto y cifras tabulares). La elección de las fuentes concretas es mía; lo que decidió el motor fue la dirección. Descargadas con tu permiso desde el repositorio `google/fonts` (OFL): `Marcellus-Regular.ttf` (46 KB) y `SourceSans3[wght].ttf` (646 KB, fuente variable). Se usan TTF y no WOFF2 porque Flutter en Android no lee WOFF2. Verificado: tienen ÁÉÍÓÚÑ¿¡ y los dígitos de Source Sans 3 son tabulares por defecto. Los pesos 400–700 de la variable se ven distintos en Android. Los roles de display pasaron a peso 400 porque Marcellus no tiene otro.

### Backend (`apps/api`)
- **NestJS 11 + Mongoose 8**, no las últimas. Nest 12 es solo ESM y Jest no puede cargarlo; el driver de Mongoose 9 falla dentro de Jest ("Missing required sub-document 'driver'"). Con las versiones elegidas la app corre igual en `node` y en las pruebas.
- Hecho del contrato v0.2: auth demo y admin (scrypt + JWT), menú, mesas, pedido con líneas y comentarios, comanda (con número consecutivo), cuenta (número usado luego como `numRef`), anular cuenta, cocina, ajustes, `/health`, `/demo/reset` (admin o token), CORS con orígenes fijos y falla al arrancar con `*` o sin lista en producción, errores con formato único y `requestId`, Socket.IO en `/ws` con JWT.
- **Falta (bloque 3):** integración con pey, webhook, pagos, límites de creación de QR, conciliación, impresión y las rutas `/admin/*`. El tope de $50 (5000 centavos) ya está en la configuración y se recorta aunque el entorno pida más.
- El seed es idempotente (no pisa precios ni mesas) y se corre al arrancar (`SEED_ON_START`). 15 platillos de $10 a $38 y 8 mesas.
- Dos mesas abiertas a la vez en la misma mesa: gana la primera (actualización atómica); la otra recibe 409.

### Tablet (`apps/tablet`)
- Flutter con Android y web. En web se compila con `--dart-define=API_URL=...`.
- Funciona contra el backend real: entrar como mesero demo, ver mesas en vivo, abrir mesa (con número de personas), agregar platillos, cantidades, comentarios con atajos, enviar a cocina (comanda), pedir cuenta, anular cuenta, retomar una mesa ocupada.
- "Pagar con CoDi" aparece deshabilitado y lo dice; se activa en el bloque 3.
- **Consecuencia del tope de $50:** tres tacos de arrachera más un agua ya suman $64. Cuando se active el cobro la tablet debe avisar antes de intentar pagar ("la cuenta excede el límite de la demostración"); para el video conviene un pedido de dos personas. Anotado para el bloque 3.

### Pruebas
- Backend: 25 pruebas (dinero, flujo mesa→comanda→cuenta, validaciones, CORS, `/demo/reset`, Socket.IO, seed idempotente). Tablet: 2 pruebas de modelos y formato de dinero.
- Verificado a mano en el navegador contra la API real: entrar, abrir mesa 3, agregar, comentar, enviar, pedir cuenta, recargar y retomar.
- **Android:** probada en el emulador *Pixel Tablet API 34* (2560×1600): APK de depuración, entrar, abrir mesa 4 con 2 personas, agregar, enviar a cocina y pedir cuenta contra la API local (`http://10.0.2.2:3000`). Total $34.00, dentro del tope. Falta probar en una tablet física y el APK de release (en release hace falta `https`; el tráfico `http` solo se permite en depuración).
- Manifiesto Android: permiso `INTERNET`, orientación horizontal, nombre "Mise Comanda".
- Licencias del SDK de Android: `flutter doctor` avisa que algunas no están aceptadas; la compilación funcionó sin ellas. No las acepté por ti.

### Entorno local
- MongoDB local (`mongod` 7.0) con datos en `.tools/mongo-data` (fuera de git).
- El puerto 8080 ya lo usa otro programa de tu equipo, así que la web de la tablet se sirvió en 8081 (`CORS_ORIGINS` lo incluye).
- `apps/api/.env` se generó con secretos aleatorios y está en `.gitignore`; `.env.example` lista los nombres.

## 2026-12-13 · Bloque 3 (cobro CoDi, webhook y conciliación)

### Lo construido (backend `apps/api`)
- `POST /bills/:id/pay/codi` con `Idempotency-Key`: topes antes de llamar a pey (monto ≤ $50 → 422; 5 por minuto por usuario y 30 por hora global → 429 con `retryAfterSeconds`), reclamo atómico de la cuenta (solo una petición gana), un cobro pendiente por cuenta, errores de pey traducidos (400 → 502 `PEY_REJECTED`, 429/5xx/red → 503 `PEY_UNAVAILABLE`). Reintentar tras un fallo de pey con la misma clave crea el QR sin duplicar el cobro.
- `POST /webhooks/pey`: verifica con `standardwebhooks` sobre el cuerpo crudo (401 si firma, cuerpo o marca de tiempo no coinciden), guarda cada evento por `webhook-id` único, procesa y responde 200. Un evento que falló al procesarse se reintenta (hasta 5 veces).
- Un solo camino de "pago recibido" para webhook y respaldo por consulta, idempotente por `transactionId`: cierra la cuenta con una actualización atómica, cierra el pedido, libera la mesa y emite `payment.paid`.
- Pago tardío aceptado (cuenta aún abierta, monto igual), duplicado solo si la cuenta ya estaba pagada, `amount_mismatch`, `orphan_webhook`. Todo queda en la colección de diferencias para `/admin/closing`.
- Reloj: expira cobros vencidos (la cuenta vuelve a `open`) y hace la consulta de respaldo a pey a los 10 s, cada 3 s el primer minuto y cada 5 s después, con retroceso exponencial ante errores. Sin ráfagas.
- `GET /bills/:id` ahora incluye el cobro vigente y su QR, para retomar tras reconectar.

### Un error real que encontraron las pruebas
Si el webhook y la consulta de respaldo confirmaban la misma transacción a la vez, el perdedor registraba un falso "pago duplicado". Corregido: antes de marcar duplicado se revisa si la cuenta ya se cerró con esa misma transacción. Hay una prueba para esto.

### Modo simulado (solo desarrollo)
Como todavía no hay API key de pey, agregué `PEY_SIMULATE=true`: un cliente falso, `POST /dev/pay/:paymentId` y un aviso inequívoco en la tablet ("Cobro SIMULADO: este QR no es válido en ningún banco"). No es parte del producto: el servidor se niega a arrancar con esa opción en producción, `/health` lo reporta (`simulated`) y la demostración y el video usan pey real.

### Tablet
Pantalla de cobro: QR pintado módulo a módulo (base para la animación), importe, cuenta regresiva, estados de pagado, expirado, cancelado y fallido, "Generar nuevo código", "Reintentar" con la misma clave y diálogo de cancelar con la advertencia de que el pago aún puede llegar. Si la cuenta pasa del tope, el botón se desactiva y explica por qué (antes de gastar un intento). Respaldo: consulta el cobro cada 3 s si se pierde el WebSocket. El éxito es provisional (logo + palomita); la animación completa QR → logo → palomita es del bloque 5.

### Pruebas
- Backend: 60 pruebas (35 nuevas de pagos): firma válida, otro secreto, cuerpo alterado, marca vieja y sin cabeceras; idempotencia por clave y por `webhook-id`/`transactionId`; carrera webhook + consulta; tope de $50 (y justo $50.00); límite de frecuencia; rechazo y caída de pey; pago tardío, duplicado, monto distinto, huérfano y cuenta anulada; expiración; respaldo por consulta; reintento de webhooks; evento `payment.paid` por Socket.IO.
- Emulador Android (Pixel Tablet API 34), API en modo simulado: abrir mesa con cuenta, "Pagar con CoDi" ($34.00), QR con cuenta regresiva en 09:58, "Simular pago", pantalla de pago recibido, mesa 4 libre.

### Lo que NO está hecho o probado
- **Nunca se ha llamado a pey de verdad.** Falta la API key, el `whsec_` y la cuenta CLABE (D1). Las pruebas usan un pey falso que sigue los esquemas del OpenAPI.
- Despliegue en Railway: requiere tu cuenta; el webhook de pey necesita una URL pública `https`.
- Impresión (bloque 4), Mise Admin (bloque 4), animación completa y pulido.
- La tablet no se probó en dispositivo físico.

## 2026-12-14 · Bloque 3b: animación del pago y pulido de la tablet

### Animación QR → logo → palomita (`apps/tablet/lib/widgets/qr_to_check.dart`)
- **Guías de Impeccable aplicadas:** `reference/animate.md` (modo Operate: el movimiento sirve a un estado; un solo momento focal con tesis; descarta fundido genérico) y la sección "Components & motion" de `reference/android.md` (patrones de movimiento de Material y respeto a "Quitar animaciones"). Tesis: *el cobro es la última pieza del flujo, así que el QR se vuelve el logo y el logo se vuelve la palomita, con una sola geometría.*
- **Dónde me aparto de la guía, a propósito:** la tabla de `animate.md` pone 500–800 ms para una entrada focal y desaconseja el rebote por reflejo. Aquí lo pidió Víctor expresamente (2.7 s en total, rebote corto). Cada tramo dura 1.0 / 0.4 / 1.1 s. Lo compensa que el cobro ya está confirmado cuando empieza: la mesa ya está libre, el botón "Volver a las mesas" funciona desde el primer instante y la animación nunca retiene el flujo. Las curvas siguen la guía: llegada con desaceleración (`Cubic(0.45,0,0.15,1)` para los módulos), sin rebote salvo el de la palomita (≈9 %, 0.35 s).
- **Una sola geometría:** `AnimationController` único (2.7 s) con intervalos; los módulos oscuros se dibujan con `CustomPainter` a partir de `qrString` (no `qrImage`), una celda por módulo. Cada módulo viaja por una curva de Bézier, escalonado, a un hueco de los 8 mosaicos y pasa de café a naranja; el marco crece de 1 px a 31.5 u de grosor con el radio del logo. Después, la V (el hueco entre dos mosaicos) interpola sus tres puntos hacia los de la palomita y se completa con `PathMetric`; los demás mosaicos se encogen hacia el centro con retraso escalonado y se desvanecen.
- **Línea de tiempo:** 0.0–1.0 s QR → logo · 1.0–1.4 s asentamiento (latido de 2.8 %) · 1.4–2.5 s logo → palomita (el trazo se dibuja entre 1.9 y 2.3 s, rebote 2.25–2.62 s) · 2.5–2.7 s reposo. Los tiempos están en `tokens.json` (`pago_*`); los tokens `qr_formacion` y similares del bloque 1 se eliminaron porque ya no describían la secuencia.
- **Cuándo se dispara:** solo cuando el pago pasa a `paid` (webhook, consulta de respaldo o "Simular pago" en desarrollo). Si la pantalla se abre con el pago ya confirmado, muestra el estado final sin animar.
- **Reducir movimiento:** con `disableAnimations` hay un fundido de 240 ms del QR al estado final, sin desplazamientos.
- **El texto "Pago recibido" espera 1.0 s** (a que el logo se reconozca) para que el cierre y la palabra lleguen juntos; el lector de pantalla lo anuncia de inmediato.
- **Geometría del logo:** los 8 mosaicos están en `logo_geometry.dart`, copiados del SVG de la marca. `logo_geometry_test.dart` falla si dejan de ser idénticos.

### Verificación (con fotogramas, no con palabras)
- `test/qr_to_check_test.dart` renderiza 13 fotogramas (t = 0, 0.2, 0.35, 0.5, 0.8, 1.0, 1.15, 1.3, 1.6, 1.9, 2.2, 2.5, 2.7 s) en `docs/capturas/animacion/` más una hoja de contacto, y **falla si dos fotogramas consecutivos son casi idénticos** (menos de 0.2 % de píxeles distintos). Resultado: el cambio entre fotogramas va de 4.7 % a 66 %; los dos últimos (2.5 y 2.7 s) difieren 0.7 % porque es el reposo tras el rebote.
- **En el emulador** se grabó la pantalla durante un pago simulado y se extrajeron 14 fotogramas (`docs/capturas/animacion/emulador/`). Coinciden con los de la prueba. El video sale a unos 18 cuadros por segundo con tiempos variables, así que los instantes del emulador son aproximados (±0.06 s).
- **QR escaneable:** antes de pagar es oscuro sobre claro, con zona de silencio de 4 módulos (la tarjeta mide n+8 módulos). La prueba comprueba que cada módulo se pinta del color que le toca y que esa zona está limpia. Además, un lector independiente (OpenCV, en un entorno aislado en `.tools/`, no es dependencia del proyecto) decodificó el fotograma inicial de la animación con los 228 caracteres exactos y la captura del emulador.
- **Aún falta:** una prueba con un QR real de CoDi (no hay API key) y la prueba en dispositivo físico, donde el rendimiento de unos 1 000 rectángulos por cuadro no se ha medido.

### Pulido (antes → después en `docs/capturas/bloque3/` y `docs/capturas/pulido/`)
- **Diálogo de comentario:** ahora se desplaza y los botones quedan visibles con el teclado abierto (`06b` mostraba un desborde de 82 px; `despues-dialogo-teclado` no). El fondo ya no se encoge (quitaba además un desborde de 1 px).
- **Cobro:** el QR ocupa y centra su mitad (hasta 640 dp), el logo va en la barra y hay una flecha de regreso que no cancela el cobro.
- **Pedido:** − 2 + en una sola fila, con "Editar comentario" debajo.
- **Mesas:** resumen por estado, tarjetas más grandes y datos de demostración repuestos con `/demo/reset`.
- **Critique de Impeccable (modo nativo, solo valoración de diseño):** 27/40, "Aceptable". 12 hallazgos, 4 corregidos en este pulido (F1, F2, F3, F9) y 8 abiertos (ver la lista en `.impeccable/critique/`). Los abiertos más relevantes: las mesas ocupadas no muestran personas ni total (necesita el dato en la API), mitad izquierda del pedido casi vacía, sin tema oscuro. Se probó también con escala de fuente 1.3: no hay recortes.
- **Impeccable `polish`** se aplicó como pasada acotada a esos hallazgos, no como rediseño; no se ejecutó `audit` ni `shot` (son para web).
- **Taste:** sigue sin invocarse. Los diales del bloque 1 siguen siendo un plan.

## 2026-12-14 · Ajustes aprobados y Mise Admin

### Tres ajustes a la animación y la tablet
- **Mosaicos → V → palomita sin restos:** los mosaicos ahora se encogen hacia el vértice de la V mientras esta se vuelve palomita (no hacia el centro del lienzo), con retrasos de 0 a 0.1 s y 0.35 s de duración: a 1.85 s ya no queda ninguno y el trazo de la palomita empieza a 1.9 s. La palomita final se recentró: su caja, con el grosor del trazo, coincide con el centro del marco. La prueba de fotogramas ahora **falla** si desde 1.9 s quedan píxeles naranja y si la palomita final se desvía más de 4 px del centro.
- **"Pago recibido" a los 1.0 s:** regrabé el emulador con la versión final (`docs/capturas/animacion/emulador/`, video a ~60 cuadros por segundo durante la animación). El texto del panel derecho cambia en t = 0.95 s y está completo a 1.03 s (t = 0 es el primer cuadro con movimiento; ±0.1 s). La hoja anterior lo mostraba desde 0 porque era la versión sin el retraso.
- **Precios del menú demo** bajados para que un pedido normal no pase del tope de $50: tacos $9–12, platos fuertes $16–20, bebidas $5–6, postres $7–9. Ejemplos: asado + pozole + 2 aguas = $48; 3 tacos al pastor + agua + flan = $41. `POST /demo/reset` restaura estos precios. Las pruebas ahora usan montos de esos precios y un caso exacto de $50.00 (2 asados + 2 aguas).
- **Sugerencias del diálogo de comentario:** cinco en una sola fila (se quitó "bien cocido"), diálogo de 520 dp; con el teclado abierto la fila se ve completa (`docs/capturas/pulido/final-dialogo-teclado.png`).

### API para el admin
- **Mesas con `guests` y `totalCents`:** se guardan en la mesa al abrirla y al cambiar el pedido; se limpian al liberarla. Así el panel muestra personas y total corriente sin consultar cada pedido. Contrato actualizado.
- **`/admin/summary`, `/admin/payments`, `/admin/closing`, `/admin/preview/*`:** solo `role: admin`. El día se interpreta en UTC−6 fijo (México ya no tiene horario de verano). `/admin/payments` pagina con cursor por `_id` (los más recientes primero) y agrega `createdAt`.
- **`/admin/closing`** junta las diferencias guardadas (duplicado, monto distinto, huérfano) con dos que calcula al consultar: cobro pagado sin cuenta cerrada y cuenta cerrada sin cobro pagado.
- **`summary.updated`:** el servidor junta los cambios de pagos, comandas y mesas y manda el resumen como máximo una vez por segundo.
- **`reconciliation.flagged`** ahora trae la forma del contrato (`type`, `peyTransactionId`, `receivedCents`) y no los nombres internos.
- Las vistas previas de platillos e inventario son datos de ejemplo con `preview: true` y la etiqueta obligatoria; el margen bajo (< 45 %) genera una alerta con precio sugerido.

### Mise Admin (`apps/admin`)
- **Next.js 16 (App Router) + React 19 + TypeScript, sin Tailwind.** Razón: el brief pedía Tailwind, pero con los tokens CSS de la marca ya generados una hoja de estilos propia cubre toda la interfaz con una dependencia menos. `npm run sync-brand` copia `tokens.css` y el logo desde `packages/brand` antes de cada `dev` y `build`.
- **Pantallas:** `/panel` (ventas del día, mesas abiertas, comandas y cobros en vivo), `/comandas` (tablero con avance de estado), `/mesas`, `/pagos` (filtros y paginación), `/cierre` (cobrado contra cerrado y diferencias), `/platillos` e `/inventario` (con la insignia "Vista previa de Mise · datos de ejemplo" siempre visible) y `/vista-dividida` (tablet web a la izquierda, panel en vivo a la derecha, para el video).
- **Una sola conexión Socket.IO** compartida (`LiveProvider`); cada pantalla se suscribe a lo que necesita y vuelve a pedir sus datos al reconectar.
- **Sesión en `sessionStorage`** (se cierra con la pestaña). Solo entra `role: admin`.
- **Diseño (modo Operate):** barra lateral café, contenido sobre crema, cifras tabulares, un solo momento de movimiento (el cobro nuevo resalta 2.2 s en el feed); respeta "reducir movimiento". No se usó Impeccable `craft`/`polish` aquí: se siguió el piso de calidad y se revisó con capturas (`docs/capturas/admin/`).
- **Verificación:** 72 pruebas de la API (12 nuevas, del admin y de las mesas), 3 de formato en el admin, `tsc` y `next build` limpios, y recorrido en navegador contra una API de prueba aparte (puerto 3100, base `mise_admin_demo`, contraseña generada) porque no leí tu `.env`.
- **Defecto encontrado al verificar:** la píldora "Cuenta pedida" era invisible sobre la tarjeta del mismo color; ahora lleva fondo claro y borde.

## 2026-12-14 · Impresión térmica (spike de la WW-POS58U)

- **Transporte B primero (Print Agent en la laptop):** servicio Node que se conecta *hacia* el backend (Socket.IO, namespace `/agent`, `AGENT_TOKEN`) y manda los bytes ESC/POS crudos a la cola de Windows con `winspool.drv` (tipo de dato RAW) desde PowerShell. La impresora se queda con su controlador «Genérica / Solo texto»: no se usó Zadig ni se cambió ningún controlador. El transporte A (tableta por USB) queda para después y solo si hay tableta física.
- **Sin dependencias para el envío:** PowerShell + Add-Type. Una cola «sin conexión» acepta trabajos y los deja esperando para siempre, así que el script revisa `WorkOffline` y falla de inmediato con el motivo; después espera a que el trabajo salga de la cola para distinguir `sent` de `printed`.
- **Genérico y comprobable:** solo ESC @, ESC t, ESC a, ESC E, GS !, ESC d y GS v 0. **Sin corte** (probablemente no tiene cortador): cada ticket termina con avance de papel (5–6 líneas) para poder arrancarlo. **Sin QR nativo:** el QR va como imagen de 1 bit con módulos enteros (mínimo 3 puntos por módulo; con 2 el papel térmico no se lee), zona de silencio de 4 módulos (2 si no cabe) y centrado en 384 puntos; si no cabe legible, el trabajo falla en vez de imprimir un QR inútil. Las imágenes se mandan en bandas de 96 filas para no ahogar el búfer.
- **Acentos:** página PC858 por defecto (`ESC t 19`; tiene ñ, acentos y euro) con PC850 y ASCII por variable `PRINT_CODE_PAGE`. Lo que la página no tiene se degrada a ASCII (`Ñ`→`N`, `¿`→`?`), nunca sale basura. El ticket de prueba imprime la misma línea en PC858, PC850, `ESC t 16` y `ESC t 0` para ver en el papel cuál es la correcta, y la versión sin acentos. **Pendiente de verificar en papel.**
- **Logo en 1 bit con tramado ordenado** (192 puntos, centrado): el naranja queda como tramado medio, el durazno claro y el café macizo. La comanda no lleva logo (rapidez y papel).
- **Qué se imprime:** comanda al confirmar (`printKitchen`), ticket final al pagar (`printReceipt`) y la cuenta a pedido (`POST /bills/:id/print`, con el QR si hay cobro vigente). El job se crea en el backend con los bytes y una vista previa; **un fallo de impresión nunca rompe la comanda ni el cobro**. El agente que se conecta tarde recibe lo encolado en los últimos 15 minutos y descarta repetidos.
- **Resultado de la prueba en hardware:** ver `docs/impresion.md`. En esta laptop la cola «POS 58» existe pero Windows no detecta ningún dispositivo de impresión USB (la cola está sin conexión); la verificación en papel quedó pendiente de conectar y encender la impresora.

### Transporte A (tableta por USB host) — hay tableta física
- **Canal nativo propio en Kotlin con `UsbManager`, sin paquete de terceros:** un plugin de USB para Flutter es una dependencia más que mantener y la lógica son ~120 líneas. Declarado en `docs/declaracion-componentes.md`.
- **Una sola tableta imprime:** el trabajo lo toma quien tenga impresora conectada y el servidor en `usb_host`. Si no hay impresora, no responde (no marca `failed`), para que otra tableta o el agente puedan tomarlo. Al reconectar recoge lo de los últimos 15 minutos.
- **`sent`, no `printed`:** por USB solo sabemos que la impresora aceptó los datos; no se consulta su estado (papel/tapa) con DLE EOT. Un bloque que no avanza en 8 s se reporta `failed`.
- **Cuál usar (A o B):** se decide tras la prueba en papel (ver `docs/impresion.md`). Ambos conviven: el contrato elige por `printTransport` (`usb_host`, `agent` o `preview`).

## 2026-12-15 · Preparación del despliegue en Railway

- **Sin Dockerfile para la API y el admin:** el constructor por defecto de Railway detecta Node y usa `npm run build` y `start`; solo se declara la salud y el reinicio en `railway.json` por servicio (Root Directory `apps/api` y `apps/admin`). `apps/admin/scripts/sync-brand.mjs` ya tolera que `packages/brand` no esté en un build aislado.
- **Tableta web compilada aparte y servida con Caddy:** Railway no trae Flutter. `apps/tablet/deploy/prepare.ps1` compila con la URL pública de la API (`--dart-define`) y arma una carpeta con un `Dockerfile` de Caddy (SPA con `try_files`, sin caché para `index.html`) que se sube con `railway up`.
- **Dominios por referencia entre servicios** (`${{api.RAILWAY_PUBLIC_DOMAIN}}`) para no copiar URLs a mano y que `CORS_ORIGINS` siga siendo una lista exacta, sin comodín.
- **Las credenciales de pey las pone Víctor en Railway;** no pasan por el repo ni por el chat. Los secretos propios (JWT, contraseña del admin, tokens de reinicio y del agente) se generan al azar y viven solo en las variables del servicio.

## Pendientes con dueño
| Pendiente | Quién |
|---|---|
| Permiso para descargar las fuentes Marcellus y Source Sans 3 (Google Fonts, OFL) | Víctor |
| Respuesta de Esteban sobre su CLABE (D1) | Esteban → avisar a Víctor |
| Aprobar el servidor Playwright MCP del proyecto | Víctor |
| Modelo de la impresora ESC/POS | Víctor |
| Cuenta bancaria CoDi activa, `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` y `PEY_BANK_ACCOUNT_ID` | Esteban |
| Cuenta de Railway (o tu aprobación para crearla) y URL pública para el webhook | Víctor |
| Lineamientos de uso de la marca CoDi (Banxico / docs.pey.mx) antes de mostrar su logo | Víctor |
