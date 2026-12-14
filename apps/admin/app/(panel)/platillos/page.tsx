'use client';
import { money } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { Notice, PageHead, PreviewBadge } from '@/components/ui';

interface Dishes {
  label: string;
  items: { name: string; priceCents: number; costCents: number; marginCents: number; marginPct: number; alert?: { text: string; suggestedPriceCents: number } }[];
}

export default function PlatillosPage() {
  const { data, error } = useApi<Dishes>('/admin/preview/dishes');
  return (
    <>
      <PageHead title="Platillos" sub="Qué platillos dejan más y cuáles necesitan un ajuste de precio." />
      <div className="stack">
        <PreviewBadge label={data?.label} />
        {error && <Notice tone="bad">{error}</Notice>}
        {data && (
          <section className="card">
            <table className="tbl">
              <thead><tr><th>Platillo</th><th className="r">Precio</th><th className="r">Costo</th><th className="r">Margen</th><th>Sugerencia de Mise</th></tr></thead>
              <tbody>
                {data.items.map((d) => (
                  <tr key={d.name}>
                    <td><strong>{d.name}</strong></td>
                    <td className="r num">{money(d.priceCents)}</td>
                    <td className="r num">{money(d.costCents)}</td>
                    <td className="r num">{money(d.marginCents)} · {d.marginPct} %</td>
                    <td>{d.alert ? <span>{d.alert.text} Sube a <strong className="num">{money(d.alert.suggestedPriceCents)}</strong>.</span> : <span className="muted">Sin alertas</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}
