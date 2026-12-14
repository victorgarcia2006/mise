'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import { API_URL, getToken } from './api';

export type LiveStatus = 'connecting' | 'live' | 'down';
type Fn = (data: any) => void;
interface Bus { status: LiveStatus; on: (event: string, fn: Fn) => () => void }

const EVENTS = ['table.updated', 'ticket.created', 'ticket.updated', 'payment.updated', 'payment.paid', 'summary.updated', 'reconciliation.flagged'];
const Ctx = createContext<Bus>({ status: 'connecting', on: () => () => {} });

/** Una sola conexión Socket.IO (/ws) para toda la sesión; las pantallas se suscriben con `useOn`. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const subs = useRef(new Map<string, Set<Fn>>());

  useEffect(() => {
    const token = getToken();
    if (!token) return;
    const socket = io(`${API_URL}/ws`, { auth: { token }, transports: ['websocket'] });
    const fire = (event: string, data: unknown) => subs.current.get(event)?.forEach((fn) => fn(data));
    socket.on('connect', () => {
      setStatus('live');
      fire('connect', null);
    });
    socket.on('disconnect', () => setStatus('down'));
    socket.on('connect_error', () => setStatus('down'));
    for (const e of EVENTS) socket.on(e, (env: { data: unknown }) => fire(e, env?.data));
    return () => {
      socket.close();
    };
  }, []);

  const on = useCallback((event: string, fn: Fn) => {
    const set = subs.current.get(event) ?? new Set<Fn>();
    set.add(fn);
    subs.current.set(event, set);
    return () => {
      set.delete(fn);
    };
  }, []);

  const value = useMemo(() => ({ status, on }), [status, on]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLiveStatus = () => useContext(Ctx).status;

/** Ejecuta `fn` cada vez que llega `event` (o `connect`, que también cubre las reconexiones). */
export function useOn(event: string, fn: Fn) {
  const { on } = useContext(Ctx);
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => on(event, (d) => ref.current(d)), [on, event]);
}
