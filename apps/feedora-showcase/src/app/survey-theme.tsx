import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ActionButton } from '../components/FeedoraUi';
import { ChipGroup, FormScreen, Notice, TextField, ToggleRow, kit } from '../components/AccountFormKit';
import type { SurveyTheme } from '../domain/ports/ICreatorStudioPort';
import { StudioApiError } from '../domain/ports/ICreatorStudioPort';
import { useFeedora } from '../feedora';
import { colors, radii } from '../theme';

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SWATCHES = ['#14140f', '#1F4D8F', '#7A4FA8', '#1D9E75', '#D85A30', '#B45309'];
const BACKGROUNDS = ['#fafaf7', '#ffffff', '#f4f1ea', '#eef2f8', '#f3effa', '#eef7f2'];
const FONTS = [
  { value: "'Inter',sans-serif", label: 'Inter' },
  { value: "'DM Sans',sans-serif", label: 'DM Sans' },
  { value: "'Instrument Serif',serif", label: 'Instrument Serif' },
  { value: "'DM Serif Display',serif", label: 'DM Serif Display' },
  { value: 'Georgia,serif', label: 'Georgia' },
] as const;
const RADII = [
  { value: '0', label: 'Square' },
  { value: '6', label: 'Soft' },
  { value: '12', label: 'Round' },
  { value: '24', label: 'Pill' },
] as const;
const PADDINGS = [
  { value: '8px 16px', label: 'Compact' },
  { value: '10px 22px', label: 'Regular' },
  { value: '14px 28px', label: 'Large' },
] as const;
const FONT_SIZES = [
  { value: '13px', label: 'Small' },
  { value: '14px', label: 'Regular' },
  { value: '16px', label: 'Large' },
] as const;

const DEFAULTS: Required<Omit<SurveyTheme, 'headerImage'>> = {
  accent: '#14140f',
  background: '#fafaf7',
  submitLabel: 'Submit',
  buttonColor: '#14140f',
  buttonRadius: '6',
  buttonPadding: '10px 22px',
  buttonFontSize: '14px',
  questionFont: "'Inter',sans-serif",
  headerFont: "'Instrument Serif',serif",
};

function Swatches({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <View style={kit.field}>
      <Text style={kit.label}>{label.toUpperCase()}</Text>
      <View style={kit.chips}>
        {options.map((color) => (
          <Pressable
            key={color}
            accessibilityRole="radio"
            accessibilityLabel={`${label} ${color}`}
            accessibilityState={{ selected: value.toLowerCase() === color.toLowerCase() }}
            onPress={() => onChange(color)}
            style={[styles.swatch, { backgroundColor: color }, value.toLowerCase() === color.toLowerCase() && styles.swatchSelected]}
          />
        ))}
      </View>
      <TextField label={`${label} (hex)`} value={value} onChangeText={onChange} autoCorrect={false} maxLength={9} />
    </View>
  );
}

