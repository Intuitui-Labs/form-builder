import { describe, expect, it } from 'vitest';
import { DjangoAuthAdapter } from '../apps/feedora-showcase/src/adapters/DjangoAuthAdapter';

type Call = { url: string; init?: RequestInit };

function fakeFetch(routes: Record<string, (init?: RequestInit) => { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const path = new URL(url).pathname;
    const handler = routes[path];
    const result = handler ? handler(init) : { status: 404, body: { ok: false, error: 'not found' } };
    const status = result.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: new Headers(),
      json: async () => result.body,
      text: async () => JSON.stringify(result.body),
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const meCsrf = () => ({ body: { ok: true, authenticated: false, user: null, csrfToken: 'csrf-1' } });

describe('DjangoAuthAdapter account self-service', () => {
  it('sends the CSRF token and the reset code to the confirm endpoint', async () => {
    const { impl, calls } = fakeFetch({
      '/api/v1/auth/me/': meCsrf,
      '/api/v1/auth/password/reset/confirm/': () => ({ body: { ok: true, reset: true } }),
    });
    const adapter = new DjangoAuthAdapter('http://api.test', impl);
    await adapter.confirmPasswordReset(' MQ:abc-123 ', 'BrandNewPass456!');
    const post = calls.find((c) => c.url.endsWith('/password/reset/confirm/'))!;
    expect((post.init?.headers as Record<string, string>)['X-CSRFToken']).toBe('csrf-1');
    expect(JSON.parse(String(post.init?.body))).toEqual({ code: 'MQ:abc-123', newPassword: 'BrandNewPass456!' });
  });

  it('surfaces the API error code', async () => {
    const { impl } = fakeFetch({
      '/api/v1/auth/me/': meCsrf,
      '/api/v1/auth/email/verify/confirm/': () => ({ status: 400, body: { ok: false, code: 'invalid_code', error: 'That code is not right.' } }),
    });
    const adapter = new DjangoAuthAdapter('http://api.test', impl);
    await expect(adapter.confirmEmailVerification('000000')).rejects.toMatchObject({ code: 'invalid_code', status: 400 });
  });

  it('maps emailVerified and keeps the persona on Google sign-in', async () => {
    const { impl, calls } = fakeFetch({
      '/api/v1/auth/me/': meCsrf,
      '/api/v1/auth/google/': () => ({
        status: 201,
        body: { ok: true, created: true, csrfToken: 'csrf-2', user: { id: 9, email: 'p@gmail.com', persona: 'respondent', emailVerified: true } },
      }),
    });
    const adapter = new DjangoAuthAdapter('http://api.test', impl);
    const user = await adapter.signInWithGoogleIdToken('header.payload.sig');
    expect(user.emailVerified).toBe(true);
    expect(user.role).toBe('respondent');
    expect(adapter.getCurrentUser()?.id).toBe('9');
    expect(JSON.parse(String(calls.at(-1)?.init?.body))).toEqual({ idToken: 'header.payload.sig', persona: 'respondent' });
  });

  it('reads the editable profile for the current persona', async () => {
    const { impl, calls } = fakeFetch({
      '/api/v1/auth/profile/': () => ({ body: { ok: true, persona: 'respondent', profile: { displayName: 'Pat', gender: 'NS' } } }),
    });
    const adapter = new DjangoAuthAdapter('http://api.test', impl);
    await expect(adapter.getProfile()).resolves.toEqual({ persona: 'respondent', profile: { displayName: 'Pat', gender: 'NS' } });
    expect(calls[0]!.url).toContain('persona=respondent');
  });
});
