import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View, type TextInputProps } from 'react-native';
import { router } from 'expo-router';
import { AppPage, BrandHeader, Panel } from './FeedoraUi';
import { colors, radii } from '../theme';

/** Small building blocks shared by the account and survey-settings screens. */

export function FormScreen({
  eyebrow,
  title,
  subtitle,
  children,
  onBack,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
  onBack?: () => void;
}) {
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.navigate('/' as never)));
  return (
    <AppPage>
      <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={back} style={kit.backLink} hitSlop={8}>
        <Text style={kit.backText}>‹ Back</Text>
      </Pressable>
      <BrandHeader eyebrow={eyebrow} title={title} subtitle={subtitle} />
      <Panel>{children}</Panel>
    </AppPage>
  );
}

export function TextField({ label, hint, ...input }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={kit.field}>
      <Text style={kit.label}>{label.toUpperCase()}</Text>
      <TextInput
        placeholderTextColor={colors.faint}
        autoCapitalize="none"
        {...input}
        accessibilityLabel={input.accessibilityLabel ?? label}
        style={[kit.input, input.multiline && kit.inputMultiline, input.style]}
      />
      {hint ? <Text style={kit.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Notice({ tone = 'info', text }: { tone?: 'info' | 'error' | 'success'; text: string | null | undefined }) {
  if (!text) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[kit.notice, tone === 'error' ? kit.noticeError : tone === 'success' ? kit.noticeSuccess : kit.noticeInfo]}
    >
      <Text style={[kit.noticeText, tone === 'error' ? { color: '#991B1B' } : tone === 'success' ? { color: colors.green } : null]}>
        {text}
      </Text>
    </View>
  );
}

export function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T | '' | undefined;
  onChange: (value: T) => void;
}) {
  return (
    <View style={kit.field}>
      <Text style={kit.label}>{label.toUpperCase()}</Text>
      <View style={kit.chips}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[kit.chip, selected && kit.chipSelected]}
            >
              <Text style={[kit.chipText, selected && kit.chipTextSelected]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ToggleRow({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={kit.toggleRow}>
      <View style={{ flex: 1 }}>
        <Text style={kit.toggleTitle}>{label}</Text>
        {description ? <Text style={kit.hint}>{description}</Text> : null}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

export function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={6} style={kit.linkButton}>
      <Text style={kit.linkText}>{label}</Text>
    </Pressable>
  );
}

/** Turn an adapter error (message + optional API code) into a sentence for the user. */
export function describeAccountError(err: unknown, messages: Record<string, string> = {}): string {
  const code = (err as { code?: string } | null)?.code;
  if (code && messages[code]) return messages[code]!;
  if (code === 'rate_limited') return 'Too many tries. Please wait a few minutes and try again.';
  if (code === 'authentication_required') return 'Please sign in first.';
  return (err as Error)?.message || 'Something went wrong. Please try again.';
}

export const kit = StyleSheet.create({
  backLink: { alignSelf: 'flex-start', paddingVertical: 8, marginBottom: 4 },
  backText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  field: { marginBottom: 14, gap: 6 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.6, color: colors.muted },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.medium,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.paper,
  },
  inputMultiline: { minHeight: 90, textAlignVertical: 'top' },
  hint: { fontSize: 12.5, color: colors.muted, lineHeight: 18 },
  notice: { borderRadius: radii.medium, padding: 12, marginBottom: 14, borderWidth: 1 },
  noticeInfo: { backgroundColor: colors.primarySoft, borderColor: colors.primaryMid },
  noticeError: { backgroundColor: '#FEF2F2', borderColor: '#FECACA' },
  noticeSuccess: { backgroundColor: colors.greenLight, borderColor: '#A7E3CF' },
  noticeText: { fontSize: 14, lineHeight: 20, color: colors.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: colors.paper,
  },
  chipSelected: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 13.5, color: colors.ink, fontWeight: '600' },
  chipTextSelected: { color: '#FFFFFF' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  toggleTitle: { fontSize: 15, fontWeight: '600', color: colors.ink },
  linkButton: { alignSelf: 'center', paddingVertical: 10 },
  linkText: { color: colors.primaryDeep, fontSize: 14.5, fontWeight: '600' },
  actions: { gap: 10, marginTop: 6 },
});
