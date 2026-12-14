// Print Agent de Mise (transporte B). Se conecta HACIA el backend y no abre ningún puerto.
//   API_URL=https://... AGENT_TOKEN=... PRINTER_NAME="POS 58" node agent.mjs
import { io } from 'socket.io-client';
import { rawPrint } from './raw-printer.mjs';

const API_URL = (process.env.API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const TOKEN = process.env.AGENT_TOKEN ?? '';
const PRINTER = process.env.PRINTER_NAME ?? 'POS 58';
const DRY_RUN = process.env.DRY_RUN === 'true'; // sin impresora: solo recibe y confirma, para probar la conexión

if (!TOKEN) {
  console.error('Falta AGENT_TOKEN (el mismo que tiene el backend).');
  process.exit(2);
}

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const done = new Set(); // evita imprimir dos veces el mismo trabajo si el backend lo reenvía al reconectar
let chain = Promise.resolve(); // un trabajo a la vez: la impresora no mezcla tickets

const socket = io(`${API_URL}/agent`, { auth: { token: TOKEN }, reconnection: true, reconnectionDelay: 1000, reconnectionDelayMax: 10_000 });

const ack = (jobId, status, error) => socket.emit('print.ack', { jobId, status, ...(error && { error: String(error).slice(0, 300) }) });

async function handle(job) {
  if (done.has(job.id)) return;
  const bytes = Buffer.from(job.escposBase64, 'base64');
  log(`trabajo ${job.id} (${job.kind}, ${bytes.length} bytes) → "${PRINTER}"${DRY_RUN ? ' [DRY_RUN]' : ''}`);
  try {
    if (DRY_RUN) {
      ack(job.id, 'printed');
    } else {
      const out = await rawPrint(PRINTER, bytes, `Mise ${job.kind} ${job.id}`);
      ack(job.id, /IMPRESO/.test(out) ? 'printed' : 'sent');
      log(out.split(/\r?\n/).pop());
    }
    done.add(job.id);
    if (done.size > 500) done.delete(done.values().next().value);
  } catch (e) {
    log(`falló: ${e.message}`);
    ack(job.id, 'failed', e.message);
  }
}

socket.on('connect', () => log(`conectado a ${API_URL}`));
socket.on('disconnect', (r) => log(`desconectado (${r}); reintentando…`));
socket.on('connect_error', (e) => log(`no se pudo conectar: ${e.message}`));
socket.on('print.job', ({ job }) => {
  chain = chain.then(() => handle(job)).catch(() => {});
});
