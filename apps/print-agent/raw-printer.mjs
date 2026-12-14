// Envío de bytes crudos a una impresora de Windows (transporte B del contrato).
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./raw-print.ps1', import.meta.url));

/** Lanza PowerShell con el script RAW. Resuelve con el texto de resultado; rechaza si la cola no acepta los bytes. */
export function rawPrint(printer, bytes, docName = 'Mise ticket') {
  const dir = mkdtempSync(join(tmpdir(), 'mise-print-'));
  const file = join(dir, 'ticket.bin');
  writeFileSync(file, bytes);
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Printer', printer, '-File', file, '-DocName', docName],
      { windowsHide: true, timeout: 30_000 },
      (err, stdout, stderr) => {
        rmSync(dir, { recursive: true, force: true });
        const text = `${stdout}${stderr}`.trim();
        // Código 4: el spooler lo aceptó pero sigue en cola (impresora lenta o sin papel). No es un fallo: queda como "enviado".
        if (err && err.code === 4) resolve(text);
        else if (err) reject(new Error(text || err.message));
        else resolve(text);
      },
    );
  });
}
