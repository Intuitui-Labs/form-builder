import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useFeedora } from '../feedora';
import { colors } from '../theme';

/**
 * Gentle reminder for signed-in accounts whose e-mail is not verified.
 * Never blocks anything; "Later" hides it until the app restarts.
 * Only shown when the backend reports emailVerified === false.
 */
export function EmailVerifyBanner() {
  const { authUser } = useFeedora();
  const pathname = usePathname();
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);

  if (!authUser || authUser.emailVerified !== false) return null;
  if (dismissedFor === authUser.id || pathname.startsWith('/verify-email')) return null;

  return (
    <View style={styles.banner} accessibilityRole="summary">
      <Text style={styles.text} numberOfLines={2}>
        Please verify {authUser.email || 'your e-mail'} so you can recover your account.
      </Text>
      <Pressable accessibilityRole="button" onPress={() => router.push('/verify-email' as never)} style={styles.primary}>
        <Text style={styles.primaryText}>Verify</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Remind me later" onPress={() => setDismissedFor(authUser.id)} hitSlop={8}>
        <Text style={styles.later}>Later</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 14,
    backgroundColor: colors.primarySoft,
    borderBottomWidth: 1,
    borderBottomColor: colors.primaryMid,
  },
  text: { flex: 1, fontSize: 12.5, color: colors.ink, lineHeight: 17 },
  primary: { backgroundColor: colors.primaryDeep, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 5 },
  primaryText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  later: { color: colors.muted, fontSize: 12, fontWeight: '600' },
});
