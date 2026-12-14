import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AppError } from './common/errors';
import { config } from './config';

export const PEY_CLIENT = 'PEY_CLIENT';

export interface CreateQrInput {
  amountPesos: number; // MXN con dos decimales (pey no usa centavos)
  concept: string;
  expiration: number; // segundos; pey exige 0 o >= 360
  numRef: string;
  bankAccountId?: string;
  metadata: Record<string, string | number>;
}
export interface PeyQr {
  id: string; // IDC de Banxico
  qrString: string;
}
export interface PeyTransaction {
  id: string;
  status: 'PENDING' | 'PAID';
  amountPesos: number;
  datePaid?: number; // segundos Unix
}

/** Frontera con pey: lo demás del backend solo conoce esta interfaz (y las pruebas la sustituyen). */
export interface PeyClient {
  readonly enabled: boolean;
  createQr(input: CreateQrInput): Promise<PeyQr>;
  /** Una sola página de transacciones del QR (20 como máximo). Sin paginar: el respaldo no necesita más. */
  listQrTransactions(qrId: string): Promise<PeyTransaction[]>;
}

export class PeyHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly peyType: string | undefined,
    message: string,
  ) {
    super(message);
  }
}

/** Traduce un fallo de pey a un error del contrato: 400/401/403 = rechazo; 429/5xx/red = reintentable. */
export function toAppError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof PeyHttpError) {
    if (e.status === 429 || e.status >= 500) {
      return new AppError('PEY_UNAVAILABLE', 'pey no está disponible ahora. Inténtalo de nuevo en unos segundos.', { peyType: e.peyType });
    }
    return new AppError('PEY_REJECTED', 'pey rechazó el cobro. Revisa el monto e inténtalo de nuevo.', { peyType: e.peyType ?? 'INVALID_REQUEST' });
  }
  return new AppError('PEY_UNAVAILABLE', 'No hay conexión con pey. Inténtalo de nuevo.');
}

export class HttpPeyClient implements PeyClient {
  readonly enabled = true;
  private readonly log = new Logger('Pey');

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly timeoutMs = 10_000,
  ) {}

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new PeyHttpError(0, undefined, 'sin conexión con pey');
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { type?: string; message?: string; requestId?: string } } & Record<string, unknown>;
    if (!res.ok) {
      // Se registra el tipo y el requestId de pey, nunca la clave ni el cuerpo enviado.
      this.log.warn(`${method} ${path} → ${res.status} ${data.error?.type ?? ''} ${data.error?.requestId ?? ''}`);
      throw new PeyHttpError(res.status, data.error?.type, data.error?.message ?? `pey respondió ${res.status}`);
    }
    return data as T;
  }

  async createQr(input: CreateQrInput): Promise<PeyQr> {
    const r = await this.call<{ id?: string; qrString?: string }>('POST', '/codi/qr', {
      amount: input.amountPesos,
      concept: input.concept,
      expiration: input.expiration,
      numRef: input.numRef,
      generateImage: false,
      ...(input.bankAccountId ? { bankAccountId: input.bankAccountId } : {}),
      metadata: input.metadata,
    });
    if (!r.id || !r.qrString) throw new PeyHttpError(502, 'INVALID_RESPONSE', 'pey no devolvió el QR');
    return { id: r.id, qrString: r.qrString };
  }

  async listQrTransactions(qrId: string): Promise<PeyTransaction[]> {
    const r = await this.call<{ items?: { id?: string; status?: 'PENDING' | 'PAID'; amount?: number; datePaid?: number }[] }>(
      'GET',
      `/transaction/codi/qr/${encodeURIComponent(qrId)}`,
    );
    return (r.items ?? [])
      .filter((i) => i.id && i.status)
      .map((i) => ({ id: i.id!, status: i.status!, amountPesos: i.amount ?? 0, datePaid: i.datePaid }));
  }
}

/** Sin PEY_API_KEY: ningún cobro sale. Falla claro en vez de fingir. */
export class UnconfiguredPeyClient implements PeyClient {
  readonly enabled = false;
  async createQr(): Promise<PeyQr> {
    throw new AppError('PEY_UNAVAILABLE', 'El cobro con CoDi no está configurado en este servidor.');
  }
  async listQrTransactions(): Promise<PeyTransaction[]> {
    return [];
  }
}

/** Solo desarrollo (PEY_SIMULATE=true): no toca a pey y su QR no es válido. El pago se simula con POST /dev/pay/:paymentId. */
export class SimulatedPeyClient implements PeyClient {
  readonly enabled = false; // sin respaldo por consulta: no hay a quién consultar
  async createQr(input: CreateQrInput): Promise<PeyQr> {
    const id = `SIM-${randomUUID().slice(0, 8)}`;
    return { id, qrString: `MISE-SIMULADO|${id}|${input.amountPesos.toFixed(2)}|${input.numRef}` };
  }
  async listQrTransactions(): Promise<PeyTransaction[]> {
    return [];
  }
}

export function createPeyClient(): PeyClient {
  if (config.pey.simulate) return new SimulatedPeyClient();
  if (config.pey.apiKey) return new HttpPeyClient(config.pey.apiKey, config.pey.baseUrl);
  return new UnconfiguredPeyClient();
}
