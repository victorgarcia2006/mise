/** 1800 → "$18.00". Todo el dinero viaja en centavos enteros. */
export function money(cents: number | undefined | null): string {
  const c = Math.round(cents ?? 0);
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(c);
  const pesos = Math.trunc(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${pesos}.${(abs % 100).toString().padStart(2, '0')}`;
}

const TZ = 'America/Mexico_City';

export function timeCdmx(iso?: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

export function dateTimeCdmx(iso?: string): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('es-MX', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

/** Hoy en la Ciudad de México, como AAAA-MM-DD (el formato que pide la API). */
export function todayCdmx(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
}

/** "hace 3 min", "hace 1 h 05 min". */
export function since(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '';
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  return `hace ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

export const PAYMENT_STATUS: Record<string, string> = {
  creating: 'Creando', pending: 'Esperando pago', paid: 'Pagado', expired: 'Expirado', failed: 'Falló', cancelled: 'Cancelado',
};

export const DIFFERENCE_LABEL: Record<string, string> = {
  paid_without_closed_bill: 'Cobro pagado sin cuenta cerrada',
  closed_bill_without_payment: 'Cuenta cerrada sin cobro',
  amount_mismatch: 'Monto distinto al de la cuenta',
  duplicate_payment: 'Pago duplicado: devolver al cliente',
  orphan_webhook: 'Pago sin cobro conocido',
};