/** Colours, fonts and button style for one survey (API M2.1 theme fields). */
export default function SurveyThemeScreen() {
  const { uuid } = useLocalSearchParams<{ uuid?: string }>();
  const { studioPort } = useFeedora();
  const [title, setTitle] = useState('');
  const [theme, setTheme] = useState<typeof DEFAULTS>(DEFAULTS);
  const [hasHeaderImage, setHasHeaderImage] = useState(false);
  const [removeHeaderImage, setRemoveHeaderImage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supported = Boolean(studioPort.getSurveyForEdit && studioPort.updateSurvey);

  useEffect(() => {
    let active = true;
    if (!uuid || !supported) {
      setLoading(false);
      return;
    }
    studioPort.getSurveyForEdit!(uuid)
      .then((survey) => {
        if (!active) return;
        setTitle(survey.title);
        const { headerImage, ...rest } = survey.theme ?? {};
        setTheme({ ...DEFAULTS, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== '')) });
        setHasHeaderImage(Boolean(headerImage));
      })
      .catch((err) => active && setError((err as Error).message))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [uuid, supported, studioPort]);

  const set = (key: keyof typeof DEFAULTS) => (value: string) => setTheme((current) => ({ ...current, [key]: value }));

  const save = async () => {
    for (const key of ['accent', 'background', 'buttonColor'] as const) {
      if (!HEX.test(theme[key])) {
        setError('Colours must be hex values such as #1F4D8F.');
        return;
      }
    }
    if (!theme.submitLabel.trim()) {
      setError('The submit button needs a label.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await studioPort.updateSurvey!(uuid!, {
        theme: { ...theme, submitLabel: theme.submitLabel.trim(), ...(removeHeaderImage ? { headerImage: '' } : {}) },
      });
      router.canGoBack() ? router.back() : router.navigate('/studio' as never);
    } catch (err) {
      setError(err instanceof StudioApiError ? err.message : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!uuid || !supported) {
    return (
      <FormScreen eyebrow="Studio" title="Survey theme">
        <Notice text="Open the theme editor from a survey card in the Studio." />
      </FormScreen>
    );
  }

  return (
    <FormScreen eyebrow="Studio · Theme" title={title || 'Survey theme'} subtitle="How the survey looks to respondents.">
      {loading ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <>
          <Notice tone="error" text={error} />
          <View style={[styles.preview, { backgroundColor: HEX.test(theme.background) ? theme.background : DEFAULTS.background }]}>
            <Text style={[styles.previewTitle, { color: HEX.test(theme.accent) ? theme.accent : DEFAULTS.accent }]}>{title || 'Survey title'}</Text>
            <Text style={styles.previewQuestion}>How easy was this to use?</Text>
            <View
              style={[
                styles.previewButton,
                {
                  backgroundColor: HEX.test(theme.buttonColor) ? theme.buttonColor : DEFAULTS.buttonColor,
                  borderRadius: Number(theme.buttonRadius) || 0,
                  paddingVertical: theme.buttonPadding === '14px 28px' ? 14 : theme.buttonPadding === '8px 16px' ? 8 : 10,
                  paddingHorizontal: theme.buttonPadding === '14px 28px' ? 28 : theme.buttonPadding === '8px 16px' ? 16 : 22,
                },
              ]}
            >
              <Text style={[styles.previewButtonText, { fontSize: parseInt(theme.buttonFontSize, 10) || 14 }]}>{theme.submitLabel || 'Submit'}</Text>
            </View>
          </View>

          <Swatches label="Accent colour" value={theme.accent} options={SWATCHES} onChange={set('accent')} />
          <Swatches label="Background" value={theme.background} options={BACKGROUNDS} onChange={set('background')} />
          <ChipGroup label="Heading font" options={FONTS} value={theme.headerFont as (typeof FONTS)[number]['value']} onChange={set('headerFont')} />
          <ChipGroup label="Question font" options={FONTS} value={theme.questionFont as (typeof FONTS)[number]['value']} onChange={set('questionFont')} />
          <TextField label="Submit button label" value={theme.submitLabel} onChangeText={set('submitLabel')} autoCapitalize="sentences" maxLength={100} />
          <Swatches label="Button colour" value={theme.buttonColor} options={SWATCHES} onChange={set('buttonColor')} />
          <ChipGroup label="Button corners" options={RADII} value={theme.buttonRadius as (typeof RADII)[number]['value']} onChange={set('buttonRadius')} />
          <ChipGroup label="Button size" options={PADDINGS} value={theme.buttonPadding as (typeof PADDINGS)[number]['value']} onChange={set('buttonPadding')} />
          <ChipGroup label="Button text size" options={FONT_SIZES} value={theme.buttonFontSize as (typeof FONT_SIZES)[number]['value']} onChange={set('buttonFontSize')} />
          {hasHeaderImage ? (
            <ToggleRow
              label="Remove header image"
              description="Header images are uploaded from the web builder for now."
              value={removeHeaderImage}
              onChange={setRemoveHeaderImage}
            />
          ) : null}
          <ActionButton label={busy ? 'Saving…' : 'Save theme'} onPress={save} disabled={busy} />
        </>
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  preview: { borderRadius: radii.medium, borderWidth: 1, borderColor: colors.line, padding: 16, marginBottom: 16, gap: 10 },
  previewTitle: { fontSize: 20, fontWeight: '700' },
  previewQuestion: { fontSize: 14.5, color: colors.ink },
  previewButton: { alignSelf: 'flex-start' },
  previewButtonText: { color: '#FFFFFF', fontWeight: '700' },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.line },
  swatchSelected: { borderWidth: 3, borderColor: colors.primaryDeep },
});
