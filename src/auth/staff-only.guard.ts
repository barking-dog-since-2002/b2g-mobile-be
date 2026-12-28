import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import type { AuthUser } from './auth.types.js';

/**
 * `@UseGuards(StaffOnlyGuard)`: 403 for students. Runs after the global sign-in
 * guard, which sets `request.user` (AuthenticationContext only starts after guards).
 */
@Injectable()
export class StaffOnlyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: AuthUser | null }>();
    return user?.role === 'staff';
  }
}
