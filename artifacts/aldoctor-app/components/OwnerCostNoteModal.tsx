import React, { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CostEntry, CostInquiry, useCreateCostInquiry, useCreateCostInquiryMessage, useUploadAudioNote } from '@workspace/api-client-react';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';

type OwnerCostNoteModalProps = {
  cost: CostEntry | null;
  inquiry?: CostInquiry;
  colors: any;
  visible: boolean;
  onClose: () => void;
  onSent: () => void;
};

export function OwnerCostNoteModal({ cost, inquiry, colors, visible, onClose, onSent }: OwnerCostNoteModalProps) {
  const [message, setMessage] = useState('');
  const [recording, setRecording] = useState(false);
  const [audioUri, setAudioUri] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const audioUriRef = useRef<string | null>(null);
  const recordingRef = useRef(false);
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const previewPlayer = useAudioPlayer(audioUri ? { uri: audioUri } : null);
  const createInquiry = useCreateCostInquiry();
  const addMessage = useCreateCostInquiryMessage();
  const uploadAudio = useUploadAudioNote();

  const removeLocalAudio = async (uri: string | null) => {
    if (!uri) return;
    try {
      previewPlayer.pause();
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // The local recording is temporary; failure to remove it must not block closing the modal.
    }
  };

  const clearAudio = async () => {
    const uri = audioUriRef.current;
    audioUriRef.current = null;
    setAudioUri(null);
    await removeLocalAudio(uri);
  };

  const discardRecording = async () => {
    let uri = audioUriRef.current;
    if (recordingRef.current || recorder.isRecording) {
      try {
        await recorder.stop();
        uri = uri ?? recorder.uri;
      } catch {
        // The recorder may already have been released by the native audio session.
      }
    }
    recordingRef.current = false;
    audioUriRef.current = null;
    setRecording(false);
    setAudioUri(null);
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
    }).catch(() => undefined);
    await removeLocalAudio(uri);
  };

  useEffect(() => {
    return () => {
      let uri = audioUriRef.current;
      const cleanup = async () => {
        if (recordingRef.current || recorder.isRecording) {
          try {
            await recorder.stop();
            uri = uri ?? recorder.uri;
          } catch {
            // Cleanup is best effort when the screen is already being removed.
          }
        }
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          interruptionMode: 'mixWithOthers',
        }).catch(() => undefined);
        if (uri) {
          await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
        }
      };
      void cleanup();
    };
  }, [recorder]);

  const reset = async () => {
    await discardRecording();
    setMessage('');
    setIsSending(false);
  };

  const close = async () => {
    await reset();
    onClose();
  };

  const startRecording = async () => {
    if (recordingRef.current || isSending) return;
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('صلاحية الميكروفون مطلوبة', 'اسمح للتطبيق باستخدام الميكروفون لتسجيل الملاحظة الصوتية.');
      return;
    }
    try {
      await clearAudio();
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        interruptionMode: 'doNotMix',
        shouldRouteThroughEarpiece: false,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingRef.current = true;
      setRecording(true);
    } catch {
      recordingRef.current = false;
      setRecording(false);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
      }).catch(() => undefined);
      Alert.alert('تعذر بدء التسجيل', 'تحقق من صلاحية الميكروفون وحاول مرة أخرى.');
    }
  };

  const stopRecording = async () => {
    if (!recordingRef.current && !recorder.isRecording) return;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('Recording did not produce a local URI');
      audioUriRef.current = uri;
      setAudioUri(uri);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
      }).catch(() => undefined);
    } catch {
      Alert.alert('تعذر حفظ التسجيل', 'حاول تسجيل الملاحظة مرة أخرى.');
    } finally {
      recordingRef.current = false;
      setRecording(false);
    }
  };

  const replayRecording = () => {
    if (!audioUri) return;
    if (previewPlayer.playing) {
      previewPlayer.pause();
    } else {
      previewPlayer.play();
    }
  };

  const replaceRecording = async () => {
    await clearAudio();
    await startRecording();
  };

  const send = async () => {
    const currentAudioUri = audioUriRef.current;
    if (!cost || (!message.trim() && !currentAudioUri)) return;
    setIsSending(true);
    try {
      let audioUrl: string | null = null;
      if (currentAudioUri) {
        const audioBase64 = await FileSystem.readAsStringAsync(currentAudioUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        const mimeType = Platform.OS === 'web'
          ? 'audio/webm'
          : Platform.OS === 'android'
            ? 'audio/3gpp'
            : 'audio/m4a';
        const uploaded = await uploadAudio.mutateAsync({ data: { audioBase64, mimeType } });
        audioUrl = uploaded.url;
      }
      const payload = { message: message.trim(), audioUrl };
      if (inquiry) {
        await addMessage.mutateAsync({ id: inquiry.id, data: payload });
      } else {
        await createInquiry.mutateAsync({ id: cost.projectId, data: { costId: cost.id, ...payload } });
      }
      await close();
      onSent();
    } catch {
      setIsSending(false);
      Alert.alert('تعذر إرسال الملاحظة', 'تحقق من الاتصال وحاول مرة أخرى.');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <View style={styles.overlay}>
        <View style={[styles.modal, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.foreground }]}>إضافة ملاحظة</Text>
              <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
                {cost?.description ?? ''}
              </Text>
            </View>
            <Pressable onPress={close} accessibilityLabel="إغلاق نافذة الملاحظة">
              <Feather name="x" size={22} color={colors.foreground} />
            </Pressable>
          </View>

          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="اكتب ملاحظتك هنا..."
            placeholderTextColor={colors.mutedForeground}
            multiline
            textAlign="right"
            style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.background }]}
          />

          {audioUri && !recording && (
            <View style={[styles.recordedRow, { backgroundColor: colors.primary + '12' }]}>
              <Pressable onPress={replayRecording} accessibilityLabel={previewPlayer.playing ? 'إيقاف التسجيل قبل الإرسال' : 'تشغيل التسجيل قبل الإرسال'}>
                <Feather name={previewPlayer.playing ? 'pause' : 'play'} size={18} color={colors.primary} />
              </Pressable>
              <Text style={[styles.recordedText, { color: colors.primary }]}>
                {previewPlayer.playing ? 'تشغيل التسجيل...' : 'معاينة التسجيل قبل الإرسال'}
              </Text>
              <Pressable onPress={replaceRecording} disabled={isSending} accessibilityLabel="إعادة تسجيل الملاحظة الصوتية">
                <Feather name="refresh-cw" size={17} color={colors.primary} />
              </Pressable>
              <Pressable onPress={clearAudio} disabled={isSending} accessibilityLabel="حذف التسجيل الصوتي">
                <Feather name="trash-2" size={17} color={colors.destructive} />
              </Pressable>
            </View>
          )}

          <View style={styles.actions}>
            <Pressable
              onPress={recording ? stopRecording : startRecording}
              disabled={isSending}
              style={[styles.recordButton, { borderColor: recording ? colors.destructive : colors.border }]}
            >
              <Feather name={recording ? 'square' : 'mic'} size={17} color={recording ? colors.destructive : colors.primary} />
              <Text style={[styles.recordButtonText, { color: recording ? colors.destructive : colors.primary }]}>
                {recording ? 'إيقاف التسجيل' : 'تسجيل صوتي'}
              </Text>
            </Pressable>
            <Pressable
              onPress={send}
              disabled={isSending || (!message.trim() && !audioUri) || recording}
              style={[styles.sendButton, { backgroundColor: colors.primary, opacity: isSending || (!message.trim() && !audioUri) || recording ? 0.5 : 1 }]}
            >
              <Feather name="send" size={16} color={colors.primaryForeground} />
              <Text style={[styles.sendButtonText, { color: colors.primaryForeground }]}>
                {isSending ? 'جارٍ الإرسال...' : 'إرسال الملاحظة'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#00000070', justifyContent: 'center', padding: 16 },
  modal: { borderRadius: 18, padding: 18 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 16 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 19, textAlign: 'right' },
  subtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 3, textAlign: 'right' },
  input: { minHeight: 120, borderWidth: 1, borderRadius: 12, padding: 12, fontFamily: 'Cairo_400Regular', fontSize: 14, textAlignVertical: 'top' },
  recordedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, padding: 10, marginTop: 10 },
  recordedText: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  recordButton: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderRadius: 10 },
  recordButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  sendButton: { flex: 1, minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10 },
  sendButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
});