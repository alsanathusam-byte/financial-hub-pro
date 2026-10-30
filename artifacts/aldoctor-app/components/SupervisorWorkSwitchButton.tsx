import React from 'react';
import { Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';

export function SupervisorWorkSwitchButton() {
  const router = useRouter();
  const colors = useColors();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="العودة لاختيار نوع الأعمال"
      hitSlop={8}
      onPress={() => router.push('/(formwork_supervisor)/choose-work')}
      style={{ paddingHorizontal: 12, height: 44, justifyContent: 'center' }}
    >
      <Feather name="grid" size={20} color={colors.primary} />
    </Pressable>
  );
}
