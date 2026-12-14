# Product

<!-- impeccable:product-schema 1 -->

> Capturado a partir del prompt v2 de Mise (13 dic 2026), sin entrevista adicional: los datos son los del brief y se marcan como **inferidos** cuando no estaban escritos. Impeccable `init` pide una ronda de preguntas; aquí la respuesta ya venía en el brief, así que se omitió y se declara.

## Platform

android

<!-- apps/tablet: Flutter, Android horizontal (y Flutter Web para la demo pública). apps/admin es una superficie web (Next.js); se diseña como Operate en escritorio 1440×900. -->

## Stack

Monorepo: apps/api (NestJS + TypeScript + MongoDB), apps/tablet (Flutter), apps/admin (Next.js App Router + Tailwind), packages/brand (tokens y logo), apps/print-agent (solo si hace falta). Decidido en el brief.

## Users

- **Mesero** de un restaurante pequeño de Zacatecas, de pie, con una tablet en horizontal, con prisa y las manos ocupadas. Abre mesas, captura pedidos con comentarios, pide la cuenta y cobra.
- **Dueño o encargado** que ve el restaurante "por dentro" desde una pantalla de escritorio: ventas del día, comandas en cocina, mesas, cobros y corte.
- **Comensal**, que solo escanea un QR con su app bancaria (inferido).

## Product Purpose

Mise es un agente de inteligencia artificial para restaurantes pequeños. Mise Comanda es su primer módulo visible: tomar el pedido, mandarlo a cocina y cobrar con un QR CoDi real, con la mesa cerrándose sola cuando llega el pago. Mise Admin es un vistazo a lo que Mise será. Éxito inmediato: un cobro CoDi real, de punta a punta, en producción de pey, para el Hackatón México 2026 (entrega el 15 de diciembre de 2026, 23:59 hora CDMX).

## Positioning

Concepto "mise en place": todo en orden antes de empezar. El cobro no es una pantalla de pago aparte, es la última pieza del mismo flujo: el QR se convierte en el logo de Mise y luego en una palomita cuando pey avisa que el pago llegó.

## Operating Context

- Cobro: API CoDi de pey (QR) con webhooks firmados (Standard Webhooks). Solo existe producción; se prueba con montos de $0.01 MXN.
- Impresión: térmica ESC/POS por USB (modelo por confirmar).
- Demo pública sin invitación, video de 3 minutos con un cobro CoDi completo, panel de admin actualizándose en vivo en pantalla dividida.
- Equipo: Víctor (desarrollo) y Esteban (actividad empresarial y CLABE; el cobro real va a su cuenta de pey).

## Capabilities and Constraints

- Idioma de interfaz: español claro y directo; código en inglés.
- El nombre y la interfaz no deben sugerir que Mise es un producto oficial de pey, Banxico o CoDi.
- Credenciales solo en variables de entorno del backend.
- Indicador de pasos visible: Pedido → Cocina → Cuenta → Pago.
- Abiertas (ver docs/api-contract.md §8): cuenta bancaria que recibe el cobro, IVA y propina, modelo de impresora.
- Admin: `/platillos` e `/inventario` son vista previa con datos de ejemplo y deben decirlo en pantalla.

## Brand Commitments

- El logo es `docs/brand/logo_mise_original.png`; no se rediseña ni se "mejora". Su vectorización es `packages/brand/logo_mise.svg`.
- Paleta muestreada de la portada del proyecto (`docs/brand/paleta_mise.json`, tokens en `packages/brand/tokens.json`): naranja, durazno, crema y café oscuro.
- Motivos de marca: mosaicos redondeados en cuadrícula, rayas diagonales sutiles, mucho aire.
- Tipografía: la pareja la propone Impeccable (pendiente); gratuita, empaquetada en local, con acentos y ñ. No Inter ni Roboto por defecto.

## Evidence on Hand

- `docs/brand/portada_mise.png`, `docs/brand/prototipo_whatsapp.png` (tres pantallas de ejemplo del asistente).
- No hay clientes reales, métricas ni testimonios; no se inventan. Las cifras del prototipo son "de ejemplo".

## Product Principles

1. El flujo se enseña solo: cada transición explica qué pasó y qué sigue.
2. Un cobro real, o no cuenta: nada simulado en el pago.
3. Honestidad visible: lo real y lo de ejemplo se distinguen en pantalla.
4. La identidad es fuerte pero el QR siempre se puede escanear: el estilo vive en las transiciones, no en el código.
5. Primero el recorrido completo funcionando, después el pulido.

## Accessibility & Inclusion

- Contraste AA en texto (verificado en `packages/brand/scripts/build-tokens.mjs`).
- Respetar "reducir movimiento" con alternativa de desvanecimiento.
- Objetivos táctiles de 48 px como mínimo en la tablet.
