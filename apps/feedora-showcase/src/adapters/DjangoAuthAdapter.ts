import type {
  AuthMode,
  AuthUser,
  ExportDataPayload,
  SignInInput,
  SignUpCreatorInput,
  SignUpRespondentInput,
} from '../domain/authTypes';
import type { IAuthPort, ProfileChanges, ProfileDetails } from '../domain/ports/IAuthPort';

export class DjangoAuthAdapter implements IAuthPort {
  readonly mode: AuthMode = 'django';
  private currentUser: AuthUser | null = null;
  private csrfToken: string | null = null;
  private readonly listeners = new Set<(user: AuthUser | null) => void>();

  constructor(
    private readonly baseUrl: string = 'http://localhost:8000',
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  async init(): Promise<AuthUser | null> {
    try {
      const res = await this.fetchImpl(this.url('/api/v1/auth/me/'), {
        method: 'GET',
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        this.csrfToken = data.csrfToken ?? this.csrfToken;
        if (data.ok && data.authenticated && data.user) {
          this.currentUser = this.mapDjangoUser(data.user);
          this.notify();
          return this.currentUser;
        }
      }
    } catch {
      // Backend may be offline or unauthenticated
    }
    return this.currentUser;
  }

  getCurrentUser(): AuthUser | null {
    return this.currentUser;
  }

  onAuthStateChange(listener: (user: AuthUser | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.currentUser);
    }
  }

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  }

  private mapDjangoUser(raw: Record<string, unknown>, overridePersona?: 'respondent' | 'creator'): AuthUser {
    const persona = (overridePersona || raw.persona || raw.role || 'respondent') as 'respondent' | 'creator';
    const isStaff = Boolean(raw.isStaff || raw.isSuperuser);
    const org = raw.organization as Record<string, string> | undefined;

    return {
      id: String(raw.id || `django-${Date.now()}`),
      email: String(raw.email || ''),
      username: String(raw.username || ''),
      role: persona,
      isStaff,
      displayName: String(raw.displayName || raw.username || raw.email || 'Researcher'),
      avatar: persona === 'creator' ? '🔬' : '🎙️',
      organizationId: org?.id,
      organizationName: org?.name,
      organizationType: org?.type as AuthUser['organizationType'],
      userRoleInOrg: org
        ? org.userRole || (persona === 'creator' ? 'Principal Investigator' : 'Participant')
        : undefined,
      country: org?.country || 'Sri Lanka',
      totalPoints: Number(raw.totalPoints || 0),
      createdAt: String(raw.createdAt || new Date().toISOString()),
      emailVerified: typeof raw.emailVerified === 'boolean' ? raw.emailVerified : undefined,
    };
  }

  async signIn(input: SignInInput): Promise<AuthUser> {
    const role = input.role || 'respondent';

    try {
      const res = await this.fetchImpl(this.url('/api/v1/auth/login/'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identity: input.email.trim(),
          password: input.password || '',
          persona: role,
        }),
        credentials: 'include',
      });

      const data = await res.json().catch(() => null);
      this.csrfToken = data?.csrfToken ?? this.csrfToken;

      if (!res.ok || !data?.ok) {
        const errorMsg = data?.error || `Django login failed with HTTP ${res.status}`;
        throw new Error(errorMsg);
      }

