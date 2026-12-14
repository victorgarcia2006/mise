import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { config } from './config';
import { setup } from './setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  setup(app);
  await app.listen(config.port, '0.0.0.0');
  new Logger('Bootstrap').log(`API en http://localhost:${config.port}/api/v1 (CORS: ${config.corsOrigins.length ? config.corsOrigins.join(', ') : 'ningún origen web'})`);
}
void bootstrap();
