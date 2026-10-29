import Constants from 'expo-constants';

export interface GoogleSignInConfig {
  readonly enabled: boolean;
  readonly webClientId: string;
  readonly iosClientId: string;
}

const isReal = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && !value.includes('REPLACE_WITH');

/**
 * Google Sign-In settings from EXPO_PUBLIC_* env (inlined at bundle time), falling
 * back to app.config.js `extra.googleSignIn`. Placeholder values count as missing.
 */
export function getGoogleSignInConfig(): GoogleSignInConfig {
  const extra = (Constants.expoConfig?.extra?.googleSignIn ?? {}) as Record<string, unknown>;
  const flag = process.env.EXPO_PUBLIC_FEEDORA_GOOGLE_SIGNIN ?? (extra.enabled === true ? 'true' : '');
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || extra.webClientId;
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || extra.iosClientId;
  return {
    enabled: flag === 'true',
    webClientId: isReal(webClientId) ? webClientId : '',
    iosClientId: isReal(iosClientId) ? iosClientId : '',
  };
}
