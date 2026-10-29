/**
 * Web / default build: native Google Sign-In is not available here.
 * The native implementation lives in googleSignIn.native.ts (Metro picks it on iOS/Android).
 * Web users can use the Django site's own Google button instead.
 */
export type GoogleIdTokenResult = { status: 'success'; idToken: string } | { status: 'cancelled' };

export function isNativeGoogleSignInAvailable(): boolean {
  return false;
}

export async function getGoogleIdToken(): Promise<GoogleIdTokenResult> {
  throw new Error('Google sign-in is only available in the Feedora iOS and Android apps.');
}
