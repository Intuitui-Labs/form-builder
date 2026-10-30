/**
 * Reward program admin for organisation owners and admins, and for Feedora staff
 * on the platform-wide program (the server checks both).
 * Minimum viable native version: program look and values, offers and codes,
 * grants to people, the redemption queue, and corrections. Native RN, no webviews.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ActionButton, SectionHeading } from '../components/FeedoraUi';
import { ChipGroup, FormScreen, Notice, TextField, ToggleRow, describeAccountError, kit } from '../components/AccountFormKit';
import type { AdminScope, ManagedProgram, OfferDraft, PolicyVersionRow, ProgramPerson } from '../domain/ports/IRewardsPort';
import {
  DEFAULT_PROGRAM_KEY, adminScopeOptions, adminScopeValue, defaultAdminScope, describeAdminOffer, isCompletionOffer,
  newProgramKey, parseAdminScope, programOptions,
} from '../domain/rewards/programs';
import { EDITABLE_TYPES, applyProgramForm, readProgramForm, type ProgramForm } from '../domain/rewards/programEditor';
import { REDEMPTION_STATUS_LABEL, newClientRequestId } from '../domain/rewards/redeem';
import { describeEntry } from '../domain/rewards/renderAsset';
import type { LedgerEntry, Redemption, RedemptionMode, RewardOffer, RewardPolicySnapshot, RewardProgram } from '../domain/rewards/types';
import { useFeedora } from '../feedora';
import { colors, radii } from '../theme';

type Section = 'program' | 'offers' | 'grants' | 'queue' | 'entries';
const SECTIONS = [
  { value: 'program', label: 'Program' },
  { value: 'offers', label: 'Offers' },
  { value: 'grants', label: 'Give' },
  { value: 'queue', label: 'Requests' },
  { value: 'entries', label: 'Corrections' },
] as const;
const MODES = [
  { value: 'disabled', label: 'Points only' },
  { value: 'organization_catalog', label: 'Points can be redeemed' },
] as const;
const COLOURS = ['#7A4FA8', '#1F4D8F', '#0F6E56', '#B45309', '#C2410C', '#14140F'];
type Flash = { tone: 'success' | 'error' | 'info'; text: string } | null;

export default function RewardsAdminScreen() {
  const { authUser, rewardsAdminPort: port } = useFeedora();
  const [programs, setPrograms] = useState<ManagedProgram[] | null>(null);
  const [orgId, setOrgId] = useState<AdminScope | null>(null);
  const [section, setSection] = useState<Section>('program');
  const [flash, setFlash] = useState<Flash>(null);

  useFocusEffect(useCallback(() => {
    if (!authUser) return;
    port.listManagedPrograms()
      .then((rows) => {
        setPrograms(rows);
        setOrgId((cur) => cur ?? defaultAdminScope(rows));
      })
      .catch((err) => { setPrograms([]); setFlash({ tone: 'error', text: describeAccountError(err) }); });
  }, [authUser, port]));

  if (!authUser) {
    return (
      <FormScreen eyebrow="Rewards" title="Reward programs">
        <Notice text="Sign in as an organisation owner or admin to manage its rewards." />
      </FormScreen>
    );
  }

  return (
    <FormScreen eyebrow="Rewards" title="Reward programs" subtitle="Changes create a new version. Points already earned keep the rules they were earned under.">
      <Notice tone={flash?.tone ?? 'info'} text={flash?.text} />
      {programs === null ? <ActivityIndicator color={colors.primaryDeep} /> : null}
      {programs && programs.length === 0 ? <Notice text="You are not an owner or admin of any organisation yet." /> : null}
      {programs && programs.length > 1 ? (
        <ChipGroup
          label="Manage rewards for"
          options={adminScopeOptions(programs)}
          value={orgId != null ? adminScopeValue(orgId) : ''}
          onChange={(v) => { setOrgId(parseAdminScope(v)); setFlash(null); }}
        />
      ) : null}
      {orgId === 'platform' ? (
        <Notice text="Platform program: offers here are paid from people's Feedora balance only, never from an organisation's." />
      ) : null}
      {orgId != null ? (
        <>
          <ChipGroup label="Manage" options={SECTIONS} value={section} onChange={(v) => { setSection(v); setFlash(null); }} />
          {section === 'program' ? <ProgramSection key={`p${orgId}`} orgId={orgId} onFlash={setFlash} /> : null}
          {section === 'offers' ? <OffersSection key={`o${orgId}`} orgId={orgId} onFlash={setFlash} /> : null}
          {section === 'grants' ? <GrantsSection key={`g${orgId}`} orgId={orgId} onFlash={setFlash} /> : null}
          {section === 'queue' ? <QueueSection key={`q${orgId}`} orgId={orgId} onFlash={setFlash} /> : null}
          {section === 'entries' ? <EntriesSection key={`e${orgId}`} orgId={orgId} onFlash={setFlash} /> : null}
        </>
      ) : null}
    </FormScreen>
  );
}

interface SectionProps { orgId: AdminScope; onFlash: (f: Flash) => void }

/** Programs in the managed scope, default first. */
function useScopePrograms(orgId: AdminScope): [RewardProgram[], () => Promise<void>] {
  const { rewardsAdminPort: port } = useFeedora();
  const [programs, setPrograms] = useState<RewardProgram[]>([]);
  const reload = useCallback(async () => {
    try {
      setPrograms(await port.listScopePrograms(orgId));
    } catch {
      setPrograms([]);
    }
  }, [orgId, port]);
  useEffect(() => { void reload(); }, [reload]);
  return [programs, reload];
}

