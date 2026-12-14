import { INestApplication, ValidationPipe } from '@nestjs/common';
import { config } from './config';

/** Configuración común a main.ts y a las pruebas e2e. */
export function setup(app: INestApplication) {
  app.setGlobalPrefix('api/v1', { exclude: ['webhooks/pey'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Orígenes fijos, sin comodín (contrato §1). Sin lista no se envía Access-Control-Allow-Origin a nadie.
  app.enableCors({
    origin: config.corsOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Demo-Reset-Token'],
    exposedHeaders: ['x-request-id'],
    maxAge: 600,
  });
}
