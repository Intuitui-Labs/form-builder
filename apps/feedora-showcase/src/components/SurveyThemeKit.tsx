/**
 * Themed pieces for the survey runner (web respond.html / thank_you.html parity).
 * Logic lives in domain/surveyTheme.ts and domain/surveyFeatureDisplay.ts; these
 * components only render it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ResolvedSurveyTheme } from '../domain/surveyTheme';
import {
  MASCOT_MESSAGES,
  progressLabelText,
  type FeatureDisplay,
  type MascotMood,
} from '../domain/surveyFeatureDisplay';
import { colors, sansFont } from '../theme';

export function SurveyHeaderImage({ uri }: { uri: string | null }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  if (!uri || failed) return null;
  return (
    <Image
      source={{ uri }}
      style={styles.headerImage}
      resizeMode="cover"
      accessibilityIgnoresInvertColors
      accessible={false}
      onError={() => setFailed(true)}
    />
  );
}

export function ThemedButton({
  theme,
  label,
  onPress,
  disabled = false,
}: {
  theme: ResolvedSurveyTheme;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const b = theme.button;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: b.background,
          borderRadius: b.radius,
          paddingVertical: b.paddingVertical,
          paddingHorizontal: b.paddingHorizontal,
        },
        disabled && { opacity: 0.5 },
        pressed && !disabled && { opacity: 0.85 },
      ]}
    >
      <Text style={[styles.buttonText, { color: b.text, fontSize: b.fontSize }]}>{label}</Text>
    </Pressable>
  );
}

function ProgressFill({ style, color }: { style: FeatureDisplay['progress']['style']; color: string }) {
  if (style === 'gradient') {
    // RN has no CSS gradients without a native module; approximate the web's
    // `linear-gradient(90deg, color80, color)` with stepped opacity.
    const steps = 10;
    return (
      <View style={styles.fillRow}>
        {Array.from({ length: steps }, (_, i) => (
          <View key={i} style={{ flex: 1, backgroundColor: color, opacity: 0.5 + (0.5 * (i + 1)) / steps }} />
        ))}
      </View>
    );
  }
  if (style === 'striped') {
    return (
      <View style={[styles.fillRow, { overflow: 'hidden' }]}>
        {Array.from({ length: 80 }, (_, i) => (
          <View key={i} style={{ width: 8, marginRight: 6, backgroundColor: color }} />
        ))}
      </View>
    );
  }
  return <View style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />;
}

export function SurveyProgressBar({
  display,
  answered,
  total,
  percent,
  theme,
}: {
  display: FeatureDisplay['progress'];
  answered: number;
  total: number;
  percent: number;
  theme: ResolvedSurveyTheme;
}) {
  if (!display.enabled) return null;
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const label = progressLabelText(answered, total, display.label);
  return (
    <View style={styles.progressWrap}>
      <View
        style={styles.progressTrack}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: clamped }}
        accessibilityLabel={label ?? `${clamped}% answered`}
      >
        <View style={[styles.progressFill, { width: `${clamped}%` }]}>
          <ProgressFill style={display.style} color={display.color} />
        </View>
      </View>
      {label ? <Text style={[styles.progressLabel, { color: theme.mutedText }]}>{label}</Text> : null}
    </View>
  );
}

const MOOD_FACE: Record<MascotMood, string> = { greeting: '😺', encourage: '😼', thanks: '😻' };

/**
 * Mascot with a speech bubble. Like the web page, the greeting and halfway
 * messages show for a few seconds; the thank-you message stays.
 */
export function SurveyMascot({ display, mood }: { display: FeatureDisplay['mascot']; mood: MascotMood }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    setVisible(true);
    if (mood === 'thanks') return undefined;
    const timer = setTimeout(() => setVisible(false), mood === 'encourage' ? 5000 : 4000);
    return () => clearTimeout(timer);
  }, [mood]);
  if (!display.enabled) return null;
  const right = display.position.endsWith('right');
  return (
    <View
      style={[styles.mascotRow, right && { flexDirection: 'row-reverse' }]}
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.mascotFace} accessibilityLabel={`${display.name} the mascot`}>
        {MOOD_FACE[mood]}
      </Text>
      {visible ? (
        <View style={styles.mascotBubble}>
          <Text style={styles.mascotText}>{MASCOT_MESSAGES[mood]}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function QuestionPointsBadge({ text, theme }: { text: string | null; theme: ResolvedSurveyTheme }) {
  if (!text) return null;
  return (
    <View style={[styles.pointsBadge, { borderColor: theme.accentOnBackground }]}>
      <Text style={[styles.pointsBadgeText, { color: theme.accentOnBackground }]}>{text}</Text>
    </View>
  );
}

export function ThemedSurface({ theme, children }: { theme: ResolvedSurveyTheme | null; children: ReactNode }) {
  if (!theme) return <>{children}</>;
  return <View style={[styles.surface, { backgroundColor: theme.background }]}>{children}</View>;
}

const styles = StyleSheet.create({
  headerImage: { width: '100%', height: 180, borderRadius: 10, marginBottom: 12, backgroundColor: colors.line },
  button: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  buttonText: { fontWeight: '700', fontFamily: sansFont },
  progressWrap: { marginVertical: 8 },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: '#E8E8E0', overflow: 'hidden' },
  progressFill: { height: '100%', overflow: 'hidden' },
  fillRow: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  progressLabel: { fontSize: 12, fontWeight: '500', marginTop: 4, textAlign: 'right', fontFamily: sansFont },
  mascotRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 8 },
  mascotFace: { fontSize: 40 },
  mascotBubble: {
    flexShrink: 1,
    backgroundColor: colors.paper,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  mascotText: { color: colors.ink, fontSize: 14, fontFamily: sansFont },
  pointsBadge: { alignSelf: 'flex-end', borderWidth: 1, borderRadius: 100, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 4 },
  pointsBadgeText: { fontSize: 11, fontWeight: '700', fontFamily: sansFont },
  surface: { borderRadius: 12, padding: 12, marginHorizontal: -4 },
});
