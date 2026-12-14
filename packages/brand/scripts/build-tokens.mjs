#!/usr/bin/env node
// Genera tokens.css (admin) y mise_tokens.dart (tablet) desde tokens.json.
// Uso:  node scripts/build-tokens.mjs           -> escribe los dos archivos
//       node scripts/build-tokens.mjs --check   -> falla si están desactualizados
// También verifica los contrastes declarados en tokens.json (falla si alguno no llega al mínimo).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = JSON.parse(readFileSync(join(root, 'tokens.json'), 'utf8'));
const check = process.argv.includes('--check');

// ---------- utilidades ----------
const kebab = (s) => s.replace(/_/g, '-');
const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const num = (n) => String(+n.toFixed(4));
const fail = (msg) => { console.error('ERROR: ' + msg); process.exitCode = 1; };

// ---------- validación ----------
const pal = Object.fromEntries(Object.entries(T.palette).map(([k, v]) => [k, v.value]));
for (const [k, v] of Object.entries(pal)) if (!/^#[0-9A-Fa-f]{6}$/.test(v)) fail(`color inválido ${k}: ${v}`);
for (const [k, ref] of Object.entries(T.semantic)) if (!pal[ref]) fail(`semantic.${k} apunta a '${ref}', que no existe en palette`);
for (const k of Object.keys(T.semantic)) if (pal[k]) fail(`semantic.${k} tiene el mismo nombre que un color de palette: generaría una variable que se referencia a sí misma`);
const sem = (name) => pal[T.semantic[name]];

console.log('Contraste (WCAG 2.x):');
for (const c of T.contrast) {
  if (!sem(c.fg) || !sem(c.bg)) { fail(`contraste con token inexistente: ${c.fg} / ${c.bg}`); continue; }
  const r = ratio(sem(c.fg), sem(c.bg));
  const ok = r >= c.min;
  console.log(`  ${ok ? 'OK  ' : 'FALLA'} ${r.toFixed(2).padStart(5)}  (mín ${c.min})  ${c.fg} sobre ${c.bg}${c.nota ? '  — ' + c.nota : ''}`);
  if (!ok) fail(`contraste ${c.fg}/${c.bg} = ${r.toFixed(2)} < ${c.min}`);
}

// ---------- CSS ----------
const stack = (f) => [f.family ? `"${f.family}"` : null, ...f.fallback].filter(Boolean).join(', ');
const rem = (px) => `${num(px / 16)}rem`;
const shadowCss = (s) => {
  const [r, g, b] = rgb(pal[T.elevation.base]);
  return `${s.x}px ${s.y}px ${s.blur}px ${s.spread}px rgb(${r} ${g} ${b} / ${s.alpha})`;
};
const css = [];
css.push('/* GENERADO por packages/brand/scripts/build-tokens.mjs desde tokens.json. No editar a mano. */');
css.push(':root {');
css.push('  /* paleta */');
for (const [k, v] of Object.entries(pal)) css.push(`  --mise-${kebab(k)}: ${v};`);
css.push('  /* semánticos (cambia el significado aquí, no los hex) */');
for (const [k, ref] of Object.entries(T.semantic)) css.push(`  --mise-${kebab(k)}: var(--mise-${kebab(ref)});`);
css.push('  /* espaciado */');
for (const [k, v] of Object.entries(T.space)) css.push(`  --mise-space-${k}: ${v}px;`);
css.push('  /* radios */');
for (const [k, v] of Object.entries(T.radius)) if (typeof v === 'number' && !k.endsWith('_ratio')) css.push(`  --mise-radius-${kebab(k)}: ${v}px;`);
css.push(`  --mise-radius-mosaico-ratio: ${T.radius.mosaico_ratio};`);
css.push(`  --mise-radius-marco-ratio: ${T.radius.marco_ratio};`);
css.push('  /* tamaños */');
for (const [k, v] of Object.entries(T.size)) css.push(`  --mise-size-${kebab(k)}: ${v}px;`);
css.push('  /* elevación */');
for (const k of ['sm', 'md', 'lg']) css.push(`  --mise-shadow-${k}: ${shadowCss(T.elevation[k])};`);
css.push('  /* movimiento */');
for (const [k, v] of Object.entries(T.motion.duration)) css.push(`  --mise-duration-${kebab(k)}: ${v}ms;`);
for (const [k, v] of Object.entries(T.motion.easing)) css.push(`  --mise-ease-${kebab(k)}: cubic-bezier(${v.join(', ')});`);
css.push(`  --mise-stagger: ${T.motion.stagger_ms}ms;`);
css.push('  /* tipografía */');
for (const [k, f] of Object.entries(T.typography.families)) css.push(`  --mise-font-${kebab(k)}: ${stack(f)};`);
for (const [k, r] of Object.entries(T.typography.roles)) {
  const n = kebab(k);
  css.push(`  --mise-type-${n}-size: ${rem(r.size)};`);
  css.push(`  --mise-type-${n}-line: ${rem(r.line)};`);
  css.push(`  --mise-type-${n}-weight: ${r.weight};`);
  css.push(`  --mise-type-${n}-family: var(--mise-font-${kebab(r.family)});`);
  if (r.tabular) css.push(`  --mise-type-${n}-features: "tnum" 1, "lnum" 1;`);
}
css.push('  /* puntos de quiebre (referencia; las media queries no aceptan var()) */');
for (const [k, v] of Object.entries(T.breakpoints)) css.push(`  --mise-bp-${kebab(k)}: ${v}px;`);
css.push('}');
css.push('');
css.push('/* "Reducir movimiento": la secuencia del cobro cae a un desvanecimiento corto. */');
css.push('@media (prefers-reduced-motion: reduce) {');
css.push('  :root {');
for (const k of Object.keys(T.motion.duration)) if (k !== 'reducido') css.push(`    --mise-duration-${kebab(k)}: var(--mise-duration-reducido);`);
css.push('    --mise-stagger: 0ms;');
css.push('  }');
css.push('}');
css.push('');
const cssOut = css.join('\n');

// ---------- Dart ----------
const argb = (hex, alpha = 1) => `0x${Math.round(alpha * 255).toString(16).toUpperCase().padStart(2, '0')}${hex.slice(1).toUpperCase()}`;
const dart = [];
dart.push('// GENERADO por packages/brand/scripts/build-tokens.mjs desde tokens.json. No editar a mano.');
dart.push('// ignore_for_file: constant_identifier_names');
dart.push("import 'dart:ui' show FontFeature;");
dart.push("import 'package:flutter/painting.dart';");
dart.push("import 'package:flutter/animation.dart' show Cubic, Curve;");
dart.push("import 'package:flutter/physics.dart' show SpringDescription;");
dart.push('');
dart.push('/// Paleta de marca y derivados. Usa MiseSemantic en las pantallas; esto es la base.');
dart.push('abstract final class MiseColors {');
for (const [k, v] of Object.entries(pal)) dart.push(`  static const Color ${camel(k)} = Color(${argb(v)});`);
dart.push('}');
dart.push('');
dart.push('/// Colores por significado.');
dart.push('abstract final class MiseSemantic {');
for (const [k, ref] of Object.entries(T.semantic)) dart.push(`  static const Color ${camel(k)} = MiseColors.${camel(ref)};`);
dart.push('}');
dart.push('');
dart.push('abstract final class MiseSpace {');
for (const [k, v] of Object.entries(T.space)) dart.push(`  static const double s${k} = ${v};`);
dart.push('}');
dart.push('');
dart.push('abstract final class MiseRadius {');
for (const [k, v] of Object.entries(T.radius)) if (typeof v === 'number' && !k.endsWith('_ratio')) dart.push(`  static const double ${camel(k)} = ${v};`);
dart.push(`  /// Proporción radio/lado del mosaico del logo.`);
dart.push(`  static const double mosaicoRatio = ${T.radius.mosaico_ratio};`);
dart.push(`  static const double marcoRatio = ${T.radius.marco_ratio};`);
dart.push('}');
dart.push('');
dart.push('abstract final class MiseSize {');
for (const [k, v] of Object.entries(T.size)) dart.push(`  static const double ${camel(k)} = ${v};`);
dart.push('}');
dart.push('');
dart.push('abstract final class MiseElevation {');
for (const k of ['sm', 'md', 'lg']) {
  const s = T.elevation[k];
  dart.push(`  static const List<BoxShadow> ${k} = [`);
  dart.push(`    BoxShadow(color: Color(${argb(pal[T.elevation.base], s.alpha)}), offset: Offset(${s.x}, ${s.y}), blurRadius: ${s.blur}, spreadRadius: ${s.spread}),`);
  dart.push('  ];');
}
dart.push('}');
dart.push('');
dart.push('abstract final class MiseMotion {');
for (const [k, v] of Object.entries(T.motion.duration)) dart.push(`  static const Duration ${camel(k)} = Duration(milliseconds: ${v});`);
for (const [k, v] of Object.entries(T.motion.easing)) dart.push(`  static const Curve ${camel(k)} = Cubic(${v.join(', ')});`);
const sp = T.motion.spring;
dart.push(`  static const SpringDescription spring = SpringDescription(mass: ${sp.mass}, stiffness: ${sp.stiffness}, damping: ${sp.damping});`);
dart.push(`  static const Duration stagger = Duration(milliseconds: ${T.motion.stagger_ms});`);
dart.push('}');
dart.push('');
dart.push('/// Familias tipográficas. null = aún sin definir (pendiente de Impeccable); Flutter usa la fuente por defecto.');
dart.push('abstract final class MiseFonts {');
for (const [k, f] of Object.entries(T.typography.families)) dart.push(`  static const String? ${camel(k)} = ${f.family ? `'${f.family}'` : 'null'};`);
dart.push('}');
dart.push('');
dart.push('abstract final class MiseType {');
for (const [k, r] of Object.entries(T.typography.roles)) {
  const feats = r.tabular ? ', fontFeatures: [FontFeature.tabularFigures()]' : '';
  dart.push(`  static const TextStyle ${camel(k)} = TextStyle(fontFamily: MiseFonts.${camel(r.family)}, fontSize: ${r.size}, height: ${num(r.line / r.size)}, fontWeight: FontWeight.w${r.weight}${feats});`);
}
dart.push('}');
dart.push('');
const dartOut = dart.join('\n');

// ---------- escribir o comprobar ----------
const targets = [['tokens.css', cssOut], ['lib/mise_tokens.dart', dartOut]];
for (const [name, content] of targets) {
  const p = join(root, name);
  if (check) {
    if (!existsSync(p) || readFileSync(p, 'utf8') !== content) fail(`${name} está desactualizado: correr npm run build en packages/brand`);
  } else {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content, 'utf8');
    console.log(`escrito ${name} (${content.split('\n').length} líneas)`);
  }
}
if (process.exitCode) console.error('Build con errores.');
