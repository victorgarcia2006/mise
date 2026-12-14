'use client';
import { useState } from 'react';
import { ApiError, api, type Ticket } from '@/lib/api';
import { since } from '@/lib/format';
import { useOn } from '@/lib/live';
import { useApi } from '@/lib/use-api';
import { Notice, PageHead, Pill, useMinute } from '@/components/ui';

const COLS: { status: Ticket['status']; title: string; next?: { to: 'preparing' | 'ready'; label: string } }[] = [
  { status: 'pending', title: 'Nuevas', next: { to: 'preparing', label: 'Empezar a preparar' } },
  { status: 'preparing', title: 'En preparación', next: { to: 'ready', label: 'Marcar lista' } },
  { status: 'ready', title: 'Listas' },
];

export default function ComandasPage() {
  const { data: tickets, setData, error, reload } = useApi<Ticket[]>('/kitchen/tickets?status=pending,preparing,ready');
  const [problem, setProblem] = useState<string | null>(null);
  const now = useMinute();

  useOn('connect', () => void reload());
  useOn('ticket.created', (t: Ticket) => setData((cur) => (cur && !cur.some((x) => x.id === t.id) ? [...cur, t] : cur)));
  useOn('ticket.updated', (t: Ticket) => setData((cur) => (cur ? cur.map((x) => (x.id === t.id ? t : x)) : cur)));

  async function advance(t: Ticket, to: 'preparing' | 'ready') {
    setProblem(null);
    try {
      await api(`/kitchen/tickets/${t.id}`, { method: 'PATCH', body: JSON.stringify({ status: to }) });
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : 'No se pudo actualizar la comanda.');
      void reload();
    }
  }

  return (
    <>
      <PageHead title="Comandas" sub="Lo que la cocina tiene que preparar, en el orden en que llegó." />
      {(error || problem) && <Notice tone="bad">{error ?? problem}</Notice>}
      <div className="board">
        {COLS.map((c) => {
          const list = (tickets ?? []).filter((t) => t.status === c.status);
          const shown = c.status === 'ready' ? list.slice(-6).reverse() : list;
          return (
            <section key={c.status} aria-label={c.title}>
              <div className="col-title">
                <h2>{c.title}</h2>
                <Pill tone={c.status === 'pending' ? 'warn' : c.status === 'preparing' ? 'info' : 'ok'}>{list.length}</Pill>
              </div>
              {shown.length === 0 && <p className="empty card">Nada por aquí.</p>}
              {shown.map((t) => (
                <article key={t.id} className="ticket">
                  <div className="row">
                    <strong>Comanda {t.number}</strong>
                    <span className="muted">· Mesa {t.tableNumber}</span>
                    <span className="spacer" />
                    <span className="muted">{since(t.createdAt, now)}</span>
                  </div>
                  <ul>
                    {t.lines.map((l, i) => (
                      <li key={i}>
                        <strong className="num">{l.quantity}×</strong> {l.name}
                        {l.comment && <p className="note">{l.comment}</p>}
                      </li>
                    ))}
                  </ul>
                  {c.next && (
                    <button className={`btn btn-sm ${c.status === 'pending' ? 'btn-primary' : ''}`} onClick={() => advance(t, c.next!.to)}>
                      {c.next.label}
                    </button>
                  )}
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
