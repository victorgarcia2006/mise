// Manda un archivo .bin (ESC/POS) a la impresora. Uso:  node send.mjs ticket.bin [--printer "POS 58"]
import { readFileSync } from 'node:fs';
import { rawPrint } from './raw-printer.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--') && a !== args[args.indexOf('--printer') + 1]);
const pi = args.indexOf('--printer');
const printer = pi >= 0 ? args[pi + 1] : (process.env.PRINTER_NAME ?? 'POS 58');
if (!file) {
  console.error('Uso: node send.mjs archivo.bin [--printer "Nombre de la cola"]');
  process.exit(2);
}
const bytes = readFileSync(file);
try {
  console.log(`${file} (${bytes.length} bytes) → "${printer}"`);
  console.log(await rawPrint(printer, bytes, `Mise ${file}`));
} catch (e) {
  console.error(`Falló: ${e.message}`);
  process.exit(1);
}
