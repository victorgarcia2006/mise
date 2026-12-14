/**
 * Genera tickets ESC/POS a archivos .bin para probarlos sin levantar la API:
 *   node dist/print/cli.js test  [--page PC858|PC850|ASCII] [--out carpeta]
 *   node dist/print/cli.js kitchen | bill   (con datos de ejemplo)
 * El .bin se manda a la impresora con apps/print-agent (send.mjs).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CodePage } from './escpos';
import { TEST_QR_STRING, billTicket, kitchenTicket, testTicket, type Built } from './tickets';

const args = process.argv.slice(2);
const kind = args[0] ?? 'test';
const opt = (name: string, d: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : d;
};
const page = opt('page', 'PC858') as CodePage;
const out = opt('out', '.');
mkdirSync(out, { recursive: true });
const o = { page, restaurant: 'Mise Demo' };

const now = new Date();
let built: Built;
if (kind === 'kitchen') {
  built = kitchenTicket(
    { number: 7, tableNumber: 3, createdAt: now, lines: [{ quantity: 2, name: 'Taco al pastor', comment: 'sin cebolla' }, { quantity: 1, name: 'Enchiladas mineras' }, { quantity: 2, name: 'Agua de jamaica', comment: 'poco hielo, sin azúcar' }] },
    o,
  );
} else if (kind === 'bill') {
  built = billTicket(
    {
      number: 12, tableNumber: 3, createdAt: now, totalCents: 4100,
      lines: [
        { quantity: 3, name: 'Taco al pastor', unitPriceCents: 900, totalCents: 2700, comment: 'sin cebolla' },
        { quantity: 1, name: 'Agua de jamaica', unitPriceCents: 500, totalCents: 500 },
        { quantity: 1, name: 'Flan casero', unitPriceCents: 900, totalCents: 900 },
      ],
    },
    { qr: { qrString: TEST_QR_STRING + '|' + 'A1B2C3D4E5F6'.repeat(14), expiresAt: new Date(now.getTime() + 10 * 60_000) } },
    o,
  );
} else {
  built = testTicket(TEST_QR_STRING + '|' + 'A1B2C3D4E5F6'.repeat(14), o);
}
const file = join(out, `${kind}-${page}.bin`);
writeFileSync(file, built.bytes);
// Vista previa en texto: lo que dicen las líneas, con la alineación y los estilos (las imágenes salen como [imagen]).
const pad = (l: { text: string; align: string; size?: number }) => {
  const w = l.size === 2 ? 16 : 32;
  return l.align === 'center' ? ' '.repeat(Math.max(0, Math.floor((w - l.text.length) / 2))) + l.text : l.align === 'right' ? l.text.padStart(w) : l.text;
};
writeFileSync(file.replace(/\.bin$/, '.txt'), built.preview.map((l) => `${l.bold ? '*' : ' '}${l.size === 2 ? '²' : ' '}|${pad(l)}`).join('\n') + '\n', 'utf8');
// eslint-disable-next-line no-console
console.log(`${file}: ${built.bytes.length} bytes, ${built.preview.length} líneas`);
