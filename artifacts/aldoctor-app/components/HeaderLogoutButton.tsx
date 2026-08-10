import React from 'react';
import { Pressable, Alert } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

export function HeaderLogoutButton() {
  const { logout } = useAuth();
  const colors = useColors();

  const handlePress = () => {
    Alert.alert('تسجيل الخروج', 'هل تريد تسجيل الخروج من الحساب؟', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'خروج',
        style: 'destructive',
        onPress: async () => {
          await logout();
        },
      },
    ]);
  };

  return (
    <Pressable
      onPress={handlePress}
      hitSlop={8}
      style={{ paddingHorizontal: 12, height: 44, justifyContent: 'center' }}
    >
      <Feather name="log-out" size={20} color={colors.destructive} />
    </Pressable>
  );
}
