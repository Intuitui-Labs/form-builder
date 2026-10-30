import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ActionButton } from '../components/FeedoraUi';
import { ChipGroup, FormScreen, Notice, TextField, ToggleRow, kit } from '../components/AccountFormKit';
import { StudioApiError } from '../domain/ports/ICreatorStudioPort';
import {
  FEATURE_DEFAULTS,
  POINT_TYPES,
  mergeEditableFeatures,
  readEditableFeatures,
  type EditableFeatures,
} from '../domain/surveyFeatures';
import { programOptions, withRewardProgram } from '../domain/rewards/programs';
import type { RewardProgram } from '../domain/rewards/types';
import { useFeedora } from '../feedora';
import { colors, radii } from '../theme';

const POSITIONS = [
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' },
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
] as const;
const PROGRESS_STYLES = [
  { value: 'solid', label: 'Solid' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'striped', label: 'Striped' },
] as const;
const PROGRESS_LABELS = [
  { value: 'percent', label: '42%' },
  { value: 'count', label: '3 of 7' },
  { value: 'none', label: 'No label' },
] as const;
const PROGRESS_COLORS = ['#7A4FA8', '#1F4D8F', '#1D9E75', '#D85A30', '#14140f'];
const POINT_LABELS: Record<(typeof POINT_TYPES)[number], string> = {
  likert: 'Likert', mcq: 'Multiple choice', checkbox: 'Checkboxes', short: 'Short text', open: 'Long answer', date: 'Date', file: 'File',
};

