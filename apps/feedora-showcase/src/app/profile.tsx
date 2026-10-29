import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import { ActionButton } from '../components/FeedoraUi';
import { ChipGroup, FormScreen, LinkButton, Notice, TextField, describeAccountError } from '../components/AccountFormKit';
import type { AgeGroup, Gender } from '../domain/authTypes';
import type { ProfileChanges } from '../domain/ports/IAuthPort';
import { accountPort, useFeedora } from '../feedora';
import { colors } from '../theme';

const GENDERS: readonly { value: Gender; label: string }[] = [
  { value: 'F', label: 'Female' },
  { value: 'M', label: 'Male' },
  { value: 'NB', label: 'Non-binary' },
  { value: 'NS', label: 'Prefer not to say' },
];
const AGE_GROUPS: readonly { value: AgeGroup; label: string }[] = [
  { value: 'under18', label: 'Under 18' },
  { value: '18-24', label: '18–24' },
  { value: '25-34', label: '25–34' },
  { value: '35-44', label: '35–44' },
  { value: '45+', label: '45+' },
];
const AVATARS = {
  creator: ['🔬', '🧪', '📊', '🎓', '🧭'],
  respondent: ['🎙️', '🙂', '🎓', '🌱', '🚀'],
} as const;

const PROFILE_ERRORS: Record<string, string> = {
  creator_required: 'This account cannot edit a creator profile.',
};

/** Edit the creator or respondent profile (API M2.4). Field set follows the active role. */
export default function ProfileScreen() {
  const { authUser, openWelcome, refresh } = useFeedora();
  const [form, setForm] = useState<ProfileChanges>({});
  const [initial, setInitial] = useState<ProfileChanges>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const isCreator = authUser?.role === 'creator';
  const supported = Boolean(accountPort.getProfile && accountPort.updateProfile);

  useEffect(() => {
    let active = true;
    if (!authUser || !supported) {
      setLoading(false);
      return;
    }
    setLoading(true);
    accountPort.getProfile!()
      .then((details) => {
        if (!active) return;
        setForm(details.profile);
        setInitial(details.profile);
      })
      .catch((err) => active && setError(describeAccountError(err, PROFILE_ERRORS)))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [authUser?.id, authUser?.role, supported]);

  const set = (key: keyof ProfileChanges) => (value: string) => {
    setSaved(null);
    setForm((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    const changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => (initial as Record<string, unknown>)[key] !== value),
    ) as ProfileChanges;
    if (Object.keys(changes).length === 0) {
      setSaved('Nothing to save.');
      return;
    }
    if (changes.website && !/^https?:\/\/\S+\.\S+/i.test(changes.website)) {
      setError('Website must start with http:// or https://');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await accountPort.updateProfile!(changes);
      setInitial(form);
      setSaved('Profile saved.');
      refresh();
    } catch (err) {
      setError(describeAccountError(err, PROFILE_ERRORS));
    } finally {
      setBusy(false);
    }
  };

  if (!authUser) {
    return (
      <FormScreen eyebrow="Account" title="Edit profile">
        <Notice text="Sign in to edit your profile." />
        <ActionButton label="Sign in" onPress={openWelcome} />
      </FormScreen>
    );
  }

  if (!supported) {
    return (
      <FormScreen eyebrow="Account" title="Edit profile">
        <Notice text="Profile editing is available when Feedora is connected to the research server." />
      </FormScreen>
    );
  }

  return (
    <FormScreen
      eyebrow={isCreator ? 'Creator profile' : 'Respondent profile'}
      title="Edit profile"
      subtitle={authUser.email}
    >
      {loading ? (
        <View style={{ paddingVertical: 24 }}>
          <ActivityIndicator color={colors.ink} />
        </View>
      ) : (
        <>
          <Notice tone="error" text={error} />
          <Notice tone="success" text={saved} />
          <TextField label="Display name" value={form.displayName ?? ''} onChangeText={set('displayName')} autoCapitalize="words" maxLength={100} />
          <ChipGroup
            label="Avatar"
            options={AVATARS[isCreator ? 'creator' : 'respondent'].map((emoji) => ({ value: emoji, label: emoji }))}
            value={form.avatar}
            onChange={set('avatar')}
          />
          <TextField
            label={isCreator ? 'Lab / company' : 'Organisation (optional)'}
            value={form.company ?? ''}
            onChangeText={set('company')}
            autoCapitalize="words"
            maxLength={100}
          />
          {isCreator ? (
            <>
              <TextField label="Bio" value={form.bio ?? ''} onChangeText={set('bio')} multiline maxLength={2000} autoCapitalize="sentences" />
              <TextField
                label="Website"
                value={form.website ?? ''}
                onChangeText={set('website')}
                keyboardType="url"
                autoComplete="url"
                placeholder="https://"
                maxLength={200}
              />
            </>
          ) : (
            <>
              <ChipGroup label="Gender" options={GENDERS} value={form.gender as Gender | undefined} onChange={set('gender')} />
              <ChipGroup label="Age group" options={AGE_GROUPS} value={form.ageGroup as AgeGroup | undefined} onChange={set('ageGroup')} />
            </>
          )}
          <ActionButton label={busy ? 'Saving…' : 'Save profile'} onPress={save} disabled={busy} />
          {authUser.emailVerified === false ? (
            <LinkButton label="Verify your e-mail" onPress={() => router.push('/verify-email' as never)} />
          ) : null}
        </>
      )}
    </FormScreen>
  );
}
