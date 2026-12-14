'use client';
import Link from 'next/link';
import { LivePanel } from '@/components/live-panel';
import { useSession } from '@/components/shell';
import { LiveDot } from '@/components/ui';
import { LiveProvider } from '@/lib/live';

const TABLET_URL = process.env.NEXT_PUBLIC_TABLET_URL ?? 'http://localhost:8081';

/** Pantalla dividida para la demostración: la tablet a la izquierda y el panel en vivo a la derecha. */
export default function VistaDividida() {
  const ok = useSession();
  if (!ok) return null;
  return (
    <LiveProvider>
      <div className="split">
        <iframe src={TABLET_URL} title="Mise Comanda, la tablet del mesero" allow="clipboard-write" />
        <div className="split-side">
          <div className="row">
            <h2>Mise Admin</h2>
            <span className="spacer" />
            <LiveDot />
            <Link className="btn btn-sm" href="/panel">Salir de la pantalla dividida</Link>
          </div>
          <LivePanel compact />
        </div>
      </div>
    </LiveProvider>
  );
}
