# Mise

> **Landing del proyecto:** https://victorgarcia2006.github.io/mise/ · **Demo:** https://tablet-web-production-cc7ccd0b.up.railway.app · **Video:** https://www.youtube.com/watch?v=Yz0seyA1ZMA
>
> Equipo Hackchis: Lesli Suzeth Hernández Luévanos, Luis Fernando Escobedo Hernández, Víctor Alfredo García Calvillo, Esteban Josué Guerrero Saucedo y Citlali García Espinoza.

Agente de inteligencia artificial para restaurantes pequeños. Este repositorio contiene **Mise Comanda** (tablet del mesero con cobro CoDi) y **Mise Admin** (el restaurante por dentro), para el Hackatón México 2026.

## Estructura

```
apps/api           NestJS + MongoDB            (REST, Socket.IO, cobro CoDi, /admin/*)
apps/tablet        Flutter, Android + Web      (mesero, pedido, cobro con animación)
apps/admin         Next.js (App Router)        (panel, comandas, mesas, pagos, cierre, pantalla dividida)
apps/print-agent   solo si hace falta          (pendiente)
packages/brand     logo SVG y tokens           (listo)
docs/              contrato de API, decisiones, declaración de componentes, assets de marca
```

## Marca

```powershell
cd packages/brand
npm run build    # regenera tokens.css y mise_tokens.dart desde tokens.json y verifica contrastes
npm run check    # falla si algo está desactualizado
```

## Documentos clave
- [Contrato de API](docs/api-contract.md) (borrador, espera aprobación)
- [Decisiones](docs/decisiones.md)
- [Declaración de componentes](docs/declaracion-componentes.md)
- [PRODUCT.md](PRODUCT.md)

Las credenciales de pey viven solo en variables de entorno del backend; nunca en el repositorio ni en el cliente.


## Correr en local
Requisitos: Node 20.19+, MongoDB 7 corriendo en `127.0.0.1:27017`, Flutter.

```powershell
cd apps/api; copy .env.example .env   # rellena JWT_SECRET y ADMIN_PASSWORD
npm install; npm run build; npm start # API en http://localhost:3000/api/v1
npm test                              # pruebas (usa la base mise_test)

cd ../tablet
flutter run -d chrome --web-port 8080 --dart-define=API_URL=http://localhost:3000
```

### Mise Admin
```powershell
cd apps/admin
npm install
npm run dev        # http://localhost:3001  (usa NEXT_PUBLIC_API_URL, por defecto http://localhost:3000)
npm test           # formato de dinero y fechas
npm run typecheck; npm run build
```
Entra con el usuario `admin` y la `ADMIN_PASSWORD` del `.env` de la API. La API debe incluir `http://localhost:3001` en `CORS_ORIGINS`. `/vista-dividida` pone la tablet web (`NEXT_PUBLIC_TABLET_URL`, por defecto `http://localhost:8081`) junto al panel en vivo.

### Impresora térmica (WW-POS58U, 58 mm)
Guía y resultados de la prueba en [`docs/impresion.md`](docs/impresion.md). Resumen:
```powershell
cd apps/api; npm run build
node dist/print/cli.js test --out ../../.tools/print        # genera test-PC858.bin (también --page PC850 | ASCII)
cd ../print-agent; npm install
node send.mjs ../../.tools/print/test-PC858.bin --printer "POS 58"   # manda los bytes crudos por el spooler
$env:API_URL="http://localhost:3000"; $env:AGENT_TOKEN="<el mismo del backend>"; npm start   # agente en vivo
```

### Despliegue
Railway (API, MongoDB, admin y tableta web): [`docs/despliegue.md`](docs/despliegue.md).
