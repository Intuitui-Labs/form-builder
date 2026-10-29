import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { getGoogleSignInConfig } from '../googleSignInConfig';

export type GoogleIdTokenResult = { status: 'success'; idToken: string } | { status: 'cancelled' };

let configured = false;

function nativeModulePresent(): boolean {
  try {
    return Boolean(TurboModuleRegistry.get('RNGoogleSignin') ?? (NativeModules as Record<string, unknown>).RNGoogleSignin);
  } catch {
    return false;
  }
}

/**
 * True only in a dev/production build that contains the native module, with the
 * feature flag on and real client IDs. Expo Go (storeClient) never qualifies, so
 * the library is never loaded there.
 */
export function isNativeGoogleSignInAvailable(): boolean {
  const config = getGoogleSignInConfig();
  if (!config.enabled || !config.webClientId) return false;
  if (Platform.OS === 'ios' && !config.iosClientId) return false;
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
  return nativeModulePresent();
}

/** Open the native Google account picker and return the ID token for POST /api/v1/auth/google/. */
export async function getGoogleIdToken(): Promise<GoogleIdTokenResult> {
  if (!isNativeGoogleSignInAvailable()) {
    throw new Error('Google sign-in is not set up in this build.');
  }
  // Loaded lazily: the module calls TurboModuleRegistry.getEnforcing at import time.
  const { GoogleSignin, isCancelledResponse, isErrorWithCode, statusCodes } = await import(
    '@react-native-google-signin/google-signin'
  );
  const config = getGoogleSignInConfig();
  if (!configured) {
    GoogleSignin.configure({
      webClientId: config.webClientId, // the ID token's audience; must be in the server's FEEDORA_GOOGLE_CLIENT_IDS
      ...(config.iosClientId ? { iosClientId: config.iosClientId } : {}),
      offlineAccess: false,
    });
    configured = true;
  }
  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const response = await GoogleSignin.signIn();
    if (isCancelledResponse(response)) return { status: 'cancelled' };
    const idToken = response.data.idToken;
    if (!idToken) throw new Error('Google did not return an ID token. Check the Web client ID.');
    return { status: 'success', idToken };
  } catch (err) {
    if (isErrorWithCode(err)) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) return { status: 'cancelled' };
      if (err.code === statusCodes.IN_PROGRESS) throw new Error('Google sign-in is already open.');
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new Error('Google Play services are not available on this device.');
    }
    throw err;
  }
}
