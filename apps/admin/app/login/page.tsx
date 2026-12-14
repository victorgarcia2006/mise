'use client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, setToken } from '@/lib/api';
import { Notice } from '@/components/ui';

export default function Login() {
  const router = useRouter();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ token: string; user: { role: string } }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
      if (r.user.role !== 'admin') throw new Error('Esa cuenta no es de administrador.');
      setToken(r.token);
      router.replace('/panel');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión.');
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="logo" src="/logo_mise.svg" alt="" />
        <div>
          <h1 style={{ fontSize: '2rem' }}>Mise Admin</h1>
          <p className="muted">El restaurante por dentro.</p>
        </div>
        <div className="field">
          <label htmlFor="u">Usuario</label>
          <input id="u" className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </div>
        <div className="field">
          <label htmlFor="p">Contraseña</label>
          <input id="p" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required autoFocus />
        </div>
        {error && <Notice tone="bad">{error}</Notice>}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </div>
  );
}
