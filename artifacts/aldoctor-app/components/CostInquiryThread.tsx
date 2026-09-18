import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CostInquiry, useCreateCostInquiryMessage, useDeleteCostInquiry } from '@workspace/api-client-react';
import { RecordingPresets, requestRecordingPermissionsAsync, useAudioPlayer, useAudioRecorder } from 'expo-audio';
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
}: {
  inquiry: CostInquiry;
  colors: InquiryColors;
  canReply: boolean;
  onUpdated?: () => void;
  canDelete?: boolean;
  onDeleted?: () => void;
}) {
  const [reply, setReply] = useState('');
  const [replyAudioUri, setReplyAudioUri] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const replyMutation = useCreateCostInquiryMessage();
  const uploadAudio = useUploadAudioNote();
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);
  const replyPreviewPlayer = useAudioPlayer(replyAudioUri ? { uri: replyAudioUri } : null);
  const deleteMutation = useDeleteCostInquiry();

  const startRecording = async () => {
    const permission = await requestRecordingPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('صلاحية الميكروفون مطلوبة', 'اسمح للتطبيق باستخدام الميكروفون لتسجيل الرد.');
      return;
    }
    try {
      clearReplyAudio();
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true);
    } catch {
      Alert.alert('تعذر بدء التسجيل', 'تحقق من صلاحية الميكروفون وحاول مرة أخرى.');
    }
  };

  const clearReplyAudio = () => {
    const uri = replyAudioUri;
    setReplyAudioUri(null);
    if (uri) {
      replyPreviewPlayer.pause();
      void FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
    }
  };

  const stopRecording = async () => {
    try {
      await recorder.stop();
      setReplyAudioUri(recorder.uri);
      setRecording(false);
    } catch {
      setRecording(false);
      Alert.alert('تعذر حفظ التسجيل', 'حاول تسجيل الرد مرة أخرى.');
    }
  };

  const sendReply = async () => {
    const message = reply.trim();
    if ((!message && !replyAudioUri) || replyMutation.isPending || recording) return;
    try {
      let audioUrl: string | null = null;
      if (replyAudioUri) {
        const audioBase64 = await FileSystem.readAsStringAsync(replyAudioUri, {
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
      clearReplyAudio();
      onUpdated?.();
    } catch {
      Alert.alert('تعذر إرسال الرد', 'تحقق من الاتصال وحاول مرة أخرى.');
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
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Cairo_700Bold', fontSize: 15 }}>
            استفسار عن: {inquiry.costDescription}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 }}>
            {inquiry.costAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {canDelete && (
            <Pressable onPress={handleDelete} disabled={deleteMutation.isPending} accessibilityLabel="حذف الاستفسار">
              {deleteMutation.isPending
                ? <ActivityIndicator size="small" color={colors.destructive} />
                : <Feather name="trash-2" size={18} color={colors.destructive} />}
            </Pressable>
          )}
          <Feather name="message-circle" size={20} color={colors.primary} />
        </View>
      </View>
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
      {canReply && (
        <View style={{ marginTop: 4 }}>
          {replyAudioUri && !recording && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 7 }}>
              <Pressable onPress={toggleReplyPreview} accessibilityLabel={replyPreviewPlayer.playing ? 'إيقاف معاينة الرد الصوتي' : 'تشغيل معاينة الرد الصوتي'}>
                <Feather name={replyPreviewPlayer.playing ? 'pause' : 'play'} size={15} color={colors.primary} />
              </Pressable>
              <Text style={{ flex: 1, color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 11, textAlign: 'right' }}>
                {replyPreviewPlayer.playing ? 'تشغيل معاينة الرد...' : 'معاينة الرد الصوتي'}
              </Text>
              <Pressable onPress={clearReplyAudio} accessibilityLabel="حذف الرد الصوتي">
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
            disabled={replyMutation.isPending || uploadAudio.isPending}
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
            disabled={(!reply.trim() && !replyAudioUri) || replyMutation.isPending || uploadAudio.isPending || recording}
            style={{ width: 42, height: 42, borderRadius: 9, justifyContent: 'center', alignItems: 'center', backgroundColor: (!reply.trim() && !replyAudioUri) || recording ? colors.mutedForeground + '40' : colors.primary }}
          >
            {replyMutation.isPending || uploadAudio.isPending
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