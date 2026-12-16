# Despliegue en Railway

Cuatro servicios en un mismo proyecto de Railway, todos desde este repositorio (monorepo, un «Root Directory» por servicio):

| Servicio | Root Directory | Qué es | Configuración |
|---|---|---|---|
| `MongoDB` | — | Plantilla oficial de MongoDB de Railway | — |
| `api` | `apps/api` | NestJS: REST, Socket.IO y webhook de pey | `apps/api/railway.json` (salud `/api/v1/health`) |
| `admin` | `apps/admin` | Mise Admin (Next.js) | `apps/admin/railway.json` |
| `tablet-web` | — (se sube compilado) | Flutter Web, la demo pública de la tableta | `apps/tablet/deploy/` |

La APK de la tableta no se despliega: se instala en el dispositivo apuntando a la URL pública de `api` (`--dart-define=API_URL=…`).

## Variables

**`api`** (la API se niega a arrancar en producción sin `JWT_SECRET`, `MONGODB_URI`, `ADMIN_PASSWORD` y `CORS_ORIGINS`, con comodín en CORS o con `PEY_SIMULATE`):

| Variable | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `MONGODB_URI` | `${{MongoDB.MONGO_URL}}/mise?authSource=admin` (el servicio de la plantilla se llama `MongoDB`) |
| `JWT_SECRET` | aleatorio largo (48 hex) |
| `ADMIN_PASSWORD` | aleatorio; es la contraseña de `admin` en Mise Admin |
| `CORS_ORIGINS` | `https://${{admin.RAILWAY_PUBLIC_DOMAIN}},https://${{tablet-web.RAILWAY_PUBLIC_DOMAIN}}` (sin comodín) |
| `DEMO_MODE` | `true` (habilita `POST /auth/demo` y `/demo/reset`) |
| `DEMO_RESET_TOKEN` | aleatorio |
| `AGENT_TOKEN` | aleatorio; el mismo que usa el Print Agent de la laptop |
| `PEY_API_KEY` | **lo pones tú** en Railway (nunca en el repo ni en el chat) |
| `PEY_WEBHOOK_SECRET` | **lo pones tú**: el `whsec_…` que entrega pey |
| `PEY_BANK_ACCOUNT_ID` | si pey lo pide para la CLABE de Esteban |
| `PEY_MAX_AMOUNT_CENTS` | `10000` ($100 por QR; el código nunca permite más). **Si ya estaba en 5000 en Railway, cámbiala.** |

**`admin`**: `PORT=3001` (el script `start` de Next usa 3001 y Railway debe enviarle el tráfico ahí; sin esto el dominio da 502), `NEXT_PUBLIC_API_URL=https://${{api.RAILWAY_PUBLIC_DOMAIN}}` y `NEXT_PUBLIC_TABLET_URL=https://${{tablet-web.RAILWAY_PUBLIC_DOMAIN}}`. Son variables de *compilación*: si cambian, hay que volver a desplegar.

**`tablet-web`**: ninguna. La URL de la API se compila dentro del JS (`prepare.ps1`) y no es un secreto.

## Estado actual (15 dic 2026): desplegado
Proyecto `mise` en Railway, entorno `production`. Se subió con `railway up <carpeta> --path-as-root --service <servicio>` (código local, no desde GitHub).

| Servicio | URL |
|---|---|
| API | https://api-production-c815519e.up.railway.app (salud: `/api/v1/health`) |
| Mise Admin | https://admin-production-1fa97070.up.railway.app |
| Tableta web | https://tablet-web-production-cc7ccd0b.up.railway.app |

Verificado en lo desplegado: salud y siembra (15 platillos, 8 mesas); CORS solo para admin y tableta web; login demo; login del admin (clave mala → 401, correcta → 200; mesero → 403 en `/admin/*`); `/dev/pay` → 404; webhook sin secreto → 503; la tableta web entra como mesero y lista las 8 mesas; la pantalla de acceso del admin carga. **Pendiente:** `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` y registrar el webhook; hasta entonces el cobro responde 503.

La contraseña de `admin`, `DEMO_RESET_TOKEN` y `AGENT_TOKEN` se generaron al azar y viven solo en las variables de `api` (Railway → proyecto `mise` → `api` → Variables).

## Orden
1. Crear el proyecto y los servicios `mongodb` y `api` (con su dominio público). Sin las variables `PEY_*` la API arranca y todo funciona salvo el cobro, que responde `503 PEY_UNAVAILABLE` con un mensaje claro.
2. Compilar y subir la tableta web con la URL real de la API:
   ```powershell
   cd apps/tablet/deploy
   .\prepare.ps1 -ApiUrl https://<dominio-de-api>
   cd out; railway up --service tablet-web
   ```
3. Crear `admin` con sus variables.
4. Poner `CORS_ORIGINS` en `api` con los dominios de `admin` y `tablet-web` (la tableta web y el admin no funcionan hasta entonces: el navegador bloquea la API).
5. **Webhook de pey:** registrar `https://<dominio-de-api>/webhooks/pey` (sin `/api/v1`) y copiar el `whsec_…` a `PEY_WEBHOOK_SECRET`. Un solo webhook por API key (decisión D3).
6. Probar el cobro de punta a punta con pey real (tope $50) antes de grabar el video.

## Comprobado localmente (modo producción, sin pey)
- Sin variables obligatorias, sin `CORS_ORIGINS`, con `*` o con `PEY_SIMULATE=true`: no arranca, con el motivo.
- Con variables válidas: `/api/v1/health` responde `{"ok":true,"pey":{"configured":false,"simulated":false}}`; el login demo funciona; `POST /dev/pay/…` responde 404 aunque haya sesión.
- CORS solo devuelve `Access-Control-Allow-Origin` al origen listado.
- El cobro sin credenciales de pey devuelve `503 PEY_UNAVAILABLE` («El cobro con CoDi no está configurado en este servidor») y el webhook sin secreto responde 503: nada se simula.
- `prepare.ps1` compila Flutter Web (≈41 MB, con CanvasKit) con la URL dentro del JS.

**No comprobado:** el despliegue mismo (no hay CLI de Railway ni sesión en esta laptop), el `Caddyfile` en un contenedor (Docker no está encendido aquí) y el cobro real con pey.
