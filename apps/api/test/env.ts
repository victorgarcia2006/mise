// Se carga antes de cualquier import (jest setupFiles): config.ts lee process.env al importarse.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.MONGODB_URI_TEST ?? 'mongodb://127.0.0.1:27017/mise_test';
process.env.JWT_SECRET = 'secreto-solo-para-pruebas';
process.env.CORS_ORIGINS = 'http://localhost:8080';
process.env.DEMO_MODE = 'true';
process.env.DEMO_RESET_TOKEN = 'token-de-reinicio-de-pruebas';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'clave-de-pruebas-1';
process.env.SEED_ON_START = 'true';
process.env.PEY_MAX_AMOUNT_CENTS = '999999'; // debe quedar recortado a 10000
process.env.PEY_WEBHOOK_SECRET = 'whsec_' + Buffer.from('secreto-de-webhook-solo-para-pruebas-0123').toString('base64');
process.env.AGENT_TOKEN = 'token-del-agente-de-pruebas';
