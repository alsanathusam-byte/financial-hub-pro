import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/contexts/AuthContext';
import { Feather } from '@expo/vector-icons';
import {
  useChangePassword,
} from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

export default function SettingsScreen() {
  const colors = useColors();
  const { user, logout } = useAuth();
  const router = useRouter();
  
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  
  const changePasswordMutation = useChangePassword();

  const handleLogout = async () => {
    Alert.alert(
      "تسجيل الخروج",
      "هل أنت متأكد من تسجيل الخروج؟",
      [
        { text: "إلغاء", style: "cancel" },
        { 
          text: "تسجيل الخروج", 
          style: "destructive",
          onPress: async () => {
            await logout();
            router.replace('/(auth)/login');
          }
        }
      ]
    );
  };

  const handleChangePassword = () => {
    setError(null);
    
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('الرجاء تعبئة جميع الحقول');
      return;
    }
    
    if (newPassword.length < 6) {
      setError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    
    if (newPassword !== confirmPassword) {
      setError('كلمات المرور الجديدة غير متطابقة');
      return;
    }

    changePasswordMutation.mutate(
      { data: { currentPassword, newPassword } },
      {
        onSuccess: () => {
          setCurrentPassword('');
          setNewPassword('');
          setConfirmPassword('');
          Alert.alert("نجاح", "تم تغيير كلمة المرور بنجاح");
        },
        onError: (err) => {
          setError(err.message || 'فشل تغيير كلمة المرور');
        }
      }
    );
  };

  const getRoleName = (role?: string) => {
    switch(role) {
      case 'manager': return 'مدير النظام';
      case 'formwork_supervisor': return 'مسؤول الطوبار';
      case 'pour_supervisor': return 'مسؤول الصب';
      case 'accountant': return 'محاسب';
      case 'owner': return 'المالك';
      case 'site_engineer': return 'مسؤول مهندس موقع';
      default: return 'مستخدم';
    }
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      bottomOffset={24}
    >
      <View style={styles.profileSection}>
        <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
          <Text style={[styles.avatarText, { color: colors.primaryForeground }]}>
            {user?.name?.charAt(0) || 'م'}
          </Text>
        </View>
        <Text style={[styles.userName, { color: colors.foreground }]}>{user?.name}</Text>
        <Text style={[styles.userRole, { color: colors.mutedForeground }]}>{getRoleName(user?.role)}</Text>
        <Text style={[styles.userUsername, { color: colors.mutedForeground }]}>@{user?.username}</Text>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>تغيير كلمة المرور</Text>
        
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور الحالية</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              placeholder="أدخل كلمة المرور الحالية"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
              textAlign="right"
            />
          </View>
          
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور الجديدة</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              placeholder="أدخل كلمة المرور الجديدة"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
              textAlign="right"
            />
          </View>
          
          <View style={[styles.inputGroup, { marginBottom: 0 }]}>
            <Text style={[styles.label, { color: colors.foreground }]}>تأكيد كلمة المرور الجديدة</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              placeholder="أعد إدخال كلمة المرور الجديدة"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              textAlign="right"
            />
          </View>

          {error && (
            <Text style={[styles.errorText, { color: colors.destructive, marginTop: 16 }]}>{error}</Text>
          )}

          <Pressable 
            style={[styles.button, { backgroundColor: changePasswordMutation.isPending ? colors.muted : colors.primary, marginTop: 24 }]}
            onPress={handleChangePassword}
            disabled={changePasswordMutation.isPending}
          >
            {changePasswordMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تحديث كلمة المرور</Text>
            )}
          </Pressable>
        </View>
      </View>

      <View style={[styles.section, { marginBottom: 40 }]}>
        <Pressable 
          style={({ pressed }) => [
            styles.logoutButton, 
            { backgroundColor: colors.card, borderColor: colors.destructive + '40', opacity: pressed ? 0.8 : 1 }
          ]}
          onPress={handleLogout}
        >
          <Feather name="log-out" size={20} color={colors.destructive} />
          <Text style={[styles.logoutText, { color: colors.destructive }]}>تسجيل الخروج</Text>
        </Pressable>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 32,
  },
  profileSection: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 32,
  },
  userName: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 20,
    marginBottom: 4,
  },
  userRole: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
    marginBottom: 4,
  },
  userUsername: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
  },
  section: {
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  sectionTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
    marginBottom: 12,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
    marginBottom: 8,
    textAlign: 'left',
  },
  input: {
    fontFamily: 'Cairo_400Regular',
    height: 48,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  button: {
    height: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  },
  errorText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
    textAlign: 'center',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderWidth: 1,
    borderRadius: 16,
  },
  logoutText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  }
});
