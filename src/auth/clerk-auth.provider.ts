import { type User, verifyToken } from '@clerk/backend';
import {
  isClerkAPIResponseError,
  TokenVerificationError,
  TokenVerificationErrorReason,
} from '@clerk/backend/errors';
import {
  AuthenticationError,
  AuthenticationProvider,
  AuthenticationRegistry,
  type AuthenticationResult,
} from '@nestjs/authentication';
import {
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import type { AuthUser } from './auth.types.js';
import { CLERK_USERS, type ClerkUsers } from './clerk.client.js';

/** Failures on our side or Clerk's, not a bad token: the app should retry, not sign out. */
const UNAVAILABLE_REASONS: string[] = [
  TokenVerificationErrorReason.RemoteJWKFailedToLoad,
  TokenVerificationErrorReason.RemoteJWKInvalid,
  TokenVerificationErrorReason.RemoteJWKMissing,
  TokenVerificationErrorReason.JWKFailedToResolve,
  TokenVerificationErrorReason.InvalidSecretKey,
  TokenVerificationErrorReason.LocalJWKMissing,
];

/**
 * Signs requests in with the app's Clerk session token (`Authorization: Bearer`).
 * Only the user ID is taken from the token. Email and role are read from Clerk on
 * every request, so a role change or a deleted user takes effect at once.
 * Never log the token or the email.
 */
@Injectable()
export class ClerkAuth extends AuthenticationProvider<AuthUser> {
  private readonly logger = new Logger(ClerkAuth.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    @Inject(CLERK_USERS) private readonly users: ClerkUsers | null,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  async authenticate(
    context: ExecutionContext,
  ): Promise<AuthenticationResult<AuthUser> | null> {
    if (!this.users)
      throw new ServiceUnavailableException('Sign-in is not set up');

    const token = /^Bearer (\S+)$/i.exec(
      this.header(context, 'authorization') ?? '',
    )?.[1];
    if (!token) return null; // the guard answers 401

    const userId = await this.verify(token);
    const user = await this.loadUser(this.users, userId);
    if (user.banned) throw invalidToken();
    return { user: toAuthUser(user) };
  }

  challenge(): string {
    return 'Bearer';
  }

  private async verify(token: string): Promise<string> {
    try {
      const claims = await verifyToken(token, {
        secretKey: this.config.get('CLERK_SECRET_KEY', { infer: true }),
        jwtKey: this.config.get('CLERK_JWT_KEY', { infer: true }),
      });
      // Clerk's own `authorizedParties` check also rejects tokens without `azp`,
      // which a native app has no web origin to fill in. Browser tokens have it.
      const origins = this.config.get('CORS_ORIGINS', { infer: true });
      if (claims.azp && !origins.includes(claims.azp)) throw invalidToken();
      return claims.sub;
    } catch (error) {
      if (
        error instanceof TokenVerificationError &&
        UNAVAILABLE_REASONS.includes(error.reason)
      ) {
        this.logger.error(`Clerk token check unavailable: ${error.reason}`);
        throw unavailable();
      }
      if (
        error instanceof TokenVerificationError ||
        error instanceof AuthenticationError
      ) {
        throw invalidToken();
      }
      throw error;
    }
  }

  private async loadUser(users: ClerkUsers, userId: string): Promise<User> {
    try {
      return await users.getUser(userId);
    } catch (error) {
      const status = isClerkAPIResponseError(error) ? error.status : undefined;
      if (status === 404) throw invalidToken(); // deleted
      this.logger.error(`Clerk user lookup failed (${status ?? 'no answer'})`);
      throw unavailable();
    }
  }
}

const invalidToken = () => new AuthenticationError('Invalid or expired token');
const unavailable = () =>
  new ServiceUnavailableException('Sign-in is temporarily unavailable');

export function toAuthUser(
  user: Pick<User, 'id' | 'primaryEmailAddress' | 'publicMetadata'>,
): AuthUser {
  const email = user.primaryEmailAddress;
  return {
    id: user.id,
    email: email?.emailAddress.toLowerCase() ?? null,
    emailVerified: email?.verification?.status === 'verified',
    // Public metadata can only be written with the secret key or in Clerk's
    // dashboard. (`unsafeMetadata` is writable by the user: never read it here.)
    role: user.publicMetadata.role === 'staff' ? 'staff' : 'student',
  };
}
