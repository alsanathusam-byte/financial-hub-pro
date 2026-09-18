import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CostInquiry, useCreateCostInquiryMessage, useDeleteCostInquiry, useMarkCostInquiryRead } from '@workspace/api-client-react';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import { useUploadAudioNote } from '@workspace/api-client-react';

type InquiryColors = {
  card: string;
  border: string;
  foreground: string;
  mutedForeground: string;
  primary: string;
  primaryForeground: string;
  background: string;
  destructive: string;
};

export function CostInquiryThread({
  inquiry,
  colors,
  canReply,
  onUpdated,
  canDelete = false,
  onDeleted,
  markReadOnOpen = false,
}: {
  inquiry: CostInquiry;
  colors: InquiryColors;
  canReply: boolean;
  onUpdated?: () => void;
  canDelete?: boolean;
  onDeleted?: () => void;
  markReadOnOpen?: boolean;
}) {
  const [reply, setReply] = useState('');
  const [replyAudioUri, setReplyAudioUri] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const replyAudioUriRef = useRef<string | null>(null);
  const recordingRef = useRef(false);
  const replyMutation = useCreateCostInquiryMessage();
  const uploadAudio = useUploadAudioNote();
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const replyPreviewPlayer = useAudioPlayer(replyAudioUri ? { uri: replyAudioUri } : null);
  const deleteMutation = useDeleteCostInquiry();
  const markReadMutation = useMarkCostInquiryRead();
  const [isOpen, setIsOpen] = useState(!markReadOnOpen);

  const openThread = () => {
    if (isOpen) return;
    setIsOpen(true);
    if (inquiry.unreadCount > 0) {
      markReadMutation.mutate(
        { id: inquiry.id },
        { onSuccess: () => onUpdated?.() },
      );
    }
  };

  const startRecording = async () => {
    if (recordingRef.current || isSending) return;
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('صلاحية الميكروفون مطلوبة', 'اسمح للتطبيق باستخدام الميكروفون لتسجيل الرد.');
      return;
    }
    try {
      await clearReplyAudio();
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

  const clearReplyAudio = async () => {
    const uri = replyAudioUriRef.current;
    replyAudioUriRef.current = null;
    setReplyAudioUri(null);
    if (uri) {
      replyPreviewPlayer.pause();
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    }
  };

  useEffect(() => {
    return () => {
      let uri = replyAudioUriRef.current;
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

  const stopRecording = async () => {
    if (!recordingRef.current && !recorder.isRecording) return;
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('Recording did not produce a local URI');
      replyAudioUriRef.current = uri;
      setReplyAudioUri(uri);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
      }).catch(() => undefined);
    } catch {
      Alert.alert('تعذر حفظ التسجيل', 'حاول تسجيل الرد مرة أخرى.');
    } finally {
      recordingRef.current = false;
      setRecording(false);
    }
  };

  const sendReply = async () => {
    const message = reply.trim();
    const currentAudioUri = replyAudioUriRef.current;
    if ((!message && !currentAudioUri) || replyMutation.isPending || uploadAudio.isPending || recording || isSending) return;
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
      await replyMutation.mutateAsync({ id: inquiry.id, data: { message, audioUrl } });
      setReply('');
      await clearReplyAudio();
      onUpdated?.();
    } catch {
      Alert.alert('تعذر إرسال الرد', 'تحقق من الاتصال وحاول مرة أخرى.');
    } finally {
      setIsSending(false);
    }
  };

  const toggleReplyPreview = () => {
    if (!replyAudioUri) return;
    if (replyPreviewPlayer.playing) replyPreviewPlayer.pause();
    else replyPreviewPlayer.play();
  };

  const handleDelete = () => {
    Alert.alert(
      'حذف الاستفسار',
      'سيتم حذف الاستفسار وجميع رسائله نهائيًا. هل تريد المتابعة؟',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () => {
            deleteMutation.mutate(
              { id: inquiry.id },
              {
                onSuccess: () => onDeleted?.(),
                onError: () => Alert.alert('تعذر حذف الاستفسار', 'تحقق من الاتصال وحاول مرة أخرى.'),
              },
            );
          },
        },
      ],
    );
  };

  return (
    <View style={{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
        <Pressable onPress={markReadOnOpen ? openThread : undefined} style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Cairo_700Bold', fontSize: 15 }}>
            استفسار عن: {inquiry.costDescription}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 }}>
            {inquiry.costAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ
          </Text>
          {markReadOnOpen && inquiry.unreadCount > 0 && (
            <View style={{ alignSelf: 'flex-start', backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginTop: 6 }}>
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Cairo_700Bold', fontSize: 11 }}>
                {inquiry.unreadCount} رد جديد
              </Text>
            </View>
          )}
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {canDelete && (
            <Pressable onPress={handleDelete} disabled={deleteMutation.isPending} accessibilityLabel="حذف الاستفسار">
              {deleteMutation.isPending
                ? <ActivityIndicator size="small" color={colors.destructive} />
                : <Feather name="trash-2" size={18} color={colors.destructive} />}
            </Pressable>
          )}
          {markReadOnOpen ? (
            <Pressable onPress={openThread} accessibilityLabel={isOpen ? 'إغلاق المحادثة' : 'فتح المحادثة'}>
              <Feather name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={colors.primary} />
            </Pressable>
          ) : (
            <Feather name="message-circle" size={20} color={colors.primary} />
          )}
        </View>
      </View>
      {!isOpen && markReadOnOpen && (
        <Pressable onPress={openThread} style={{ marginTop: 10, paddingVertical: 5 }}>
          <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' }}>
            اضغط لفتح المحادثة
          </Text>
        </Pressable>
      )}
      {isOpen && (
        <View style={{ marginTop: 12 }}>
          {inquiry.messages.map((message) => (
            <View
              key={message.id}
              style={{
                alignSelf: message.senderId === inquiry.ownerId ? 'flex-start' : 'flex-end',
                maxWidth: '88%',
                backgroundColor: message.senderId === inquiry.ownerId ? colors.background : colors.primary + '16',
                borderRadius: 10,
                padding: 10,
                marginBottom: 8,
              }}
            >
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Cairo_600SemiBold', fontSize: 11, marginBottom: 3 }}>
                {message.senderName}
              </Text>
              {message.body ? (
                <Text style={{ color: colors.foreground, fontFamily: 'Cairo_400Regular', fontSize: 14, lineHeight: 21 }}>
                  {message.body}
                </Text>
              ) : null}
              {message.audioUrl ? <AudioNoteMessage url={message.audioUrl} colors={colors} /> : null}
            </View>
          ))}
        </View>
      )}
      {isOpen && canReply && (
        <View style={{ marginTop: 4 }}>
          {replyAudioUri && !recording && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 7 }}>
            <Pressable onPress={toggleReplyPreview} disabled={isSending} accessibilityLabel={replyPreviewPlayer.playing ? 'إيقاف معاينة الرد الصوتي' : 'تشغيل معاينة الرد الصوتي'}>
                <Feather name={replyPreviewPlayer.playing ? 'pause' : 'play'} size={15} color={colors.primary} />
              </Pressable>
              <Text style={{ flex: 1, color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 11, textAlign: 'right' }}>
                {replyPreviewPlayer.playing ? 'تشغيل معاينة الرد...' : 'معاينة الرد الصوتي'}
              </Text>
              <Pressable onPress={clearReplyAudio} disabled={isSending} accessibilityLabel="حذف الرد الصوتي">
                <Feather name="trash-2" size={15} color={colors.destructive} />
              </Pressable>
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <TextInput
            value={reply}
            onChangeText={setReply}
            placeholder="اكتب ردك..."
            placeholderTextColor={colors.mutedForeground}
            multiline
            textAlign="right"
            style={{
              flex: 1,
              minHeight: 42,
              maxHeight: 100,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 9,
              paddingHorizontal: 10,
              paddingVertical: 8,
              color: colors.foreground,
              fontFamily: 'Cairo_400Regular',
              backgroundColor: colors.background,
            }}
          />
            <Pressable
            onPress={recording ? stopRecording : startRecording}
              disabled={replyMutation.isPending || uploadAudio.isPending || isSending}
            style={{
              width: 42,
              height: 42,
              borderRadius: 9,
              justifyContent: 'center',
              alignItems: 'center',
              borderWidth: 1,
              borderColor: recording ? colors.destructive : colors.border,
            }}
            accessibilityLabel={recording ? 'إيقاف تسجيل الرد' : 'تسجيل رد صوتي'}
          >
            <Feather name={recording ? 'square' : 'mic'} size={17} color={recording ? colors.destructive : colors.primary} />
          </Pressable>
          <Pressable
            onPress={sendReply}
            disabled={(!reply.trim() && !replyAudioUri) || replyMutation.isPending || uploadAudio.isPending || recording || isSending}
            style={{ width: 42, height: 42, borderRadius: 9, justifyContent: 'center', alignItems: 'center', backgroundColor: (!reply.trim() && !replyAudioUri) || recording || isSending ? colors.mutedForeground + '40' : colors.primary }}
          >
            {replyMutation.isPending || uploadAudio.isPending || isSending
              ? <ActivityIndicator size="small" color={colors.primaryForeground} />
              : <Feather name="send" size={17} color={colors.primaryForeground} />}
          </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function AudioNoteMessage({ url, colors }: { url: string; colors: InquiryColors }) {
  const player = useAudioPlayer({ uri: url });
  const isPlaying = player.playing;
  return (
    <Pressable
      onPress={() => (isPlaying ? player.pause() : player.play())}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 5 }}
      accessibilityLabel={isPlaying ? 'إيقاف الملاحظة الصوتية' : 'تشغيل الملاحظة الصوتية'}
    >
      <Feather name={isPlaying ? 'pause' : 'play'} size={15} color={colors.primary} />
      <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 12 }}>
        {isPlaying ? 'إيقاف التسجيل' : 'تشغيل التسجيل الصوتي'}
      </Text>
    </Pressable>
  );
}