import { Platform, Share } from 'react-native';

/**
 * Hand a CSV to the user without extra native modules.
 * Web: triggers a browser download. iOS/Android: opens the system share sheet
 * with the CSV text, so it can be saved to Files, mailed, or sent to a laptop.
 * Large exports can be slow over the share sheet; expo-sharing with a file is
 * the follow-up if that becomes a problem (needs a native rebuild).
 */
export async function shareCsv(filename: string, csv: string): Promise<'downloaded' | 'shared' | 'dismissed'> {
  if (Platform.OS === 'web') {
    const doc = (globalThis as { document?: any }).document;
    const urlApi = (globalThis as { URL?: any }).URL;
    if (doc && urlApi?.createObjectURL) {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const href = urlApi.createObjectURL(blob);
      const anchor = doc.createElement('a');
      anchor.href = href;
      anchor.download = filename;
      doc.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => urlApi.revokeObjectURL(href), 1000);
      return 'downloaded';
    }
  }
  const result = await Share.share({ title: filename, message: csv });
  return result.action === Share.dismissedAction ? 'dismissed' : 'shared';
}
