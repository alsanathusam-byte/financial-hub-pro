import React, { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useCreateCostInquiryMessage, CostInquiry } from '@workspace/api-client-react';
import { useAudioPlayer } from 'expo-audio';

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
}: {
  inquiry: CostInquiry;
  colors: InquiryColors;
  canReply: boolean;
  onUpdated?: () => void;
}) {
  const [reply, setReply] = useState('');
  const replyMutation = useCreateCostInquiryMessage();

  const sendReply = () => {
    const message = reply.trim();
    if (!message || replyMutation.isPending) return;
    replyMutation.mutate(
      { id: inquiry.id, data: { message } },
      {
        onSuccess: () => {
          setReply('');
          onUpdated?.();
        },
      },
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
        <Feather name="message-circle" size={20} color={colors.primary} />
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
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 4 }}>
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
            onPress={sendReply}
            disabled={!reply.trim() || replyMutation.isPending}
            style={{ width: 42, height: 42, borderRadius: 9, justifyContent: 'center', alignItems: 'center', backgroundColor: !reply.trim() ? colors.mutedForeground + '40' : colors.primary }}
          >
            {replyMutation.isPending
              ? <ActivityIndicator size="small" color={colors.primaryForeground} />
              : <Feather name="send" size={17} color={colors.primaryForeground} />}
          </Pressable>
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