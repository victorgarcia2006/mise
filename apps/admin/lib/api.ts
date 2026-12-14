export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = 'mise-admin-token';

export const getToken = (): string | null => (typeof window === 'undefined' ? null : window.sessionStorage.getItem(KEY));
export const setToken = (t: string) => window.sessionStorage.setItem(KEY, t);
export const clearToken = () => window.sessionStorage.removeItem(KEY);

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'No se pudo conectar con el servidor de Mise.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error?.code ?? 'ERROR', body?.error?.message ?? `Error ${res.status}`);
  return body as T;
}

// ---- tipos del contrato (docs/api-contract.md §2 y §3) ----
export interface Table {
  id: string; number: number; seats: number; status: 'free' | 'occupied' | 'billing' | 'paying';
  openOrderId?: string; openBillId?: string; openedAt?: string; guests?: number; totalCents?: number;
}
export interface Summary {
  date: string; codiSalesCents: number; paymentsCount: number; openTables: number;
  kitchenTickets: { pending: number; preparing: number; ready: number }; avgTicketCents: number;
}
export interface Payment {
  id: string; billId: string; method: 'codi_qr'; amountCents: number;
  status: 'creating' | 'pending' | 'paid' | 'expired' | 'failed' | 'cancelled';
  paidAt?: string; expiresAt?: string; paidLate?: boolean; peyTransactionId?: string; failureReason?: string;
  duplicates: { peyTransactionId: string; amountCents: number; paidAt: string }[];
}
export interface AdminPayment extends Payment { tableNumber?: number; billNumber?: number; createdAt?: string }
export interface Ticket {
  id: string; number: number; tableNumber: number; status: 'pending' | 'preparing' | 'ready';
  lines: { name: string; quantity: number; comment?: string }[]; createdAt: string;
}
export interface Difference {
  type: string; billId?: string; paymentId?: string; peyTransactionId?: string; expectedCents?: number; receivedCents?: number; note: string;
}
export interface Closing { date: string; codiPaidCents: number; closedBillsCents: number; differences: Difference[] }
export interface PaidEvent { payment: Payment; bill: { id: string; number: number; totalCents: number }; tableNumber: number }
