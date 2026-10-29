import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { getGoogleIdToken, isNativeGoogleSignInAvailable } from '../adapters/googleSignIn';
import type { UserRole } from '../domain/authTypes';
import { accountPort } from '../feedora';
import { colors, radii } from '../theme';

const GOOGLE_ERRORS: Record<string, string> = {
  account_exists: 'An account with this e-mail already exists. Sign in with your password once to continue.',
  persona_not_allowed: 'This Google account does not have creator access. Sign in as a respondent.',
  google_login_disabled: 'Google sign-in is turned off on the server.',
  google_not_configured: 'Google sign-in is not configured on the server yet.',
  email_not_verified: 'Your Google account e-mail is not verified.',
};

/**
 * "Continue with Google". Renders nothing unless the build has the native module,
 * the EXPO_PUBLIC_FEEDORA_GOOGLE_SIGNIN flag is on, and real client IDs are set.
 */
export function GoogleSignInButton({
  role,
  onSignedIn,
  onError,
}: {
  role: UserRole;
  onSignedIn: () => void;
  onError: (message: string | null) => void;
}) {
  const [busy, setBusy] = useState(false);
  if (!accountPort.signInWithGoogleIdToken || !isNativeGoogleSignInAvailable()) return null;

  const start = async () => {
    setBusy(true);
    onError(null);
    try {
      const result = await getGoogleIdToken();
      if (result.status === 'cancelled') return;
      await accountPort.signInWithGoogleIdToken!(result.idToken, role);
      onSignedIn();
    } catch (err) {
      const code = (err as { code?: string }).code;
      onError((code && GOOGLE_ERRORS[code]) || (err as Error).message || 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      onPress={start}
      disabled={busy}
      style={[styles.button, busy && { opacity: 0.7 }]}
    >
      {busy ? <ActivityIndicator color={colors.ink} size="small" /> : <Text style={styles.text}>G  Continue with Google</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.medium,
    paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: colors.paper,
  },
  text: { fontSize: 15, fontWeight: '700', color: colors.ink },
});
