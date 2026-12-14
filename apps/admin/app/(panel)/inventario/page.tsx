'use client';
import { useApi } from '@/lib/use-api';
import { Notice, PageHead, Pill, PreviewBadge } from '@/components/ui';

interface Inventory {
  label: string;
  items: { name: string; unit: string; stock: number; minStock: number; status: 'ok' | 'low' | 'out' }[];
}

const ST = { ok: { t: 'ok', l: 'Suficiente' }, low: { t: 'warn', l: 'Por agotarse' }, out: { t: 'bad', l: 'Agotado' } } as const;

export default function InventarioPage() {
  const { data, error } = useApi<Inventory>('/admin/preview/inventory');
  return (
    <>
      <PageHead title="Inventario" sub="Lo que hay en la cocina y lo que hay que pedir pronto." />
      <div className="stack">
        <PreviewBadge label={data?.label} />
        {error && <Notice tone="bad">{error}</Notice>}
        {data && (
          <section className="card">
            <table className="tbl">
              <thead><tr><th>Insumo</th><th className="r">Existencia</th><th className="r">Mínimo</th><th>Estado</th></tr></thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.name}>
                    <td><strong>{i.name}</strong></td>
                    <td className="r num">{i.stock} {i.unit}</td>
                    <td className="r num muted">{i.minStock} {i.unit}</td>
                    <td><Pill tone={ST[i.status].t}>{ST[i.status].l}</Pill></td>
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
