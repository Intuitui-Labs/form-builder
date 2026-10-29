// Dynamic Expo config layered on top of app.json (Expo passes app.json in as `config`).
// Google Sign-In values come from env so no client IDs live in git. See .env.example.
const PLACEHOLDER_IOS_URL_SCHEME = 'com.googleusercontent.apps.REPLACE_WITH_IOS_CLIENT_ID_PREFIX';

module.exports = ({ config }) => {
  const iosUrlScheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME || PLACEHOLDER_IOS_URL_SCHEME;
  const iosBundleIdentifier = process.env.FEEDORA_IOS_BUNDLE_ID || config.ios?.bundleIdentifier || 'com.intuituilabs.feedora';
  const androidPackage = process.env.FEEDORA_ANDROID_PACKAGE || config.android?.package || 'com.intuituilabs.feedora';

  return {
    ...config,
    ios: { ...config.ios, bundleIdentifier: iosBundleIdentifier },
    android: { ...config.android, package: androidPackage },
    plugins: [
      ...(config.plugins ?? []),
      // Native Google Sign-In (needs a dev build; does not run in Expo Go).
      // Without Firebase the plugin only needs the iOS URL scheme (reversed iOS client ID).
      ['@react-native-google-signin/google-signin', { iosUrlScheme }],
    ],
    extra: {
      ...config.extra,
      googleSignIn: {
        enabled: process.env.EXPO_PUBLIC_FEEDORA_GOOGLE_SIGNIN === 'true',
        webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '',
        iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '',
        iosUrlSchemeIsPlaceholder: iosUrlScheme === PLACEHOLDER_IOS_URL_SCHEME,
      },
    },
  };
};