const NEW_PROGRAM = '__new';

function ProgramSection({ orgId, onFlash }: SectionProps) {
  const { rewardsAdminPort: port } = useFeedora();
  const [policy, setPolicy] = useState<RewardPolicySnapshot | null>(null);
  const [versions, setVersions] = useState<PolicyVersionRow[]>([]);
  const [form, setForm] = useState<ProgramForm | null>(null);
  const [mode, setMode] = useState<RedemptionMode>('disabled');
  const [busy, setBusy] = useState(false);
  const [programs, reloadPrograms] = useScopePrograms(orgId);
  const [programKey, setProgramKey] = useState(DEFAULT_PROGRAM_KEY);
  const [programName, setProgramName] = useState('');
  const creating = programKey === NEW_PROGRAM;

  useEffect(() => {
    if (creating) return; // a new program starts from the current one's settings
    port.getProgram(orgId, programKey).then((res) => {
      setPolicy(res.rewardPolicy);
      setVersions(res.versions);
      setForm(readProgramForm(res.rewardPolicy.document));
      setMode(res.rewardPolicy.redemptionMode);
      setProgramName(programs.find((p) => p.programKey === programKey)?.name ?? '');
    }).catch((err) => onFlash({ tone: 'error', text: describeAccountError(err) }));
  }, [orgId, port, programKey, programs.length]);

  if (!form || !policy) return <ActivityIndicator color={colors.primaryDeep} />;
  const set = (patch: Partial<ProgramForm>) => setForm({ ...form, ...patch });

  const publish = async () => {
    const { document, errors } = applyProgramForm(policy.document, form);
    const name = programName.trim();
    if (creating && !name) errors.push('Give the new program a name.');
    if (name.length > 60) errors.push('Keep the program name under 60 characters.');
    if (errors.length) return onFlash({ tone: 'error', text: errors.join(' ') });
    const key = creating ? newProgramKey(name, programs.map((p) => p.programKey)) : programKey;
    setBusy(true);
    try {
      const res = await port.publishProgram(orgId, name ? { ...document, name } as typeof document : document, mode, key);
      setPolicy(res.rewardPolicy);
      setVersions(res.versions);
      await reloadPrograms();
      setProgramKey(key);
      onFlash({
        tone: 'success',
        text: creating
          ? `Created "${name}". Choose it in a survey's features to let that survey earn into it.`
          : `Published version ${res.rewardPolicy.versionNumber}. New answers earn under it from now on.`,
      });
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <ChipGroup
        label="Program"
        options={[...programOptions(programs), { value: NEW_PROGRAM, label: '+ New program' }]}
        value={programKey}
        onChange={(v) => { setProgramKey(v); if (v === NEW_PROGRAM) setProgramName(''); }}
      />
      <TextField
        label="Program name"
        hint={creating ? 'Starts from the settings below; change anything before creating it.' : 'Shown to people next to their points.'}
        value={programName}
        onChangeText={setProgramName}
        maxLength={60}
      />
      <SectionHeading title="How points look" />
      <TextField label="Name" value={form.currencyName} onChangeText={(v) => set({ currencyName: v })} maxLength={40} />
      <TextField label="Emoji" value={form.emoji} onChangeText={(v) => set({ emoji: v })} maxLength={8} />
      <View style={kit.field}>
        <Text style={kit.label}>COLOUR</Text>
        <View style={kit.chips}>
          {COLOURS.map((c) => (
            <Pressable
              key={c}
              accessibilityRole="radio"
              accessibilityLabel={`Colour ${c}`}
              accessibilityState={{ selected: form.color.toLowerCase() === c.toLowerCase() }}
              onPress={() => set({ color: c })}
              style={[styles.swatch, { backgroundColor: c }, form.color.toLowerCase() === c.toLowerCase() && styles.swatchSelected]}
            />
          ))}
        </View>
      </View>
      <Text style={[styles.preview, { color: form.color }]}>{`120 ${form.emoji} ${form.currencyName}`}</Text>

      <SectionHeading title="Points per answer" />
      <View style={styles.grid}>
        {EDITABLE_TYPES.map((t) => (
          <View key={t} style={styles.gridCell}>
            <TextField label={t} keyboardType="number-pad" value={form.values[t] ?? ''}
              onChangeText={(v) => set({ values: { ...form.values, [t]: v.replace(/[^0-9]/g, '') } })} />
          </View>
        ))}
      </View>

      <SectionHeading title="Levels" />
      {form.levels.map((lvl, i) => (
        <View key={i} style={styles.levelRow}>
          <View style={{ flex: 2 }}>
            <TextField label={`Level ${i + 1}`} value={lvl.title}
              onChangeText={(v) => set({ levels: form.levels.map((l, j) => (j === i ? { ...l, title: v } : l)) })} />
          </View>
          <View style={{ flex: 1 }}>
            <TextField label="From points" keyboardType="number-pad" value={lvl.minPoints} editable={i > 0}
              onChangeText={(v) => set({ levels: form.levels.map((l, j) => (j === i ? { ...l, minPoints: v.replace(/[^0-9]/g, '') } : l)) })} />
          </View>
        </View>
      ))}

      <ChipGroup label="Redemption" options={MODES} value={mode === 'external_fulfillment' ? 'organization_catalog' : mode} onChange={(v) => setMode(v)} />
      <ActionButton label={busy ? 'Saving…' : creating ? 'Create program' : 'Publish new version'} onPress={publish} disabled={busy} />
      {creating ? null : (
        <Text style={styles.small}>
          {`Active: version ${policy.versionNumber}. ${versions.length} version${versions.length === 1 ? '' : 's'} in total.`}
        </Text>
      )}
    </View>
  );
}

const EMPTY_OFFER = { title: '', description: '', emoji: '🎁', rewardKind: 'voucher' as OfferDraft['rewardKind'], fulfillmentMode: 'code' as OfferDraft['fulfillmentMode'], pointsCost: '', stock: '', perPersonLimit: '1', termsText: '', codes: '', programKey: DEFAULT_PROGRAM_KEY };

function OffersSection({ orgId, onFlash }: SectionProps) {
  const { rewardsAdminPort: port } = useFeedora();
  const [offers, setOffers] = useState<RewardOffer[] | null>(null);
  const [draft, setDraft] = useState(EMPTY_OFFER);
  const [codesFor, setCodesFor] = useState<number | null>(null);
  const [codes, setCodes] = useState('');
  const [busy, setBusy] = useState(false);
  const [programs] = useScopePrograms(orgId);
  const reload = () => port.listOrgOffers(orgId).then(setOffers).catch((err) => onFlash({ tone: 'error', text: describeAccountError(err) }));
  useEffect(() => { void reload(); }, [orgId]);
  const splitCodes = (raw: string) => raw.split(/[\n,]+/).map((c) => c.trim()).filter(Boolean);

  const create = async () => {
    const cost = Number(draft.pointsCost);
    if (!draft.title.trim() || !Number.isInteger(cost) || cost < 1) {
      return onFlash({ tone: 'error', text: 'Give the offer a title and a cost of at least 1 point.' });
    }
    setBusy(true);
    try {
      await port.createOffer(orgId, {
        title: draft.title.trim(), description: draft.description.trim(), emoji: draft.emoji.trim(),
        rewardKind: draft.rewardKind, fulfillmentMode: draft.fulfillmentMode, pointsCost: cost,
        stock: draft.stock ? Number(draft.stock) : null,
        perPersonLimit: draft.perPersonLimit ? Number(draft.perPersonLimit) : null,
        termsText: draft.termsText.trim(),
        codes: draft.fulfillmentMode === 'code' ? splitCodes(draft.codes) : undefined,
        programKey: draft.programKey,
      });
      setDraft(EMPTY_OFFER);
      onFlash({ tone: 'success', text: 'Offer created.' });
      await reload();
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (offer: RewardOffer, isActive: boolean) => {
    try {
      await port.updateOffer(orgId, offer.id, { isActive });
      await reload();
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    }
  };

  const addCodes = async (offer: RewardOffer) => {
    try {
      const res = await port.addCodes(orgId, offer.id, splitCodes(codes));
      onFlash({ tone: 'success', text: `Added ${res.added} code${res.added === 1 ? '' : 's'}.` });
      setCodes('');
      setCodesFor(null);
      await reload();
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    }
  };

  return (
    <View>
      <SectionHeading title="Offers" detail="People spend points on these. Codes are only shown to the person who redeems." />
      {offers === null ? <ActivityIndicator color={colors.primaryDeep} /> : null}
      {offers?.length === 0 ? <Text style={styles.small}>No offers yet. Create the first one below; people see it in their Rewards tab.</Text> : null}
      {offers?.map((offer) => (
        <View key={offer.id} style={styles.card}>
          <Text style={styles.title}>{`${isCompletionOffer(offer) ? '🎟️' : offer.emoji || '🎁'} ${offer.title}`}</Text>
          <Text style={styles.small}>{describeAdminOffer(offer, programs)}</Text>
          <ToggleRow label="Available" value={offer.isActive} onChange={(v) => toggle(offer, v)} />
          {offer.fulfillmentMode === 'code' ? (
            codesFor === offer.id ? (
              <>
                <TextField label="New codes" hint="One per line" multiline value={codes} onChangeText={setCodes} />
                <ActionButton label="Add codes" compact onPress={() => addCodes(offer)} />
              </>
            ) : (
              <ActionButton label="Add codes" secondary compact onPress={() => { setCodesFor(offer.id); setCodes(''); }} />
            )
          ) : null}
        </View>
      ))}

      <SectionHeading title="New offer" />
      {programs.length > 1 ? (
        <ChipGroup label="Paid from" options={programOptions(programs)} value={draft.programKey} onChange={(v) => setDraft({ ...draft, programKey: v })} />
      ) : null}
      <TextField label="Title" value={draft.title} onChangeText={(v) => setDraft({ ...draft, title: v })} maxLength={120} />
      <TextField label="Description" value={draft.description} onChangeText={(v) => setDraft({ ...draft, description: v })} multiline />
      <TextField label="Emoji" value={draft.emoji} onChangeText={(v) => setDraft({ ...draft, emoji: v })} maxLength={8} />
      <ChipGroup label="Kind" options={[{ value: 'voucher', label: 'Voucher' }, { value: 'prize', label: 'Prize' }, { value: 'perk', label: 'Perk' }] as const}
        value={draft.rewardKind} onChange={(v) => setDraft({ ...draft, rewardKind: v })} />
      <ChipGroup label="How it is delivered" options={[{ value: 'code', label: 'Code shown at once' }, { value: 'manual', label: 'I hand it over' }] as const}
        value={draft.fulfillmentMode} onChange={(v) => setDraft({ ...draft, fulfillmentMode: v })} />
      <TextField label="Cost in points" keyboardType="number-pad" value={draft.pointsCost} onChangeText={(v) => setDraft({ ...draft, pointsCost: v.replace(/[^0-9]/g, '') })} />
      {draft.fulfillmentMode === 'manual' ? (
        <TextField label="Stock" hint="Leave empty for unlimited" keyboardType="number-pad" value={draft.stock} onChangeText={(v) => setDraft({ ...draft, stock: v.replace(/[^0-9]/g, '') })} />
      ) : (
        <TextField label="Codes" hint="One per line; stock is the number of codes" multiline value={draft.codes} onChangeText={(v) => setDraft({ ...draft, codes: v })} />
      )}
      <TextField label="Per person" hint="Leave empty for no limit" keyboardType="number-pad" value={draft.perPersonLimit} onChangeText={(v) => setDraft({ ...draft, perPersonLimit: v.replace(/[^0-9]/g, '') })} />
      <TextField label="Terms" value={draft.termsText} onChangeText={(v) => setDraft({ ...draft, termsText: v })} multiline />
      <ActionButton label={busy ? 'Creating…' : 'Create offer'} onPress={create} disabled={busy} />
    </View>
  );
}

function GrantsSection({ orgId, onFlash }: SectionProps) {
  const { rewardsAdminPort: port } = useFeedora();
  const [people, setPeople] = useState<ProgramPerson[] | null>(null);
  const [offers, setOffers] = useState<RewardOffer[]>([]);
  const [person, setPerson] = useState<string>('');
  const [kind, setKind] = useState<'points' | 'offer'>('points');
  const [points, setPoints] = useState('');
  const [offerId, setOfferId] = useState('');
  const [note, setNote] = useState('');
  const [requestId, setRequestId] = useState(newClientRequestId);
  const [busy, setBusy] = useState(false);
  const [programs] = useScopePrograms(orgId);
  const [programKey, setProgramKey] = useState(DEFAULT_PROGRAM_KEY);
  useEffect(() => {
    port.listPeople(orgId).then(setPeople).catch((err) => onFlash({ tone: 'error', text: describeAccountError(err) }));
    port.listOrgOffers(orgId).then((rows) => setOffers(rows.filter((o) => o.isActive && !isCompletionOffer(o)))).catch(() => undefined);
  }, [orgId, port]);

  const give = async () => {
    if (!person) return onFlash({ tone: 'error', text: 'Choose a person.' });
    if (!note.trim()) return onFlash({ tone: 'error', text: 'Add a short note saying why. The person sees it.' });
    setBusy(true);
    try {
      if (kind === 'points') {
        const n = Number(points);
        if (!Number.isInteger(n) || n < 1) throw new Error('Enter a whole number of points.');
        await port.grantPoints(orgId, { userId: person, points: n, note: note.trim(), clientRequestId: requestId, programKey });
      } else {
        if (!offerId) throw new Error('Choose an offer.');
        await port.grantOffer(orgId, { userId: person, offerId: Number(offerId), note: note.trim(), clientRequestId: requestId });
      }
      onFlash({ tone: 'success', text: 'Given. It shows in their history now.' });
      setPoints('');
      setNote('');
      setRequestId(newClientRequestId());
      setPeople(await port.listPeople(orgId));
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <SectionHeading
        title="Give points or a reward"
        detail={orgId === 'platform' ? 'To people who answered Feedora platform surveys.' : 'Only to members and people who answered your surveys.'}
      />
      {people === null ? <ActivityIndicator color={colors.primaryDeep} /> : null}
      {people?.length === 0 ? <Text style={styles.small}>Nobody to give to yet. People appear here after they answer a survey.</Text> : null}
      {people && people.length ? (
        <ChipGroup label="Person" options={people.map((p) => ({ value: p.userId, label: `${p.displayName} · ${p.points}` }))}
          value={person} onChange={setPerson} />
      ) : null}
      <ChipGroup label="Give" options={[{ value: 'points', label: 'Points' }, { value: 'offer', label: 'An offer' }] as const} value={kind} onChange={setKind} />
      {kind === 'points' ? (
        <>
          {programs.length > 1 ? <ChipGroup label="Program" options={programOptions(programs)} value={programKey} onChange={setProgramKey} /> : null}
          <TextField label="Points" hint="Up to the program's per-grant cap" keyboardType="number-pad" value={points} onChangeText={(v) => setPoints(v.replace(/[^0-9]/g, ''))} />
        </>
      ) : offers.length ? (
        <ChipGroup label="Offer" options={offers.map((o) => ({ value: String(o.id), label: o.title }))} value={offerId} onChange={setOfferId} />
      ) : (
        <Text style={styles.small}>Create an offer first.</Text>
      )}
      <TextField label="Note" value={note} onChangeText={setNote} maxLength={200} />
      <ActionButton label={busy ? 'Giving…' : 'Give'} onPress={give} disabled={busy} />
    </View>
  );
}

function QueueSection({ orgId, onFlash }: SectionProps) {
  const { rewardsAdminPort: port } = useFeedora();
  const [rows, setRows] = useState<Redemption[] | null>(null);
  const reload = () => port.listRedemptions(orgId).then(setRows).catch((err) => onFlash({ tone: 'error', text: describeAccountError(err) }));
  useEffect(() => { void reload(); }, [orgId]);
  const act = async (r: Redemption, action: 'approve' | 'fulfill' | 'reject') => {
    try {
      await port.actOnRedemption(orgId, r.id, action);
      onFlash({ tone: 'success', text: action === 'reject' ? 'Declined. Their points were refunded.' : 'Updated.' });
      await reload();
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    }
  };
  return (
    <View>
      <SectionHeading title="Requests" detail="Rewards you hand over yourself wait here." />
      {rows === null ? <ActivityIndicator color={colors.primaryDeep} /> : null}
      {rows?.length === 0 ? <Text style={styles.small}>No requests waiting. Codes are handed out automatically; only hand-over rewards wait here.</Text> : null}
      {rows?.map((r) => (
        <View key={r.id} style={styles.card}>
          <Text style={styles.title}>{`${r.emoji || '🎁'} ${r.offerTitle}`}</Text>
          <Text style={styles.small}>{`${r.person?.displayName ?? 'Someone'} · ${r.pointsCost} points · ${REDEMPTION_STATUS_LABEL[r.status]}`}</Text>
          <View style={styles.actions}>
            {r.status === 'requested' ? <ActionButton label="Approve" compact onPress={() => act(r, 'approve')} /> : null}
            {r.status === 'requested' || r.status === 'approved' ? <ActionButton label="Mark handed over" compact onPress={() => act(r, 'fulfill')} /> : null}
            {r.status === 'requested' || r.status === 'approved' ? <ActionButton label="Decline and refund" secondary compact onPress={() => act(r, 'reject')} /> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function EntriesSection({ orgId, onFlash }: SectionProps) {
  const { rewardsAdminPort: port } = useFeedora();
  const [rows, setRows] = useState<LedgerEntry[] | null>(null);
  const [reversing, setReversing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const reload = () => port.listEntries(orgId).then(setRows).catch((err) => onFlash({ tone: 'error', text: describeAccountError(err) }));
  useEffect(() => { void reload(); }, [orgId]);
  const reverse = async (entry: LedgerEntry) => {
    if (!note.trim()) return onFlash({ tone: 'error', text: 'Add a note explaining the correction.' });
    try {
      await port.reverseEntry(orgId, entry.id, note.trim());
      onFlash({ tone: 'success', text: 'Corrected. A reversing entry was added; nothing was deleted.' });
      setReversing(null);
      setNote('');
      await reload();
    } catch (err) {
      onFlash({ tone: 'error', text: describeAccountError(err) });
    }
  };
  return (
    <View>
      <SectionHeading title="Corrections" detail="Mistakes are fixed with a reversing entry, never by editing history." />
      {rows === null ? <ActivityIndicator color={colors.primaryDeep} /> : null}
      {rows?.length === 0 ? <Text style={styles.small}>No entries yet.</Text> : null}
      {rows?.map((entry) => {
        const text = describeEntry(entry);
        const reversible = entry.type !== 'reversal' && entry.sourceType !== 'redemption';
        return (
          <View key={entry.id} style={styles.card}>
            <Text style={styles.title}>{`${entry.points > 0 ? '+' : ''}${entry.points} · ${text.title}`}</Text>
            {text.detail ? <Text style={styles.small}>{text.detail}</Text> : null}
            <Text style={styles.small}>{new Date(entry.occurredAt).toLocaleString()}</Text>
            {reversible ? (
              reversing === entry.id ? (
                <>
                  <TextField label="Why" value={note} onChangeText={setNote} maxLength={200} />
                  <View style={styles.actions}>
                    <ActionButton label="Reverse" compact onPress={() => reverse(entry)} />
                    <ActionButton label="Not now" secondary compact onPress={() => setReversing(null)} />
                  </View>
                </>
              ) : (
                <ActionButton label="Reverse…" secondary compact onPress={() => { setReversing(entry.id); setNote(''); }} />
              )
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  swatch: { width: 36, height: 36, borderRadius: radii.pill, borderWidth: 2, borderColor: 'transparent' },
  swatchSelected: { borderColor: colors.ink },
  preview: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridCell: { width: '30%', minWidth: 96 },
  levelRow: { flexDirection: 'row', gap: 8 },
  small: { color: colors.muted, fontSize: 13, marginVertical: 4 },
  card: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.medium, padding: 12, marginBottom: 10, gap: 6 },
  title: { color: colors.ink, fontSize: 15, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
});
