export type Role = 'student' | 'staff';

/** The signed-in person, loaded from Clerk on every private request. */
export interface AuthUser {
  /** Clerk user ID (`user_...`). */
  id: string;
  /** Primary email, lowercase; null when the account has none. */
  email: string | null;
  /** Whether Clerk has verified that primary email. */
  emailVerified: boolean;
  role: Role;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthUser;
  }
}
