import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useLogin } from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { deleteStoredValue, getStoredValue, setStoredValue } from '@/lib/storage';
import { Feather } from '@expo/vector-icons';

const REMEMBER_ME_KEY = 'remember_me_credentials';

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { login } = useAuth();
  const loginMutation = useLogin();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const passwordRef = useRef<TextInput>(null);

  useEffect(() => {
    const loadSavedCredentials = async () => {
      try {
        const saved = await getStoredValue(REMEMBER_ME_KEY);
        if (saved) {
          const { username: savedUsername, password: savedPassword } = JSON.parse(saved);
          setUsername(savedUsername);
          if (typeof savedPassword === 'string') setPassword(savedPassword);
          setRememberMe(true);
        }
      } catch (e) {
        // ignore errors reading saved credentials
      }
    };
    loadSavedCredentials();
  }, []);

  const handleLogin = () => {
    setError(null);
    if (!username.trim() || !password.trim()) {
      setError('الرجاء إدخال اسم المستخدم وكلمة المرور.');
      return;
    }

    loginMutation.mutate(
      { data: { username: username.trim(), password: password.trim() } },
      {
        onSuccess: async (res) => {
          if (rememberMe) {
            await setStoredValue(
              REMEMBER_ME_KEY,
              // On the web this lands in localStorage, so keep only the username there;
              // phones keep it in the encrypted SecureStore.
              JSON.stringify(Platform.OS === 'web'
                ? { username: username.trim() }
                : { username: username.trim(), password: password.trim() })
            );
          } else {
            await deleteStoredValue(REMEMBER_ME_KEY);
          }
          login(res.user, res.token);
        },
        onError: (err) => {
          setError(err.message || 'فشل تسجيل الدخول. تأكد من بياناتك.');
        },
      }
    );
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        paddingTop: insets.top + 20,
        paddingBottom: insets.bottom + 20,
        paddingHorizontal: 24,
      }}
      bottomOffset={20}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <View style={[styles.iconContainer, { backgroundColor: colors.primary }]}>
          <Feather name="hard-drive" size={40} color={colors.primaryForeground} />
        </View>
        <Text style={[styles.title, { color: colors.foreground }]}>شركة الدكتور للإسكان</Text>
        <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>نظام إدارة المشاريع الهندسية</Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>اسم المستخدم</Text>
          <TextInput
            style={[
              styles.input,
              { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input },
            ]}
            placeholder="أدخل اسم المستخدم"
            placeholderTextColor={colors.mutedForeground}
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            accessibilityLabel="اسم المستخدم"
            editable={!loginMutation.isPending}
            textAlign="right"
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور</Text>
          <View>
          <TextInput
            ref={passwordRef}
            style={[
              styles.input,
              { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input, paddingLeft: 52 },
            ]}
            autoComplete="password"
            returnKeyType="go"
            onSubmitEditing={handleLogin}
            accessibilityLabel="كلمة المرور"
            placeholder="أدخل كلمة المرور"
            placeholderTextColor={colors.mutedForeground}
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPassword}
            editable={!loginMutation.isPending}
            textAlign="right"
          />
          <Pressable
            onPress={() => setShowPassword(v => !v)}
            accessibilityRole="button"
            accessibilityLabel={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
            hitSlop={8}
            style={styles.eye}
          >
            <Feather name={showPassword ? 'eye-off' : 'eye'} size={20} color={colors.mutedForeground} />
          </Pressable>
          </View>
        </View>

        <Pressable
          style={styles.rememberMeRow}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: rememberMe }}
          onPress={() => setRememberMe((prev) => !prev)}
          disabled={loginMutation.isPending}
        >
          <View
            style={[
              styles.checkbox,
              {
                borderColor: rememberMe ? colors.primary : colors.input,
                backgroundColor: rememberMe ? colors.primary : 'transparent',
              },
            ]}
          >
            {rememberMe && <Feather name="check" size={12} color={colors.primaryForeground} />}
          </View>
          <Text style={[styles.rememberMeText, { color: colors.foreground }]}>تذكرني</Text>
        </Pressable>

        {error && (
          <View accessibilityLiveRegion="polite" style={[styles.errorContainer, { backgroundColor: colors.destructive + '1A' }]}>
            <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
          </View>
        )}

        <Pressable
          style={[
            styles.button,
            { backgroundColor: loginMutation.isPending ? colors.muted : colors.primary },
          ]}
          onPress={handleLogin}
          accessibilityRole="button"
          testID="login-submit"
          disabled={loginMutation.isPending}
        >
          {loginMutation.isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل الدخول</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    marginBottom: 40,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  title: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 28,
    textAlign: 'center',
    marginBottom: 4,
  },
  subtitle: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 16,
    textAlign: 'center',
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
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
    height: 52,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  errorContainer: {
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  errorText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
    textAlign: 'center',
  },
  eye: {
    position: 'absolute',
    left: 4,
    top: 4,
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rememberMeRow: {
    minHeight: 44,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    marginBottom: 16,
    gap: 8,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderWidth: 2,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rememberMeText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
  },
  button: {
    height: 52,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
  },
  buttonText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  },
});