/** Mascot, progress bar, points, badges and voucher (API M2.3 features endpoint). */
export default function SurveyFeaturesScreen() {
  const { uuid, title } = useLocalSearchParams<{ uuid?: string; title?: string }>();
  const { studioPort } = useFeedora();
  const [saved, setSaved] = useState<Record<string, unknown>>({});
  const [state, setState] = useState<EditableFeatures>(FEATURE_DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [program, setProgram] = useState<string | null>(null);
  const [programs, setPrograms] = useState<RewardProgram[]>([]);
  const supported = Boolean(studioPort.getSurveyFeatures && studioPort.updateSurveyFeatures);

  useEffect(() => {
    let active = true;
    if (!uuid || !supported) {
      setLoading(false);
      return;
    }
    studioPort.getSurveyFeatures!(uuid)
      .then((result) => {
        if (!active) return;
        setSaved(result.features);
        setState(readEditableFeatures(result.features));
        setProgram(result.rewardProgram ?? null);
        setPrograms((result.rewardPrograms ?? []).map((p) => ({ ...p, version: '', versionNumber: 0 })));
      })
      .catch((err) => active && setError((err as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [uuid, supported, studioPort]);

  const patch = <K extends keyof EditableFeatures>(key: K, changes: Partial<EditableFeatures[K]>) =>
    setState((current) => ({ ...current, [key]: { ...current[key], ...changes } }));

  const save = async () => {
    if (state.voucher.enabled && !state.voucher.code.trim()) {
      setError('Add a voucher code, or turn the voucher off.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await studioPort.updateSurveyFeatures!(uuid!, withRewardProgram(mergeEditableFeatures(saved, state), program));
      router.canGoBack() ? router.back() : router.navigate('/studio' as never);
    } catch (err) {
      setError(
        err instanceof StudioApiError && err.code === 'policy_editor_required'
          ? 'Participation rules changed somewhere else. Reopen this screen and try again.'
          : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };

  if (!uuid || !supported) {
    return (
      <FormScreen eyebrow="Studio" title="Survey features">
        <Notice text="Open the features editor from a survey card in the Studio." />
      </FormScreen>
    );
  }

  return (
    <FormScreen eyebrow="Studio · Features" title={title || 'Survey features'} subtitle="Extras respondents see while they answer.">
      {loading ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <>
          <Notice tone="error" text={error} />

          <Text style={styles.group}>Mascot</Text>
          <ToggleRow label="Show Mochi" description="A friendly guide that cheers respondents on." value={state.mascot.enabled} onChange={(enabled) => patch('mascot', { enabled })} />
          {state.mascot.enabled ? (
            <ChipGroup label="Position" options={POSITIONS} value={state.mascot.position} onChange={(position) => patch('mascot', { position })} />
          ) : null}

          <Text style={styles.group}>Progress bar</Text>
          <ToggleRow label="Show progress" value={state.progress.enabled} onChange={(enabled) => patch('progress', { enabled })} />
          {state.progress.enabled ? (
            <>
              <ChipGroup label="Style" options={PROGRESS_STYLES} value={state.progress.style} onChange={(style) => patch('progress', { style })} />
              <View style={kit.field}>
                <Text style={kit.label}>COLOUR</Text>
                <View style={kit.chips}>
                  {PROGRESS_COLORS.map((color) => (
                    <Pressable
                      key={color}
                      accessibilityRole="radio"
                      accessibilityLabel={`Progress colour ${color}`}
                      accessibilityState={{ selected: state.progress.color === color }}
                      onPress={() => patch('progress', { color })}
                      style={[styles.swatch, { backgroundColor: color }, state.progress.color === color && styles.swatchSelected]}
                    />
                  ))}
                </View>
              </View>
              <ChipGroup label="Label" options={PROGRESS_LABELS} value={state.progress.label} onChange={(label) => patch('progress', { label })} />
            </>
          ) : null}

          <Text style={styles.group}>Points</Text>
          <ToggleRow label="Award points per answer" value={state.points.enabled} onChange={(enabled) => patch('points', { enabled })} />
          {state.points.enabled ? (
            <View style={styles.pointsGrid}>
              {POINT_TYPES.map((type) => (
                <View key={type} style={styles.pointCell}>
                  <TextField
                    label={POINT_LABELS[type]}
                    value={String(state.points.values[type])}
                    keyboardType="number-pad"
                    maxLength={4}
                    onChangeText={(text) =>
                      patch('points', { values: { ...state.points.values, [type]: Math.max(0, parseInt(text.replace(/\D/g, ''), 10) || 0) } })
                    }
                  />
                </View>
              ))}
            </View>
          ) : null}

          {programs.length > 1 && program ? (
            <ChipGroup
              label="Reward program"
              options={programOptions(programs)}
              value={program}
              onChange={setProgram}
            />
          ) : null}

          <Text style={styles.group}>Badges</Text>
          <ToggleRow label="Award badges" description="Bronze, silver and gold for regular respondents." value={state.badges.enabled} onChange={(enabled) => patch('badges', { enabled })} />

          <Text style={styles.group}>Voucher</Text>
          <ToggleRow label="Show a voucher after submitting" value={state.voucher.enabled} onChange={(enabled) => patch('voucher', { enabled })} />
          {state.voucher.enabled ? (
            <>
              <TextField label="Voucher code" value={state.voucher.code} onChangeText={(code) => patch('voucher', { code })} autoCapitalize="characters" maxLength={40} />
              <TextField label="Discount / reward" value={state.voucher.discount} onChangeText={(discount) => patch('voucher', { discount })} placeholder="e.g. 10% off at the canteen" maxLength={80} />
            </>
          ) : null}

          <Notice text="Participation rules (accounts, attempts, prerequisites) stay under 'Edit availability'." />
          <ActionButton label={busy ? 'Saving…' : 'Save features'} onPress={save} disabled={busy} />
        </>
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  group: { fontSize: 13, fontWeight: '800', letterSpacing: 0.6, color: colors.ink, marginTop: 14, marginBottom: 2, textTransform: 'uppercase' },
  pointsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pointCell: { width: '47%' },
  swatch: { width: 34, height: 34, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.line },
  swatchSelected: { borderWidth: 3, borderColor: colors.primaryDeep },
});
