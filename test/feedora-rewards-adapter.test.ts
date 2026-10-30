import { describe, expect, it, vi } from 'vitest';
import { DjangoRewardsAdapter } from '../apps/feedora-showcase/src/adapters/DjangoRewardsAdapter';
import { CachedRewardsAdapter } from '../apps/feedora-showcase/src/adapters/CachedRewardsAdapter';
import { RewardsApiError } from '../apps/feedora-showcase/src/domain/ports/IRewardsPort';

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => { m.set(k, v); } };
}

const wallet = {
  scopeId: 'org-1', scopeType: 'organization', organizationId: 1, name: 'Org', programKey: 'recognition', policyVersion: 'v1',
  redemptionMode: 'organization_catalog', currency: { name: 'Points', emoji: '⭐', color: '#7A4FA8' }, points: 60, balance: 10,
  completedResponses: 1, levelInfo: { level: 1, title: 'New Voice', points: 60, progress: 60, next_title: 'Contributor', points_needed: 40 },
  levelColor: '#64748B', badges: [],
};

describe('DjangoRewardsAdapter', () => {
  it('sends the guest token on reads and CSRF + clientRequestId on redemption', async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url.endsWith('/api/v1/auth/me/')) return jsonResponse({ ok: true, csrfToken: 'tok' });
      if (url.includes('/rewards/redemptions/')) return jsonResponse({ ok: true, replayed: false, balance: 10, redemption: { id: 'r', code: 'C1', status: 'fulfilled' } }, 201);
      return jsonResponse({ ok: true, wallets: [wallet], canRedeem: false });
    });
    const adapter = new DjangoRewardsAdapter('http://srv', () => 'guest-token', fetchImpl as unknown as typeof fetch);
    const wallets = await adapter.getMyWallets();
    expect(wallets.wallets[0]!.balance).toBe(10);
    expect((calls[0]![1]!.headers as Record<string, string>)['X-Feedora-Guest-Token']).toBe('guest-token');
    const redeemed = await adapter.requestRedemption(5, 'req-1');
    expect(redeemed.redemption.code).toBe('C1');
    const redeemCall = calls.find(([u]) => u.includes('/rewards/redemptions/'))!;
    expect((redeemCall[1]!.headers as Record<string, string>)['X-CSRFToken']).toBe('tok');
    expect(JSON.parse(String(redeemCall[1]!.body))).toEqual({ offerId: 5, clientRequestId: 'req-1' });
  });

  it('raises the server error code', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ ok: false, code: 'insufficient_points', error: 'You need 50 points' }, 409));
    const adapter = new DjangoRewardsAdapter('http://srv', () => null, fetchImpl as unknown as typeof fetch);
    await expect(adapter.listOffers('org-1')).rejects.toMatchObject({ code: 'insufficient_points', status: 409 });
  });
});

describe('CachedRewardsAdapter (offline)', () => {
  it('serves the last wallets and policy snapshot when offline, marked stale', async () => {
    let online = true;
    const inner = {
      getMyWallets: vi.fn(async () => {
        if (!online) throw new RewardsApiError('offline', 0, 'network_error');
        return { wallets: [wallet], canRedeem: true };
      }),
      getPolicySnapshot: vi.fn(async () => {
        if (!online) throw new RewardsApiError('offline', 0, 'network_error');
        return { scopeId: 'org-1', version: 'v1', document: { levels: [] } };
      }),
    } as any;
    const cached = new CachedRewardsAdapter(inner, memoryStorage(), 'user:1');
    await cached.getMyWallets();
    online = false;
    const offline = await cached.getMyWallets();
    expect(offline.stale).toBe(true);
    expect(offline.wallets[0]!.points).toBe(60);
    expect((await cached.getPolicySnapshot('org-1')).version).toBe('v1');
  });

  it('does not hide real errors behind the cache', async () => {
    const inner = { getMyWallets: vi.fn(async () => { throw new RewardsApiError('nope', 401, 'authentication_required'); }) } as any;
    await expect(new CachedRewardsAdapter(inner, memoryStorage(), 'u').getMyWallets()).rejects.toMatchObject({ status: 401 });
  });
});
