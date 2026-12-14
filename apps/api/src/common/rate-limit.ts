import { Injectable } from '@nestjs/common';
import { config } from '../config';
import { AppError } from './errors';

/** Ventana deslizante en memoria: por usuario (por minuto) y global (por hora). Un solo proceso, que es lo que desplegamos. */
@Injectable()
export class QrRateLimiter {
  private readonly perUser = new Map<string, number[]>();
  private global: number[] = [];

  consume(userId: string, now = Date.now()): void {
    const minAgo = now - 60_000;
    const hourAgo = now - 3_600_000;
    const mine = (this.perUser.get(userId) ?? []).filter((t) => t > minAgo);
    this.global = this.global.filter((t) => t > hourAgo);

    if (mine.length >= config.qrPerMin) {
      const retry = Math.max(1, Math.ceil((mine[0] + 60_000 - now) / 1000));
      throw new AppError('RATE_LIMITED', `Demasiados cobros seguidos. Espera ${retry} s e inténtalo de nuevo.`, { retryAfterSeconds: retry });
    }
    if (this.global.length >= config.qrPerHour) {
      const retry = Math.max(1, Math.ceil((this.global[0] + 3_600_000 - now) / 1000));
      throw new AppError('RATE_LIMITED', 'Se alcanzó el límite de cobros por hora de la demostración. Inténtalo más tarde.', { retryAfterSeconds: retry });
    }
    mine.push(now);
    this.perUser.set(userId, mine);
    this.global.push(now);
  }

  reset(): void {
    this.perUser.clear();
    this.global = [];
  }
}
