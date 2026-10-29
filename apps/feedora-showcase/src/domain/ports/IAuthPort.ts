import type {
  AuthUser,
  SignInInput,
  SignUpCreatorInput,
  SignUpRespondentInput,
} from '../authTypes';

/**
 * Port boundary for Authentication & Identity Management.
 *
 * Implemented by:
 *   1. LocalAuthAdapter    (In-memory / SQLite — instant zero-config)
 *   2. SupabaseAuthAdapter (Supabase Auth + Postgres — cloud sync)
 *   3. DjangoAuthAdapter   (Direct HTTP to Gihini's Django server)
 */
export interface IAuthPort {
  /** Initialize or restore existing session. */
  init(): Promise<AuthUser | null>;

  /** Register a new Form Respondent account. */
  signUpRespondent(input: SignUpRespondentInput): Promise<AuthUser>;

  /** Register a new Form Creator / Researcher account. */
  signUpCreator(input: SignUpCreatorInput): Promise<AuthUser>;

  /** Sign in with email, password and optional role. */
  signIn(input: SignInInput): Promise<AuthUser>;

  /** Sign out the current user. */
  signOut(): Promise<void>;

  /** Return the currently authenticated user if any. */
  getCurrentUser(): AuthUser | null;

  /** Subscribe to authentication state transitions. */
  onAuthStateChange(listener: (user: AuthUser | null) => void): () => void;

  // ── Optional account self-service (Django adapter, M2.4-M2.6 endpoints) ──

  /** E-mail a reset code. Resolves the same way whether or not the account exists. */
  requestPasswordReset?(email: string): Promise<void>;

  /** Finish a reset with the 'uid:token' code from the e-mail. */
  confirmPasswordReset?(code: string, newPassword: string): Promise<void>;

  /** E-mail a 6-digit verification code to the signed-in user. */
  requestEmailVerification?(): Promise<{ alreadyVerified: boolean }>;

  /** Confirm the 6-digit code; resolves with the refreshed user. */
  confirmEmailVerification?(code: string): Promise<AuthUser>;

  /**
   * Exchange a Google ID token from the native Google Sign-In SDK for a Feedora
   * session (POST /api/v1/auth/google/, M4). The SDK itself is not installed yet:
   * it needs a dev build (not Expo Go) and the OAuth client IDs.
   */
  signInWithGoogleIdToken?(idToken: string, role?: 'respondent' | 'creator'): Promise<AuthUser>;

  /** Read the signed-in user's editable profile fields. */
  getProfile?(): Promise<ProfileDetails>;

  /** Update the signed-in user's profile (allow-listed fields only). */
  updateProfile?(changes: ProfileChanges): Promise<AuthUser>;
}

export interface ProfileDetails {
  readonly persona: 'respondent' | 'creator';
  readonly profile: ProfileChanges;
}

/** The optional self-service subset of IAuthPort that account screens use. */
export type AccountSelfServicePort = Pick<
  IAuthPort,
  | 'requestPasswordReset'
  | 'confirmPasswordReset'
  | 'requestEmailVerification'
  | 'confirmEmailVerification'
  | 'getProfile'
  | 'updateProfile'
  | 'signInWithGoogleIdToken'
>;

export interface ProfileChanges {
  readonly displayName?: string;
  readonly avatar?: string;
  readonly company?: string;
  /** Creator only. */
  readonly bio?: string;
  /** Creator only; http(s) URL. */
  readonly website?: string;
  /** Respondent only; one of the server's gender choices. */
  readonly gender?: string;
  /** Respondent only; one of the server's age-group choices. */
  readonly ageGroup?: string;
}

/** Export is a data lifecycle concern, not an identity operation. */
export interface IUserDataExportPort {
  exportData(format: 'json' | 'csv' | 'sql'): Promise<import('../authTypes').ExportDataPayload>;
}
