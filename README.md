# Mise

Agente de inteligencia artificial para restaurantes pequeños. Este repositorio contiene **Mise Comanda** (tablet del mesero con cobro CoDi) y **Mise Admin** (el restaurante por dentro), para el Hackatón México 2026.

## Estructura

```
apps/api           NestJS + MongoDB            (pendiente)
apps/tablet        Flutter, Android + Web      (pendiente)
apps/admin         Next.js + Tailwind          (pendiente)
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
