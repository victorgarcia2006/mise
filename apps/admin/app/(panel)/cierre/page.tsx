'use client';
import { useState } from 'react';
import type { Closing } from '@/lib/api';
import { DIFFERENCE_LABEL, money, todayCdmx } from '@/lib/format';
import { useOn } from '@/lib/live';
import { useApi } from '@/lib/use-api';
import { Notice, PageHead, Pill } from '@/components/ui';

export default function CierrePage() {
  const [date, setDate] = useState(() => todayCdmx());
  const { data, error, loading, reload } = useApi<Closing>(`/admin/closing?date=${date}`);

  useOn('connect', () => void reload());
  useOn('payment.paid', () => void reload());
  useOn('reconciliation.flagged', () => void reload());

  const gap = data ? data.codiPaidCents - data.closedBillsCents : 0;

  return (
    <>
      <PageHead title="Cierre del día" sub="Lo cobrado con CoDi contra lo que quedó cerrado en cuentas.">
        <div className="field">
          <label htmlFor="d">Día</label>
          <input id="d" className="input" type="date" value={date} max={todayCdmx()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
      </PageHead>
      {error && <Notice tone="bad">{error}</Notice>}
      {data && (
        <div className="stack">
          <section className="card row" style={{ gap: 'var(--mise-space-10)' }} aria-label="Totales">
            <div>
              <p className="label">Cobrado con CoDi</p>
              <p className="figure-l num">{money(data.codiPaidCents)}</p>
            </div>
            <div>
              <p className="label">Cuentas cerradas</p>
              <p className="figure-l num">{money(data.closedBillsCents)}</p>
            </div>
            <div>
              <p className="label">Diferencia</p>
              <p className="figure-l num">{money(gap)}</p>
            </div>
            <span className="spacer" />
            {data.differences.length === 0 && gap === 0 ? <Pill tone="ok">El día cuadra</Pill> : <Pill tone="warn">Revisar {data.differences.length} {data.differences.length === 1 ? 'diferencia' : 'diferencias'}</Pill>}
          </section>

          {data.differences.length > 0 ? (
            <section className="card" aria-label="Diferencias">
              <h2>Diferencias</h2>
              <table className="tbl">
                <thead><tr><th>Qué pasó</th><th>Detalle</th><th className="r">Esperado</th><th className="r">Recibido</th></tr></thead>
                <tbody>
                  {data.differences.map((d, i) => (
                    <tr key={i}>
                      <td><Pill tone="bad">{DIFFERENCE_LABEL[d.type] ?? d.type}</Pill></td>
                      <td>
                        {d.note}
                        {d.peyTransactionId && <span className="muted num"> · {d.peyTransactionId}</span>}
                      </td>
                      <td className="r num">{d.expectedCents !== undefined ? money(d.expectedCents) : '—'}</td>
                      <td className="r num">{d.receivedCents !== undefined ? money(d.receivedCents) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : (
            !loading && <p className="empty card">No hay diferencias en este día.</p>
          )}
        </div>
      )}
    </>
  );
}
