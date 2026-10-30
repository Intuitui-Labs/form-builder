/**
 * Rewards: one wallet per scope (platform and each organisation, never summed),
 * pending estimates from the outbox, history from the server ledger, vouchers
 * kept on the device, and the redeem flow. Native RN, no webviews.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ActionButton, AppPage, BrandHeader, LevelProgress, Panel, SectionHeading, Tag } from '../components/FeedoraUi';
import { Notice, describeAccountError } from '../components/AccountFormKit';
import { listReceipts, type StoredReceipt } from '../domain/receiptVouchers';
import { describeEntry, formatPoints } from '../domain/rewards/renderAsset';
import { pendingTotalsByScope } from '../domain/rewards/pending';
import {
  REDEMPTION_STATUS_LABEL, describeRedeemBlock, newClientRequestId, redeemBlock,
} from '../domain/rewards/redeem';
import type { LedgerEntry, PendingEntry, Redemption, RewardOffer, Wallet } from '../domain/rewards/types';
import { store, useFeedora } from '../feedora';
import { colors, radii } from '../theme';

interface Confirming { offer: RewardOffer; requestId: string }

export default function RewardsScreen() {
  const { authUser, rewardsPort, rewardsAdminPort, receiptOwnerKey, readPendingEntries, version } = useFeedora();
  const signedIn = Boolean(authUser);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scopeId, setScopeId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingEntry[]>([]);
  const [receipts, setReceipts] = useState<StoredReceipt[]>([]);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [offers, setOffers] = useState<RewardOffer[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [managesPrograms, setManagesPrograms] = useState(false);
  const loadId = useRef(0);

  const loadAll = useCallback(async () => {
    const id = ++loadId.current;
    setLoading(true);
    setError(null);
    const [walletsRes, pendingRes, receiptsRes, redemptionsRes, managedRes] = await Promise.allSettled([
      rewardsPort.getMyWallets(),
      readPendingEntries(),
      listReceipts(store, receiptOwnerKey),
      signedIn ? rewardsPort.listMyRedemptions() : Promise.resolve([] as Redemption[]),
      signedIn ? rewardsAdminPort.listManagedPrograms() : Promise.resolve([]),
    ]);
    if (id !== loadId.current) return;
    if (walletsRes.status === 'fulfilled') {
      setWallets(walletsRes.value.wallets);
      setStale(Boolean(walletsRes.value.stale));
    } else {
      setError(describeAccountError(walletsRes.reason));
    }
    if (pendingRes.status === 'fulfilled') setPending(pendingRes.value);
    if (receiptsRes.status === 'fulfilled') setReceipts(receiptsRes.value);
    if (redemptionsRes.status === 'fulfilled') setRedemptions(redemptionsRes.value);
    setManagesPrograms(managedRes.status === 'fulfilled' && managedRes.value.length > 0);
    setLoading(false);
  }, [rewardsPort, rewardsAdminPort, readPendingEntries, receiptOwnerKey, signedIn]);

  // Reload on focus and whenever a submit lands (version bumps).
  useFocusEffect(useCallback(() => { void loadAll(); }, [loadAll, version]));

  const pendingByScope = useMemo(() => pendingTotalsByScope(pending), [pending]);
  const scopeIds = useMemo(() => {
    const ids = wallets.map((w) => w.scopeId);
    for (const p of pending) if (p.scopeId && !ids.includes(p.scopeId)) ids.push(p.scopeId);
    return ids;
  }, [wallets, pending]);
  const activeScope = scopeId && scopeIds.includes(scopeId) ? scopeId : scopeIds[0] ?? null;
  const wallet = wallets.find((w) => w.scopeId === activeScope);

  // Scope-dependent reads: history and the offer catalogue.
  useEffect(() => {
    if (!activeScope) return;
    let active = true;
    setEntries([]);
    setNextBefore(null);
    rewardsPort.getHistory(activeScope).then((res) => {
      if (!active) return;
      setEntries(res.entries);
      setNextBefore(res.nextBefore);
    }).catch(() => undefined);
    rewardsPort.listOffers(activeScope).then((res) => {
      if (active) setOffers(res.offers);
    }).catch(() => active && setOffers([]));
    return () => { active = false; };
  }, [activeScope, rewardsPort, version]);

  const loadMore = async () => {
    if (!activeScope || !nextBefore) return;
    try {
      const res = await rewardsPort.getHistory(activeScope, nextBefore);
      setEntries((prev) => [...prev, ...res.entries]);
      setNextBefore(res.nextBefore);
    } catch (err) {
      setNotice({ tone: 'error', text: describeAccountError(err) });
    }
  };

  const redeem = async () => {
    if (!confirming) return;
    setBusy(true);
    setNotice(null);
    try {
      // The same request id is reused if the person taps again, so a retry never pays twice.
      const res = await rewardsPort.requestRedemption(confirming.offer.id, confirming.requestId);
      setConfirming(null);
      setNotice({
        tone: 'success',
        text: res.redemption.code
          ? `Redeemed ${res.redemption.offerTitle}. Your code: ${res.redemption.code}`
          : `Requested ${res.redemption.offerTitle}. The organisation will confirm it.`,
      });
      await loadAll();
      if (activeScope) setOffers((await rewardsPort.listOffers(activeScope)).offers);
    } catch (err) {
      setNotice({ tone: 'error', text: describeAccountError(err) });
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (r: Redemption) => {
    setBusy(true);
    try {
      await rewardsPort.cancelRedemption(r.id);
      setNotice({ tone: 'success', text: `Cancelled. ${r.pointsCost} points are back in your balance.` });
      await loadAll();
    } catch (err) {
      setNotice({ tone: 'error', text: describeAccountError(err) });
    } finally {
      setBusy(false);
    }
  };

  const scopeName = (id: string) => wallets.find((w) => w.scopeId === id)?.name ?? (id === 'platform' ? 'Feedora' : 'Organisation');
  const scopeRedemptions = redemptions.filter((r) => r.scopeId === activeScope);
  const scopeReceipts = receipts.filter((r) => !activeScope || r.scopeId === activeScope);

  return (
    <AppPage>
      <BrandHeader
        eyebrow="Rewards"
        title="Your rewards"
        subtitle="Each organisation keeps its own points. They are never added together."
      />
      {stale ? <Notice tone="info" text="Offline: showing what you had last time. Pending answers sync when you are back online." /> : null}
      <Notice tone="error" text={error} />
      <Notice tone={notice?.tone ?? 'info'} text={notice?.text} />
      {managesPrograms ? (
        <ActionButton label="Manage reward programs" secondary compact onPress={() => router.navigate('/rewards-admin' as never)} />
      ) : null}

      {loading && wallets.length === 0 ? <ActivityIndicator color={colors.primaryDeep} style={{ marginVertical: 24 }} /> : null}

      {scopeIds.length > 1 ? (
        <View style={styles.scopeRow} accessibilityRole="tablist">
          {scopeIds.map((id) => {
            const selected = id === activeScope;
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setScopeId(id)}
                style={[styles.scopeChip, selected && styles.scopeChipSelected]}
              >
                <Text style={[styles.scopeChipText, selected && styles.scopeChipTextSelected]}>{scopeName(id)}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {activeScope ? (
        <Panel>
          {wallet ? (
            <>
              <Text style={styles.walletName}>{wallet.name}</Text>
              <View style={styles.amountRow}>
                <View style={styles.amount}>
                  <Text style={[styles.amountValue, { color: wallet.currency.color }]}>
                    {wallet.balance.toLocaleString()} {wallet.currency.emoji}
                  </Text>
                  <Text style={styles.amountLabel}>{wallet.currency.name} to spend</Text>
                </View>
                <View style={styles.amount}>
                  <Text style={styles.amountValueMuted}>{wallet.points.toLocaleString()}</Text>
                  <Text style={styles.amountLabel}>earned in total</Text>
                </View>
              </View>
              {pendingByScope[activeScope] ? (
                <Text style={styles.pending}>+{pendingByScope[activeScope]} pending (estimate, confirmed when it syncs)</Text>
              ) : null}
              <LevelProgress standing={{ ...wallet.levelInfo, color: wallet.levelColor }} totalPoints={wallet.points} compact />
              {wallet.badges.some((b) => b.earned) ? (
                <View style={styles.badges}>
                  {wallet.badges.filter((b) => b.earned).map((b) => (
                    <Tag key={b.id} tone="gold">{`${b.icon} ${b.label}`}</Tag>
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <Text style={styles.muted}>
              {`+${pendingByScope[activeScope] ?? 0} pending in ${scopeName(activeScope)}. It appears here once your answers sync.`}
            </Text>
          )}
        </Panel>
      ) : !loading ? (
        <Panel>
          <Text style={styles.muted}>Answer a survey to start earning. Your points show up here, per organisation.</Text>
        </Panel>
      ) : null}

      {pending.filter((p) => p.scopeId === activeScope).length ? (
        <>
          <SectionHeading title="Waiting to sync" />
          <Panel>
            {pending.filter((p) => p.scopeId === activeScope).map((p) => (
              <View key={p.submissionId} style={styles.row}>
                <Text style={styles.rowTitle}>{p.surveyTitle}</Text>
                <Text style={styles.rowDetail}>
                  {p.needsAction ? 'Could not be sent. Open the survey tab to retry.' : `About ${p.estimatedPoints} points (estimate)`}
                </Text>
              </View>
            ))}
          </Panel>
        </>
      ) : null}

      {wallet && offers.length ? (
        <>
          <SectionHeading title="Rewards you can redeem" detail={`Spending lowers what you can spend, not your level.`} />
          <Panel>
            {offers.map((offer) => {
              const block = redeemBlock({ wallet, offer, signedIn, online: !stale, myRedemptions: redemptions });
              const isConfirming = confirming?.offer.id === offer.id;
              return (
                <View key={offer.id} style={styles.offer}>
                  <Text style={styles.rowTitle}>{`${offer.emoji || '🎁'} ${offer.title}`}</Text>
                  {offer.description ? <Text style={styles.rowDetail}>{offer.description}</Text> : null}
                  <Text style={styles.rowDetail}>
                    {`${offer.pointsCost} ${wallet.currency.emoji}${offer.available != null ? ` · ${offer.available} left` : ''}`}
                  </Text>
                  {isConfirming ? (
                    <View style={styles.confirm}>
                      <Text style={styles.rowDetail}>
                        {`Spend ${offer.pointsCost} ${wallet.currency.name.toLowerCase()} on this? Your balance will be ${wallet.balance - offer.pointsCost}.`}
                      </Text>
                      {offer.termsText ? <Text style={styles.terms}>{offer.termsText}</Text> : null}
                      <View style={styles.actions}>
                        <ActionButton label={busy ? 'Redeeming…' : 'Yes, redeem'} onPress={redeem} disabled={busy} compact />
                        <ActionButton label="Not now" secondary compact onPress={() => setConfirming(null)} disabled={busy} />
                      </View>
                    </View>
                  ) : block ? (
                    <Text style={styles.blocked}>{describeRedeemBlock(block, offer, wallet)}</Text>
                  ) : (
                    <ActionButton
                      label="Redeem"
                      compact
                      onPress={() => setConfirming({ offer, requestId: newClientRequestId() })}
                    />
                  )}
                </View>
              );
            })}
          </Panel>
        </>
      ) : null}

      {scopeRedemptions.length || scopeReceipts.some((r) => r.voucher) ? (
        <>
          <SectionHeading title="Your vouchers and rewards" />
          <Panel>
            {scopeRedemptions.map((r) => (
              <View key={r.id} style={styles.row}>
                <Text style={styles.rowTitle}>{`${r.emoji || '🎁'} ${r.offerTitle}${r.granted ? ' (gift)' : ''}`}</Text>
                <Text style={styles.rowDetail}>{REDEMPTION_STATUS_LABEL[r.status]}</Text>
                {r.code ? <Text selectable style={styles.code}>{r.code}</Text> : null}
                {r.status === 'requested' && !r.granted ? (
                  <ActionButton label="Cancel and refund" secondary compact disabled={busy} onPress={() => cancel(r)} />
                ) : null}
              </View>
            ))}
            {scopeReceipts.filter((r) => r.voucher).map((r) => (
              <View key={r.submissionId} style={styles.row}>
                <Text style={styles.rowTitle}>{`🎟️ ${r.surveyTitle}`}</Text>
                <Text style={styles.rowDetail}>{`${r.voucher!.discount}% off · thank-you voucher`}</Text>
                <Text selectable style={styles.code}>{r.voucher!.code}</Text>
              </View>
            ))}
          </Panel>
        </>
      ) : null}

      {activeScope ? (
        <>
          <SectionHeading title="History" detail="Every change to your points, newest first." />
          <Panel>
            {entries.length === 0 ? <Text style={styles.muted}>Nothing here yet.</Text> : null}
            {entries.map((entry) => {
              const text = describeEntry(entry);
              const currency = wallet?.currency ?? { name: 'Points', emoji: '⭐', color: colors.primaryDeep };
              return (
                <View key={entry.id} style={styles.entry}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{text.title}</Text>
                    {text.detail ? <Text style={styles.rowDetail}>{text.detail}</Text> : null}
                    <Text style={styles.date}>{new Date(entry.occurredAt).toLocaleDateString()}</Text>
                  </View>
                  <Text style={[styles.entryPoints, { color: entry.points < 0 ? colors.rose : currency.color }]}>
                    {formatPoints(entry.points, currency)}
                  </Text>
                </View>
              );
            })}
            {nextBefore ? <ActionButton label="Show older" secondary compact onPress={loadMore} /> : null}
          </Panel>
        </>
      ) : null}
    </AppPage>
  );
}

const styles = StyleSheet.create({
  scopeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  scopeChip: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.pill, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.paper },
  scopeChipSelected: { backgroundColor: colors.ink, borderColor: colors.ink },
  scopeChipText: { color: colors.ink, fontWeight: '600', fontSize: 14 },
  scopeChipTextSelected: { color: colors.paper },
  walletName: { color: colors.muted, fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.6 },
  amountRow: { flexDirection: 'row', gap: 24, marginVertical: 10 },
  amount: { gap: 2 },
  amountValue: { fontSize: 30, fontWeight: '700' },
  amountValueMuted: { fontSize: 30, fontWeight: '700', color: colors.ink },
  amountLabel: { color: colors.muted, fontSize: 13 },
  pending: { color: colors.amber, fontSize: 14, marginBottom: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  muted: { color: colors.muted, fontSize: 15 },
  row: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, gap: 4 },
  rowTitle: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  rowDetail: { color: colors.muted, fontSize: 14 },
  offer: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, gap: 6 },
  confirm: { gap: 8, backgroundColor: colors.primarySoft, borderRadius: radii.medium, padding: 12 },
  terms: { color: colors.muted, fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  blocked: { color: colors.muted, fontSize: 13, fontStyle: 'italic' },
  code: { fontFamily: 'monospace', fontSize: 18, fontWeight: '700', color: colors.ink, letterSpacing: 1 },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  entryPoints: { fontSize: 16, fontWeight: '700' },
  date: { color: colors.faint, fontSize: 12 },
});
