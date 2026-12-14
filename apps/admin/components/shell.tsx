'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { clearToken, getToken } from '@/lib/api';
import { LiveProvider } from '@/lib/live';
import { LiveDot } from './ui';

const NAV: { href: string; label: string; tag?: string }[] = [
  { href: '/panel', label: 'Panel' },
  { href: '/comandas', label: 'Comandas' },
  { href: '/mesas', label: 'Mesas' },
  { href: '/pagos', label: 'Pagos' },
  { href: '/cierre', label: 'Cierre del día' },
];
const PREVIEW: typeof NAV = [
  { href: '/platillos', label: 'Platillos', tag: 'Vista previa' },
  { href: '/inventario', label: 'Inventario', tag: 'Vista previa' },
];

/** Redirige a /login si no hay sesión; si la hay, abre la conexión en vivo. */
export function useSession(): boolean {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    if (getToken()) setOk(true);
    else router.replace('/login');
  }, [router]);
  return ok;
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const ok = useSession();
  if (!ok) return null;

  const item = (n: (typeof NAV)[number]) => (
    <Link key={n.href} href={n.href} aria-current={path === n.href ? 'page' : undefined}>
      {n.label}
      {n.tag && <span className="tag">{n.tag}</span>}
    </Link>
  );

  return (
    <LiveProvider>
      <div className="shell">
        <aside className="side">
          <Link href="/panel" className="brand" aria-label="Mise Admin, ir al panel">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo_mise.svg" alt="" />
            <span>Mise</span>
          </Link>
          <nav className="nav" aria-label="Secciones">
            {NAV.map(item)}
            <div className="nav-group">Lo que viene</div>
            {PREVIEW.map(item)}
            <div className="nav-group">Demo</div>
            <Link href="/vista-dividida">Pantalla dividida</Link>
          </nav>
          <div className="side-foot">
            <LiveDot />
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                clearToken();
                router.replace('/login');
              }}
            >
              Cerrar sesión
            </button>
          </div>
        </aside>
        <main className="main">{children}</main>
      </div>
    </LiveProvider>
  );
}
