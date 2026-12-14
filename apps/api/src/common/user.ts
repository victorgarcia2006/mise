import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthUser } from './auth';

/** El usuario autenticado por JwtAuthGuard. */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<{ user: AuthUser }>().user;
});
