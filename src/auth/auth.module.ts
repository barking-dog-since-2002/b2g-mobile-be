import { AuthenticationModule } from '@nestjs/authentication';
import { Module } from '@nestjs/common';
import './auth.types.js';
import { ClerkAuth } from './clerk-auth.provider.js';
import { clerkUsersProvider } from './clerk.client.js';

/**
 * Sign-in with Clerk. Importing it closes every route by default; open one with
 * `@Public()`. Clerk issues the tokens, so no sessions or keys are kept here.
 */
@Module({
  imports: [AuthenticationModule.forRoot({})],
  providers: [clerkUsersProvider, ClerkAuth],
})
export class AuthModule {}
