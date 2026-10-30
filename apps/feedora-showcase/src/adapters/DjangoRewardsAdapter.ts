import {
  RewardsApiError,
  type AdminScope,
  type BadgeCredential,
  type SharingConsent,
  type SharingPurpose,
  type HistoryResult,
  type IRewardsAdminPort,
  type IRewardsPort,
  type ManagedProgram,
  type OfferDraft,
  type OffersResult,
  type RedeemResult,
  type WalletsResult,
} from '../domain/ports/IRewardsPort';
import type {
  LedgerEntry, Redemption, RedemptionMode, RewardOffer, RewardPolicyDocument, RewardPolicySnapshot, RewardProgram,
} from '../domain/rewards/types';

/** Server ledger over the same session cookie + CSRF transport as the Studio adapter. */
export class DjangoRewardsAdapter implements IRewardsPort, IRewardsAdminPort {
  private csrfToken: string | null = null;

  constructor(
    private readonly baseUrl: string = 'http://localhost:8000',
    private readonly getGuestToken: () => string | null = () => null,
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  private url(path: string): string {
    return `${this.baseUrl.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
  }

  private readHeaders(): Record<string, string> {
    const token = this.getGuestToken();
    return token ? { 'X-Feedora-Guest-Token': token } : {};
  }

  private async mutationHeaders(): Promise<Record<string, string>> {
    if (!this.csrfToken) {
      try {
        const res = await this.fetchImpl(this.url('/api/v1/auth/me/'), { credentials: 'include' });
        const data = await res.json();
        this.csrfToken = data?.csrfToken ?? null;
      } catch {
        // The mutation reports its own error.
      }
    }
    return { 'Content-Type': 'application/json', ...(this.csrfToken ? { 'X-CSRFToken': this.csrfToken } : {}) };
  }

  private async get(path: string): Promise<any> {
    return this.request(path, { method: 'GET', headers: this.readHeaders() });
  }

  private async post(path: string, body: unknown = {}): Promise<any> {
    return this.request(path, { method: 'POST', headers: await this.mutationHeaders(), body: JSON.stringify(body) });
  }

  private async request(path: string, init: RequestInit): Promise<any> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.url(path), { credentials: 'include', ...init });
    } catch {
      throw new RewardsApiError('You appear to be offline.', 0, 'network_error');
    }
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      if (res.status === 403 && /csrf/i.test(String(data?.error ?? data?.detail ?? ''))) this.csrfToken = null;
      throw new RewardsApiError(data?.error || `Rewards request failed (HTTP ${res.status})`, res.status, data?.code);
    }
    return data;
  }

  // ---- IRewardsPort ----
  async getMyWallets(): Promise<WalletsResult> {
    const data = await this.get('/api/v1/rewards/me/');
    return { wallets: data.wallets ?? [], canRedeem: Boolean(data.canRedeem) };
  }

  async getHistory(scopeId?: string, before?: string | null): Promise<HistoryResult> {
    const params = new URLSearchParams();
    if (scopeId) params.set('scopeId', scopeId);
    if (before) params.set('before', before);
    const qs = params.toString();
    const data = await this.get(`/api/v1/rewards/me/history/${qs ? `?${qs}` : ''}`);
    return { entries: data.entries ?? [], nextBefore: data.nextBefore ?? null };
  }

  async getPolicySnapshot(scopeId: string): Promise<RewardPolicySnapshot> {
    return (await this.get(`/api/v1/rewards/policy/?scopeId=${encodeURIComponent(scopeId)}`)).rewardPolicy;
  }

  async listOffers(scopeId: string): Promise<OffersResult> {
    const data = await this.get(`/api/v1/rewards/offers/?scopeId=${encodeURIComponent(scopeId)}`);
    return { offers: data.offers ?? [], redemptionMode: data.redemptionMode ?? 'disabled' };
  }

  async requestRedemption(offerId: number, clientRequestId: string): Promise<RedeemResult> {
    const data = await this.post('/api/v1/rewards/redemptions/', { offerId, clientRequestId });
    return { redemption: data.redemption, replayed: Boolean(data.replayed), balance: Number(data.balance ?? 0) };
  }

  async listMyRedemptions(): Promise<Redemption[]> {
    return (await this.get('/api/v1/rewards/redemptions/')).redemptions ?? [];
  }

  async cancelRedemption(redemptionId: string): Promise<Redemption> {
    return (await this.post(`/api/v1/rewards/redemptions/${redemptionId}/cancel/`)).redemption;
  }

  async exportStatement(): Promise<{ jws: string; kid: string }> {
    const data = await this.get('/api/v1/rewards/me/statement/');
    return { jws: data.jws, kid: data.kid };
  }

  async listPrograms(scopeId: string): Promise<RewardProgram[]> {
    return (await this.get(`/api/v1/rewards/programs/?scopeId=${encodeURIComponent(scopeId)}`)).programs ?? [];
  }

  async exportBadgeCredential(awardId: string): Promise<BadgeCredential> {
    const data = await this.post(`/api/v1/rewards/me/badges/${encodeURIComponent(awardId)}/credential/`);
    return { credential: data.credential, jwt: data.jwt ?? null, signed: Boolean(data.signed) };
  }

  async listConsents(): Promise<SharingConsent[]> {
    return (await this.get('/api/v1/rewards/me/consents/')).consents ?? [];
  }

  async setConsent(purpose: SharingPurpose, scopeId: string, granted: boolean): Promise<SharingConsent[]> {
    return (await this.post('/api/v1/rewards/me/consents/', { purpose, scopeId, granted })).consents ?? [];
  }

  // ---- IRewardsAdminPort ----
  /** Same admin routes for an organisation and (staff only) the platform program. */
  private org(scope: AdminScope, rest: string) {
    return scope === 'platform' ? `/api/v1/platform/rewards/${rest}` : `/api/v1/entities/${scope}/rewards/${rest}`;
  }

  async listManagedPrograms(): Promise<ManagedProgram[]> {
    const data = await this.get('/api/v1/rewards/me/managed/');
    const orgs: ManagedProgram[] = data.organizations ?? [];
    const platform = data.platform
      ? [{ id: 'platform' as const, scopeId: 'platform', name: data.platform.name ?? 'Feedora platform', role: data.platform.role ?? 'staff', personal: false }]
      : [];
    return [...platform, ...orgs];
  }

  async listScopePrograms(scope: AdminScope): Promise<RewardProgram[]> {
    return (await this.get(this.org(scope, 'programs/'))).programs ?? [];
  }

  async getProgram(orgId: AdminScope, programKey = 'recognition') {
    const data = await this.get(this.org(orgId, `policies/${encodeURIComponent(programKey)}/`));
    return { rewardPolicy: data.rewardPolicy, versions: data.versions ?? [] };
  }

  async publishProgram(orgId: AdminScope, document: RewardPolicyDocument, redemptionMode: RedemptionMode, programKey = 'recognition') {
    const data = await this.post(this.org(orgId, `policies/${encodeURIComponent(programKey)}/`), { document, redemptionMode });
    return { rewardPolicy: data.rewardPolicy, versions: data.versions ?? [] };
  }

  async listOrgOffers(orgId: AdminScope): Promise<RewardOffer[]> {
    return (await this.get(this.org(orgId, 'offers/'))).offers ?? [];
  }

  async createOffer(orgId: AdminScope, draft: OfferDraft): Promise<RewardOffer> {
    return (await this.post(this.org(orgId, 'offers/'), draft)).offer;
  }

  async updateOffer(orgId: AdminScope, offerId: number, changes: Partial<OfferDraft>): Promise<RewardOffer> {
    return (await this.post(this.org(orgId, `offers/${offerId}/`), changes)).offer;
  }

  async addCodes(orgId: AdminScope, offerId: number, codes: string[]) {
    const data = await this.post(this.org(orgId, `offers/${offerId}/codes/`), { codes });
    return { added: Number(data.added ?? 0), offer: data.offer as RewardOffer };
  }

  async listPeople(orgId: AdminScope) {
    return (await this.get(this.org(orgId, 'people/'))).people ?? [];
  }

  async grantPoints(orgId: AdminScope, input: { userId: string; points: number; note: string; clientRequestId: string; programKey?: string }): Promise<LedgerEntry> {
    return (await this.post(this.org(orgId, 'grants/'), input)).entry;
  }

  async grantOffer(orgId: AdminScope, input: { userId: string; offerId: number; note: string; clientRequestId: string }): Promise<Redemption> {
    return (await this.post(this.org(orgId, 'grants/'), input)).redemption;
  }

  async listRedemptions(orgId: AdminScope, status?: string): Promise<Redemption[]> {
    return (await this.get(this.org(orgId, `redemptions/${status ? `?status=${status}` : ''}`))).redemptions ?? [];
  }

  async actOnRedemption(orgId: AdminScope, redemptionId: string, action: 'approve' | 'fulfill' | 'reject', note = ''): Promise<Redemption> {
    return (await this.post(this.org(orgId, `redemptions/${redemptionId}/${action}/`), { note })).redemption;
  }

  async listEntries(orgId: AdminScope): Promise<LedgerEntry[]> {
    return (await this.get(this.org(orgId, 'entries/'))).entries ?? [];
  }

  async reverseEntry(orgId: AdminScope, entryId: string, note: string): Promise<LedgerEntry> {
    return (await this.post(this.org(orgId, `transactions/${entryId}/reverse/`), { note })).entry;
  }
}
