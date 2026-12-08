import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthUserDto } from '@energy/shared-types';

/** Injects the authenticated user (set by JwtStrategy) into a handler. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUserDto =>
    ctx.switchToHttp().getRequest<{ user: AuthUserDto }>().user,
);
