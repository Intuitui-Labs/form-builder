/**
 * Offline reads for the rewards port: the last wallets, history, offers and
 * policy snapshots (cached by version, only ever growing) come from local
 * storage when the network is unavailable. Writes (redeem, cancel) always go
 * to the server; a redemption is never queued offline.
 */
import type { HistoryResult, IRewardsPort, OffersResult, SharingPurpose, WalletsResult } from '../domain/ports/IRewardsPort';
import type { RewardPolicySnapshot } from '../domain/rewards/types';
import type { KeyValueStorage } from '../domain/receiptVouchers';

const isOffline = (err: unknown) => (err as { status?: number })?.status === 0;

export class CachedRewardsAdapter implements IRewardsPort {
  constructor(
    private readonly inner: IRewardsPort,
    private readonly storage: KeyValueStorage,
    private readonly ownerKey: string,
  ) {}

  private key(kind: string) {
    return `feedora:rewards:v1:${this.ownerKey}:${kind}`;
  }

  private async read<T>(kind: string): Promise<{ value: T; cachedAt: string } | null> {
    try {
      const raw = await this.storage.getItem(this.key(kind));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  private async write(kind: string, value: unknown) {
    try {
      await this.storage.setItem(this.key(kind), JSON.stringify({ value, cachedAt: new Date().toISOString() }));
    } catch {
      // A full cache must never break a live read.
    }
  }

  private async withCache<T extends object>(kind: string, load: () => Promise<T>): Promise<T & { stale?: boolean; cachedAt?: string }> {
    try {
      const value = await load();
      await this.write(kind, value);
      return value;
    } catch (err) {
      if (!isOffline(err)) throw err;
      const cached = await this.read<T>(kind);
      if (!cached) throw err;
      return { ...cached.value, stale: true, cachedAt: cached.cachedAt };
    }
  }

  getMyWallets(): Promise<WalletsResult> {
    return this.withCache('wallets', async () => {
      const result = await this.inner.getMyWallets();
      // Keep each scope's policy snapshot by version for offline estimates.
      for (const w of result.wallets) await this.rememberPolicyVersion(w.scopeId, w.policyVersion);
      return result;
    });
  }

  getHistory(scopeId?: string, before?: string | null): Promise<HistoryResult> {
    if (before) return this.inner.getHistory(scopeId, before);
    return this.withCache(`history:${scopeId ?? 'all'}`, () => this.inner.getHistory(scopeId));
  }

  listOffers(scopeId: string): Promise<OffersResult> {
    return this.withCache(`offers:${scopeId}`, () => this.inner.listOffers(scopeId));
  }

  async getPolicySnapshot(scopeId: string): Promise<RewardPolicySnapshot> {
    try {
      const snapshot = await this.inner.getPolicySnapshot(scopeId);
      await this.storage.setItem(this.policyKey(scopeId, snapshot.version), JSON.stringify(snapshot));
      await this.storage.setItem(this.policyKey(scopeId, 'latest'), snapshot.version);
      return snapshot;
    } catch (err) {
      if (!isOffline(err)) throw err;
      const cached = await this.cachedPolicy(scopeId);
      if (!cached) throw err;
      return cached;
    }
  }

  /** The newest cached snapshot for a scope (or a given version), for offline estimates. */
  async cachedPolicy(scopeId: string, version?: string): Promise<RewardPolicySnapshot | null> {
    try {
      const v = version ?? (await this.storage.getItem(this.policyKey(scopeId, 'latest')));
      if (!v) return null;
      const raw = await this.storage.getItem(this.policyKey(scopeId, v));
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  private policyKey(scopeId: string, version: string) {
    return `feedora:rewards:policy:${scopeId}:${version}`;
  }

  private async rememberPolicyVersion(scopeId: string, version: string) {
    const cached = await this.storage.getItem(this.policyKey(scopeId, version)).catch(() => null);
    if (cached) return;
    try {
      await this.getPolicySnapshot(scopeId);
    } catch {
      // Best effort.
    }
  }

  requestRedemption(offerId: number, clientRequestId: string) {
    return this.inner.requestRedemption(offerId, clientRequestId);
  }

  listMyRedemptions() {
    return this.withCache('redemptions', async () => ({ items: await this.inner.listMyRedemptions() })).then((r) => r.items);
  }

  cancelRedemption(redemptionId: string) {
    return this.inner.cancelRedemption(redemptionId);
  }

  exportStatement() {
    return this.inner.exportStatement();
  }

  listPrograms(scopeId: string) {
    return this.inner.listPrograms(scopeId);
  }

  exportBadgeCredential(awardId: string) {
    return this.inner.exportBadgeCredential(awardId);
  }

  listConsents() {
    return this.inner.listConsents();
  }

  setConsent(purpose: SharingPurpose, scopeId: string, granted: boolean) {
    return this.inner.setConsent(purpose, scopeId, granted);
  }
}
