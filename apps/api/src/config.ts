import 'dotenv/config';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

const int = (v: string | undefined, d: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? n : d;
};

/** Tope absoluto de CADA cobro CoDi (cada QR) en centavos: 10000 = $100 (contrato D5, subido el 15-dic). El entorno solo puede bajarlo. */
export const PAY_LIMIT_HARD_CENTS = 10000;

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

const peySimulate = env.PEY_SIMULATE === 'true';
if (peySimulate && isProd) throw new Error('PEY_SIMULATE no puede activarse en producción: simularía cobros que no existen.');

export const config = {
  isProd,
  port: int(env.PORT, 3000),
  mongoUri: env.MONGODB_URI ?? 'mongodb://127.0.0.1:27017/mise',
  jwtSecret: env.JWT_SECRET ?? 'solo-desarrollo-no-usar-en-produccion',
  corsOrigins,
  demoMode: env.DEMO_MODE === 'true',
  /** Token del Print Agent (namespace /agent). Vacío = el agente no puede conectarse. */
  agentToken: env.AGENT_TOKEN ?? '',
  /** Nombre que sale en el encabezado de los tickets. */
  printRestaurant: env.PRINT_RESTAURANT ?? 'Mise Demo',
  /** Página de códigos de los acentos: PC858 (con euro), PC850 o ASCII (los quita). */
  printCodePage: (['PC858', 'PC850', 'ASCII'].includes(env.PRINT_CODE_PAGE ?? '') ? env.PRINT_CODE_PAGE : 'PC858') as 'PC858' | 'PC850' | 'ASCII',
  demoResetToken: env.DEMO_RESET_TOKEN ?? '',
  adminUsername: env.ADMIN_USERNAME ?? 'admin',
  adminPassword: env.ADMIN_PASSWORD ?? 'mise-admin-dev',
  seedOnStart: env.SEED_ON_START !== 'false',
  pey: {
    apiKey: env.PEY_API_KEY ?? '',
    webhookSecret: env.PEY_WEBHOOK_SECRET ?? '',
    baseUrl: (env.PEY_BASE_URL ?? 'https://api.pey.mx').replace(/\/+$/, ''),
    bankAccountId: env.PEY_BANK_ACCOUNT_ID || undefined,
    /** Solo desarrollo: cliente falso que no llama a pey y permite "pagar" con /dev/pay. */
    simulate: peySimulate,
  },
  qrPerMin: int(env.QR_RATE_LIMIT_PER_MIN, 12),
  qrPerHour: int(env.QR_RATE_LIMIT_PER_HOUR, 80),
  payLimitCents: Math.min(int(env.PEY_MAX_AMOUNT_CENTS, PAY_LIMIT_HARD_CENTS), PAY_LIMIT_HARD_CENTS),
};
