import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';

export type RecordedAudio = { base64: string; mimeType: string };

const MIME_BY_EXTENSION: Record<string, string> = {
  m4a: 'audio/m4a',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  '3gp': 'audio/3gpp',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
};

function mimeFromUri(uri: string, fallback: string): string {
  const extension = uri.split('?')[0]?.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXTENSION[extension] ?? fallback;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read recording'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Reads a finished expo-audio recording as base64 with its MIME type.
 * On the web the recording is a blob: URL, which expo-file-system cannot read.
 */
export async function readRecording(uri: string): Promise<RecordedAudio> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    const mimeType = (blob.type || 'audio/webm').split(';')[0]!.trim();
    return { base64: await blobToBase64(blob), mimeType };
  }
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
  const fallback = Platform.OS === 'android' ? 'audio/3gpp' : 'audio/m4a';
  return { base64, mimeType: mimeFromUri(uri, fallback) };
}
