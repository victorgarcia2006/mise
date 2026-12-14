import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'TABLE_ALREADY_OPEN'
  | 'ORDER_NOT_OPEN'
  | 'LINE_ALREADY_SENT'
  | 'LINES_NOT_SENT'
  | 'INVALID_STATE'
  | 'BILL_NOT_PAYABLE'
  | 'BILL_NOT_VOIDABLE'
  | 'PAYMENT_IN_PROGRESS'
  | 'AMOUNT_OVER_LIMIT'
  | 'RATE_LIMITED'
  | 'PEY_REJECTED'
  | 'PEY_UNAVAILABLE'
  | 'PRINTER_UNAVAILABLE'
  | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TABLE_ALREADY_OPEN: 409,
  ORDER_NOT_OPEN: 409,
  LINE_ALREADY_SENT: 409,
  LINES_NOT_SENT: 409,
  INVALID_STATE: 409,
  BILL_NOT_PAYABLE: 409,
  BILL_NOT_VOIDABLE: 409,
  PAYMENT_IN_PROGRESS: 409,
  AMOUNT_OVER_LIMIT: 422,
  RATE_LIMITED: 429,
  PEY_REJECTED: 502,
  PEY_UNAVAILABLE: 503,
  PRINTER_UNAVAILABLE: 503,
  INTERNAL: 500,
};

export class AppError extends HttpException {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly extra: Record<string, unknown> = {},
  ) {
    super({ code, message }, STATUS[code]);
  }
}

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  429: 'RATE_LIMITED',
};

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request & { requestId?: string }, res: Response, next: NextFunction) {
    req.requestId = randomUUID();
    res.setHeader('x-request-id', req.requestId);
    next();
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    const req = http.getRequest<Request & { requestId?: string }>();
    const requestId = req.requestId;

    let status = 500;
    let code: ErrorCode = 'INTERNAL';
    let message = 'Error interno. Intenta de nuevo.';
    let extra: Record<string, unknown> = {};

    if (exception instanceof AppError) {
      status = exception.getStatus();
      code = exception.code;
      const body = exception.getResponse() as { message: string };
      message = body.message;
      extra = exception.extra;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = CODE_BY_STATUS[status] ?? 'INTERNAL';
      const body = exception.getResponse() as string | { message?: string | string[] };
      const raw = typeof body === 'string' ? body : body.message;
      message = Array.isArray(raw) ? raw.join('; ') : (raw ?? exception.message);
      if (status === 404) message = 'No encontrado.';
      if (status === 401) message = 'Inicia sesión para continuar.';
    } else {
      this.log.error(`[${requestId}] ${exception instanceof Error ? (exception.stack ?? exception.message) : String(exception)}`);
    }

    res.status(status).json({ error: { code, message, requestId, ...extra } });
  }
}