      const user = this.mapDjangoUser(data.user, role);
      this.currentUser = user;
      this.notify();
      return user;
    } catch (err) {
      throw new Error(
        `Django login error: ${(err as Error).message}. Verify Django backend at ${this.baseUrl} is running.`,
      );
    }
  }

  async signUpRespondent(input: SignUpRespondentInput): Promise<AuthUser> {
    try {
      const res = await this.fetchImpl(this.url('/api/v1/auth/register/'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: input.email.trim(),
          password: input.password || 'password123',
          persona: 'respondent',
          displayName: input.displayName || input.email.split('@')[0],
          gender: input.gender,
          ageGroup: input.ageGroup,
          avatar: input.avatar,
        }),
        credentials: 'include',
      });

      const data = await res.json().catch(() => null);
      this.csrfToken = data?.csrfToken ?? this.csrfToken;

      if (!res.ok || !data?.ok) {
        const msg = data?.error || `Django registration failed with HTTP ${res.status}`;
        throw new Error(msg);
      }

      this.currentUser = this.mapDjangoUser(data.user, 'respondent');
      this.notify();
      return this.currentUser;
    } catch (err) {
      throw new Error((err as Error).message);
    }
  }

  async signUpCreator(input: SignUpCreatorInput): Promise<AuthUser> {
    try {
      const res = await this.fetchImpl(this.url('/api/v1/auth/register/'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: input.email.trim(),
          password: input.password || 'password123',
          persona: 'creator',
          firstName: input.firstName,
          lastName: input.lastName,
          displayName: input.displayName || `${input.firstName} ${input.lastName}`.trim(),
          country: input.country,
          bio: input.bio,
        }),
        credentials: 'include',
      });

      const data = await res.json().catch(() => null);
      this.csrfToken = data?.csrfToken ?? this.csrfToken;

      if (!res.ok || !data?.ok) {
        const msg = data?.error || `Django creator registration failed with HTTP ${res.status}`;
        throw new Error(msg);
      }

      this.currentUser = this.mapDjangoUser(data.user, 'creator');
      this.notify();
      return this.currentUser;
    } catch (err) {
      throw new Error((err as Error).message);
    }
  }

  async signOut(): Promise<void> {
    try {
      await this.fetchImpl(this.url('/api/v1/auth/logout/'), {
        method: 'POST',
        headers: this.csrfToken ? { 'X-CSRFToken': this.csrfToken } : undefined,
        credentials: 'include',
      });
    } catch {
      // Ignore network errors on logout
    }
    this.currentUser = null;
    this.notify();
  }

  async exportData(format: 'json' | 'csv' | 'sql'): Promise<ExportDataPayload> {
    return {
      format,
      timestamp: new Date().toISOString(),
      userCount: this.currentUser ? 1 : 0,
      responseCount: 0,
      content: `-- Django API sync state: ${this.baseUrl}\n-- Current user: ${this.currentUser?.username || this.currentUser?.email || 'none'}`,
    };
  }

  // ── Account self-service (M2.4-M2.6) ───────────────────────────────────────

  private async ensureCsrf(): Promise<Record<string, string>> {
    if (!this.csrfToken) {
      try {
        const res = await this.fetchImpl(this.url('/api/v1/auth/me/'), { credentials: 'include' });
        const data = await res.json();
        this.csrfToken = data?.csrfToken ?? null;
      } catch {
        // The request below reports the real error.
      }
    }
    return {
      'Content-Type': 'application/json',
      ...(this.csrfToken ? { 'X-CSRFToken': this.csrfToken } : {}),
    };
  }

  private async postJson(path: string, body: unknown): Promise<any> {
    const res = await this.fetchImpl(this.url(path), {
      method: 'POST',
      headers: await this.ensureCsrf(),
      body: JSON.stringify(body ?? {}),
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    if (data?.csrfToken) this.csrfToken = data.csrfToken;
    if (!res.ok || !data?.ok) {
      const error = new Error(data?.error || `Request failed with HTTP ${res.status}`) as Error & { code?: string; status?: number };
      error.code = data?.code;
      error.status = res.status;
      throw error;
    }
    return data;
  }

  async requestPasswordReset(email: string): Promise<void> {
    await this.postJson('/api/v1/auth/password/reset/', { email: email.trim() });
  }

  async confirmPasswordReset(code: string, newPassword: string): Promise<void> {
    await this.postJson('/api/v1/auth/password/reset/confirm/', { code: code.trim(), newPassword });
  }

  async requestEmailVerification(): Promise<{ alreadyVerified: boolean }> {
    const data = await this.postJson('/api/v1/auth/email/verify/request/', {});
    return { alreadyVerified: Boolean(data.emailVerified) && !data.sent };
  }

  async confirmEmailVerification(code: string): Promise<AuthUser> {
    const data = await this.postJson('/api/v1/auth/email/verify/confirm/', { code: code.trim() });
    this.currentUser = this.mapDjangoUser(data.user, this.currentUser?.role);
    this.notify();
    return this.currentUser;
  }

  async signInWithGoogleIdToken(idToken: string, role: 'respondent' | 'creator' = 'respondent'): Promise<AuthUser> {
    const data = await this.postJson('/api/v1/auth/google/', { idToken, persona: role });
    this.currentUser = this.mapDjangoUser(data.user, role);
    this.notify();
    return this.currentUser;
  }

  async getProfile(): Promise<ProfileDetails> {
    const persona = this.currentUser?.role ?? 'respondent';
    const res = await this.fetchImpl(this.url(`/api/v1/auth/profile/?persona=${persona}`), {
      method: 'GET',
      credentials: 'include',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      const error = new Error(data?.error || `Could not load profile (HTTP ${res.status})`) as Error & { code?: string; status?: number };
      error.code = data?.code;
      error.status = res.status;
      throw error;
    }
    return { persona: data.persona, profile: data.profile ?? {} };
  }

  async updateProfile(changes: ProfileChanges): Promise<AuthUser> {
    const persona = this.currentUser?.role ?? 'respondent';
    const data = await this.postJson('/api/v1/auth/profile/', { persona, ...changes });
    this.currentUser = this.mapDjangoUser(data.user, persona);
    this.notify();
    return this.currentUser;
  }
}
