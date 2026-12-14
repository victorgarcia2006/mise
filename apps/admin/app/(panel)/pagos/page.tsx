'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, clearToken, type AdminPayment } from '@/lib/api';
import { PAYMENT_STATUS, dateTimeCdmx, money } from '@/lib/format';
import { useOn } from '@/lib/live';
import { Notice, PageHead, Pill } from '@/components/ui';

const TONE: Record<string, 'free' | 'info' | 'warn' | 'ok' | 'bad'> = {
  creating: 'info', pending: 'warn', paid: 'ok', expired: 'free', failed: 'bad', cancelled: 'free',
};

interface Page { items: AdminPayment[]; nextCursor: string | null }

export default function PagosPage() {
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rows, setRows] = useState<AdminPayment[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const query = useCallback(
    (c?: string | null) => {
      const q = new URLSearchParams({ limit: '25' });
      if (status) q.set('status', status);
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      if (c) q.set('cursor', c);
      return `/admin/payments?${q}`;
    },
    [status, from, to],
  );

  const load = useCallback(
    async (more: boolean, c?: string | null) => {
      setBusy(true);
      try {
        const page = await api<Page>(query(more ? c : null));
        setRows((cur) => (more && cur ? [...cur, ...page.items] : page.items));
        setCursor(page.nextCursor);
        setError(null);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          clearToken();
          window.location.href = '/login';
          return;
        }
        setError(e instanceof Error ? e.message : 'Error desconocido');
      } finally {
        setBusy(false);
      }
    },
    [query],
  );

  useEffect(() => { void load(false); }, [load]);
  useOn('connect', () => void load(false));
  useOn('payment.paid', () => void load(false));
  useOn('payment.updated', () => void load(false));

  return (
    <>
      <PageHead title="Pagos" sub="Cada cobro CoDi que se ha intentado, del más reciente al más antiguo." />
      <div className="card stack">
        <div className="row">
          <div className="field">
            <label htmlFor="st">Estado</label>
            <select id="st" className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Todos</option>
              {Object.entries(PAYMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="d1">Desde</label>
            <input id="d1" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="d2">Hasta</label>
            <input id="d2" className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        {rows && rows.length === 0 ? (
          <p className="empty">No hay cobros con esos filtros.</p>
        ) : (
          <table className="tbl">
            <thead>
              <tr><th>Fecha</th><th>Mesa</th><th>Cuenta</th><th>Estado</th><th>Transacción</th><th className="r">Monto</th></tr>
            </thead>
            <tbody>
              {rows?.map((p) => (
                <tr key={p.id}>
                  <td className="num">{dateTimeCdmx(p.paidAt ?? p.createdAt)}</td>
                  <td>{p.tableNumber ?? '—'}</td>
                  <td>{p.billNumber ?? '—'}</td>
                  <td>
                    <Pill tone={TONE[p.status] ?? 'free'}>{PAYMENT_STATUS[p.status] ?? p.status}</Pill>
                    {p.paidLate && <span className="muted"> tardío</span>}
                    {p.duplicates.length > 0 && <span className="muted"> · {p.duplicates.length} duplicado(s)</span>}
                  </td>
                  <td className="muted num">{p.peyTransactionId ?? p.failureReason ?? '—'}</td>
                  <td className="r num"><strong>{money(p.amountCents)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {cursor && (
          <button className="btn" onClick={() => load(true, cursor)} disabled={busy} style={{ alignSelf: 'center' }}>
            {busy ? 'Cargando…' : 'Cargar más'}
          </button>
        )}
      </div>
    </>
  );
}
