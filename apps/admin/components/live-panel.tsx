'use client';
import { useEffect, useState } from 'react';
import type { AdminPayment, PaidEvent, Summary } from '@/lib/api';
import { money, since, timeCdmx } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { useOn } from '@/lib/live';
import { Notice, useMinute } from './ui';

interface FeedItem {
  id: string; tableNumber?: number; billNumber?: number; amountCents: number; at?: string; late?: boolean; fresh?: boolean;
}

/** Ventas con CoDi del día y los cobros que van llegando. Se usa en /panel y en la pantalla dividida. */
export function LivePanel({ compact = false }: { compact?: boolean }) {
  const { data: summary, setData: setSummary, error, reload } = useApi<Summary>('/admin/summary');
  const { data: recent } = useApi<{ items: AdminPayment[] }>('/admin/payments?status=paid&limit=8');
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  const now = useMinute();

  useEffect(() => {
    if (recent && feed === null) {
      setFeed(recent.items.map((p) => ({ id: p.id, tableNumber: p.tableNumber, billNumber: p.billNumber, amountCents: p.amountCents, at: p.paidAt, late: p.paidLate })));
    }
  }, [recent, feed]);

  useOn('connect', () => void reload());
  useOn('summary.updated', (s: Summary) => setSummary(s));
  useOn('payment.paid', (e: PaidEvent) => {
    setFeed((f) => [
      { id: e.payment.id, tableNumber: e.tableNumber, billNumber: e.bill.number, amountCents: e.payment.amountCents, at: e.payment.paidAt ?? new Date().toISOString(), late: e.payment.paidLate, fresh: true },
      ...(f ?? []).filter((x) => x.id !== e.payment.id).map((x) => ({ ...x, fresh: false })),
    ].slice(0, 8));
  });

  if (error && !summary) return <Notice tone="bad">{error}</Notice>;
  const s = summary;

  return (
    <div className={compact ? 'stack' : 'grid-panel'}>
      <section className="card" aria-labelledby="ventas">
        <p className="label" id="ventas">Ventas con CoDi hoy</p>
        <p className="figure-xl num" aria-live="polite">{s ? money(s.codiSalesCents) : '—'}</p>
        <p className="muted num">
          {s ? `${s.paymentsCount} ${s.paymentsCount === 1 ? 'cobro' : 'cobros'} · ticket promedio ${money(s.avgTicketCents)}` : 'Cargando…'}
        </p>
        <div className="facts">
          <div>
            <p className="label">Mesas abiertas</p>
            <p className="figure-l num">{s?.openTables ?? '—'}</p>
          </div>
          <div>
            <p className="label">En cocina</p>
            <p className="figure-l num">{s ? s.kitchenTickets.pending + s.kitchenTickets.preparing : '—'}</p>
            <p className="muted num">{s ? `${s.kitchenTickets.pending} nuevas · ${s.kitchenTickets.preparing} en preparación` : ''}</p>
          </div>
          <div>
            <p className="label">Listas para llevar</p>
            <p className="figure-l num">{s?.kitchenTickets.ready ?? '—'}</p>
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="cobros">
        <h2 id="cobros">Cobros en vivo</h2>
        {feed === null ? (
          <p className="muted">Cargando…</p>
        ) : feed.length === 0 ? (
          <p className="empty">Todavía no hay cobros hoy. Cuando un cliente pague con CoDi, aparece aquí al instante.</p>
        ) : (
          <ul className="feed">
            {feed.map((f) => (
              <li key={f.id} className={f.fresh ? 'fresh' : undefined}>
                <span>
                  <strong>Mesa {f.tableNumber ?? '?'}</strong> <span className="muted">· Cuenta {f.billNumber ?? '?'}</span>
                  {f.late && <span className="muted"> · pago tardío</span>}
                </span>
                <strong className="num">{money(f.amountCents)}</strong>
                <span className="muted num">{timeCdmx(f.at)}</span>
                <span className="muted" style={{ textAlign: 'right' }}>{since(f.at, now)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
