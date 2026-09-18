import React, { useState } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CostEntry, CostInquiry, useCreateCostInquiry, useCreateCostInquiryMessage, useUploadAudioNote } from '@workspace/api-client-react';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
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
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const previewPlayer = useAudioPlayer(audioUri ? { uri: audioUri } : null);
  const createInquiry = useCreateCostInquiry();
  const addMessage = useCreateCostInquiryMessage();
  const uploadAudio = useUploadAudioNote();

  const removeLocalAudio = async (uri: string | null = audioUri) => {
    if (!uri) return;
    try {
      previewPlayer.pause();
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch {
      // The local recording is temporary; failure to remove it must not block closing the modal.
    }
  };

  const clearAudio = () => {
    const uri = audioUri;
    setAudioUri(null);
    void removeLocalAudio(uri);
  };

  const reset = () => {
    void removeLocalAudio();
    setMessage('');
    setAudioUri(null);
    setRecording(false);
    setIsSending(false);
  };

  const close = () => {
    if (recording) {
      void recorder.stop();
    }
    reset();
    onClose();
  };

  const startRecording = async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('صلاحية الميكروفون مطلوبة', 'اسمح للتطبيق باستخدام الميكروفون لتسجيل الملاحظة الصوتية.');
      return;
    }
    try {
      clearAudio();
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch {
      Alert.alert('تعذر بدء التسجيل', 'تحقق من صلاحية الميكروفون وحاول مرة أخرى.');
    }
  };

  const stopRecording = async () => {
    try {
      await recorder.stop();
      setAudioUri(recorder.uri);
      setRecording(false);
    } catch {
      Alert.alert('تعذر حفظ التسجيل', 'حاول تسجيل الملاحظة مرة أخرى.');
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
    clearAudio();
    await startRecording();
  };

  const send = async () => {
    if (!cost || (!message.trim() && !audioUri)) return;
    setIsSending(true);
    try {
      let audioUrl: string | null = null;
      if (audioUri) {
        const audioBase64 = await FileSystem.readAsStringAsync(audioUri, {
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
      onSent();
      close();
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