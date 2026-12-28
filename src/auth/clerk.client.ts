import { type ClerkClient, createClerkClient } from '@clerk/backend';
import type { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';

export const CLERK_USERS = Symbol('CLERK_USERS');

/** The one part of Clerk's Backend API we use; tests replace it. */
export type ClerkUsers = Pick<ClerkClient['users'], 'getUser'>;

/** Null when CLERK_SECRET_KEY is unset. */
export const clerkUsersProvider: Provider = {
  provide: CLERK_USERS,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>): ClerkUsers | null => {
    const secretKey = config.get('CLERK_SECRET_KEY', { infer: true });
    return secretKey
      ? createClerkClient({ secretKey, telemetry: { disabled: true } }).users
      : null;
  },
};
