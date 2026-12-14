'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { useLiveStatus } from '@/lib/live';

export function Pill({ tone, children }: { tone: 'free' | 'info' | 'warn' | 'ok' | 'bad'; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function LiveDot() {
  const s = useLiveStatus();
  const text = s === 'live' ? 'En vivo' : s === 'down' ? 'Sin conexión, reintentando' : 'Conectando…';
  return (
    <span className="live" data-s={s} role="status">
      <i aria-hidden /> {text}
    </span>
  );
}

export function Notice({ tone = 'warn', children }: { tone?: 'warn' | 'bad' | 'ok'; children: ReactNode }) {
  return (
    <p className={`notice ${tone === 'bad' ? 'notice-bad' : tone === 'ok' ? 'notice-ok' : ''}`} role={tone === 'bad' ? 'alert' : undefined}>
      {children}
    </p>
  );
}

/** La insignia obligatoria de las vistas con datos de ejemplo (contrato §3, PRODUCT.md). */
export function PreviewBadge({ label }: { label?: string }) {
  return <Notice tone="warn">{label ?? 'Vista previa de Mise · datos de ejemplo'}</Notice>;
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </header>
  );
}

/** Reloj de un minuto: refresca los "hace 3 min" sin pedir datos. */
export function useMinute() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return now;
}
