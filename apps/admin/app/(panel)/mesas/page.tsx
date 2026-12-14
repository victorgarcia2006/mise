'use client';
import type { Table } from '@/lib/api';
import { money, since } from '@/lib/format';
import { useOn } from '@/lib/live';
import { useApi } from '@/lib/use-api';
import { Notice, PageHead, Pill, useMinute } from '@/components/ui';

const STATUS: Record<Table['status'], { label: string; tone: 'free' | 'info' | 'warn' | 'ok' }> = {
  free: { label: 'Libre', tone: 'free' },
  occupied: { label: 'Ocupada', tone: 'info' },
  billing: { label: 'Cuenta pedida', tone: 'warn' },
  paying: { label: 'Cobrando', tone: 'ok' },
};

export default function MesasPage() {
  const { data: tables, setData, error, reload } = useApi<Table[]>('/tables');
  const now = useMinute();

  useOn('connect', () => void reload());
  useOn('table.updated', (t: Table) => setData((cur) => (cur ? cur.map((x) => (x.id === t.id ? t : x)) : cur)));

  const open = tables?.filter((t) => t.status !== 'free') ?? [];
  const people = open.reduce((n, t) => n + (t.guests ?? 0), 0);
  const total = open.reduce((n, t) => n + (t.totalCents ?? 0), 0);

  return (
    <>
      <PageHead
        title="Mesas"
        sub={tables ? `${open.length} de ${tables.length} abiertas · ${people} ${people === 1 ? 'persona' : 'personas'} · ${money(total)} en cuentas abiertas` : 'Cargando…'}
      />
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="tables">
        {tables?.map((t) => {
          const st = STATUS[t.status];
          return (
            <article key={t.id} className="table-card" data-s={t.status} aria-label={`Mesa ${t.number}, ${st.label}`}>
              <div className="row">
                <span className="label">Mesa</span>
                <span className="spacer" />
                <Pill tone={st.tone}>{st.label}</Pill>
              </div>
              <p className="table-no num">{t.number}</p>
              {t.status === 'free' ? (
                <p className="muted">{t.seats} lugares</p>
              ) : (
                <>
                  <p className="figure-l num">{money(t.totalCents)}</p>
                  <p className="muted">
                    {t.guests ? `${t.guests} ${t.guests === 1 ? 'persona' : 'personas'}` : `${t.seats} lugares`} · {since(t.openedAt, now)}
                  </p>
                </>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
