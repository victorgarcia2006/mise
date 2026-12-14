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
