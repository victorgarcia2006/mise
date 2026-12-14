import 'dotenv/config';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

const int = (v: string | undefined, d: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : d;
};

/** Tope absoluto del cobro CoDi en centavos (contrato D5: 5000, siempre). El entorno solo puede bajarlo. */
export const PAY_LIMIT_HARD_CENTS = 5000;

const corsOrigins = (env.CORS_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (corsOrigins.includes('*')) {
  throw new Error('CORS_ORIGINS no admite comodín (*): lista los orígenes exactos.');
}
if (isProd) {
  const missing = ['JWT_SECRET', 'MONGODB_URI', 'ADMIN_PASSWORD'].filter((k) => !env[k]);
  if (missing.length) throw new Error(`Faltan variables de entorno en producción: ${missing.join(', ')}`);
  if (corsOrigins.length === 0) throw new Error('CORS_ORIGINS no puede estar vacío en producción.');
}

export const config = {
  isProd,
  port: int(env.PORT, 3000),
  mongoUri: env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/mise',
  jwtSecret: env.JWT_SECRET ?? 'solo-desarrollo-no-usar-en-produccion',
  corsOrigins,
  demoMode: env.DEMO_MODE === 'true',
  demoResetToken: env.DEMO_RESET_TOKEN ?? '',
  adminUsername: env.ADMIN_USERNAME ?? 'admin',
  adminPassword: env.ADMIN_PASSWORD ?? 'mise-admin-dev',
  seedOnStart: env.SEED_ON_START !== 'false',
  payLimitCents: Math.min(int(env.PEY_MAX_AMOUNT_CENTS, PAY_LIMIT_HARD_CENTS), PAY_LIMIT_HARD_CENTS),
};
