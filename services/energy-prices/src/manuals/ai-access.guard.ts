import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { AuthUserDto } from '@energy/shared-types';
import { AiAccessService } from './ai-access.service.js';

/** Runs the IMPORT access check before interceptors (e.g. before multer buffers an upload). */
@Injectable()
export class CanImportGuard implements CanActivate {
  constructor(private readonly access: AiAccessService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const user = ctx.switchToHttp().getRequest<{ user: AuthUserDto }>().user;
    await this.access.assertCanUse(user, 'IMPORT');
    return true;
  }
}
