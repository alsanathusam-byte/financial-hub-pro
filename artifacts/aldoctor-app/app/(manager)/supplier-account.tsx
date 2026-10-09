import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Switch,
  Text,
  TextInput,
  View,
  StyleSheet,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetSupplierAccountQueryKey,
  getGetSupplierQueryKey,
  useGetSupplierAccount,
  useListProjects,
  useSaveSupplierAccount,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

export default function SupplierAccountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const supplierId = Number(id);
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const accountQuery = useGetSupplierAccount(supplierId);
  const { data: projects, isLoading: projectsLoading } = useListProjects();
  const saveAccount = useSaveSupplierAccount();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const account = accountQuery.data?.account ?? null;
  const activeProjects = useMemo(
    () => (projects ?? []).filter((project) => project.status === 'active'),
    [projects],
  );

  useEffect(() => {
    if (account) {
      setUsername(account.username);
      setProjectIds(account.projectIds);
      setActive(account.active);
    } else if (accountQuery.isSuccess) {
      setUsername('');
      setProjectIds([]);
      setActive(true);
    }
  }, [account, accountQuery.isSuccess]);

  const toggleProject = (projectId: number) => {
    setProjectIds((current) => current.includes(projectId)
      ? current.filter((id) => id !== projectId)
      : [...current, projectId]);
  };

  const handleSave = async () => {
    setError(null);
    if (!username.trim()) {
      setError('أدخل اسم المستخدم.');
      return;
    }
    if (!account && password.length < 6) {
      setError('كلمة المرور مطلوبة ويجب ألا تقل عن 6 خانات.');
      return;
    }
    try {
      await saveAccount.mutateAsync({
        id: supplierId,
        data: {
          username: username.trim(),
          projectIds,
          active,
          ...(password ? { password } : {}),
        },
      });
      setPassword('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetSupplierAccountQueryKey(supplierId) }),
        queryClient.invalidateQueries({ queryKey: getGetSupplierQueryKey(supplierId) }),
      ]);
      Alert.alert('تم الحفظ', 'تم تحديث حساب المورد ومشاريعه المسموح بها.');
      router.back();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ حساب المورد.');
    }
  };

  const loading = accountQuery.isLoading || projectsLoading;
  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.backButton}>
          <Feather name="arrow-right" size={22} color={colors.foreground} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.foreground }]}>حساب دخول المورد</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {account ? 'تعديل بيانات الدخول والمشاريع المتاحة' : 'إنشاء دخول مرتبط بسجل هذا المورد'}
          </Text>
        </View>
      </View>

      <KeyboardAwareScrollViewCompat contentContainerStyle={styles.content} bottomOffset={24}>
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Field label="اسم المستخدم" value={username} onChangeText={setUsername} colors={colors} autoCapitalize="none" />
          <Field
            label={account ? 'كلمة مرور جديدة (اختياري)' : 'كلمة المرور (6 خانات على الأقل)'}
            value={password}
            onChangeText={setPassword}
            colors={colors}
            secureTextEntry
            autoCapitalize="none"
          />
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>
            {account ? 'اترك كلمة المرور فارغة للاحتفاظ بالحالية.' : 'يستخدم المورد هذه البيانات في شاشة الدخول الحالية.'}
          </Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.sectionHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>المشاريع المسموح بها</Text>
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                تظهر للمورد المشاريع النشطة المحددة فقط.
              </Text>
            </View>
            <Feather name="briefcase" size={19} color={colors.primary} />
          </View>
          {activeProjects.length === 0 ? (
            <Text style={[styles.helper, { color: colors.mutedForeground }]}>لا توجد مشاريع نشطة لإسنادها.</Text>
          ) : activeProjects.map((project) => {
            const selected = projectIds.includes(project.id);
            return (
              <Pressable
                key={project.id}
                style={[styles.projectRow, { borderColor: colors.border }]}
                onPress={() => toggleProject(project.id)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
              >
                <Feather
                  name={selected ? 'check-square' : 'square'}
                  size={20}
                  color={selected ? colors.primary : colors.mutedForeground}
                />
                <Text style={[styles.projectName, { color: colors.foreground }]}>{project.name}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.card, styles.activeRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>حساب المورد مفعل</Text>
            <Text style={[styles.helper, { color: colors.mutedForeground }]}>
              إيقاف الحساب يمنع تسجيل الدخول دون حذف فواتيره السابقة.
            </Text>
          </View>
          <Switch value={active} onValueChange={setActive} trackColor={{ true: colors.primary }} />
        </View>

        {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
        <Pressable
          onPress={handleSave}
          disabled={saveAccount.isPending}
          style={[styles.saveButton, { backgroundColor: saveAccount.isPending ? colors.muted : colors.primary }]}
        >
          {saveAccount.isPending
            ? <ActivityIndicator color={colors.primaryForeground} />
            : <Text style={[styles.saveText, { color: colors.primaryForeground }]}>حفظ حساب المورد</Text>}
        </Pressable>
      </KeyboardAwareScrollViewCompat>
    </View>
  );
}

function Field({ label, value, onChangeText, colors, secureTextEntry, autoCapitalize }: any) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secureTextEntry}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        textAlign="right"
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderBottomWidth: 1 },
  backButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18, textAlign: 'right' },
  subtitle: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  content: { padding: 16, paddingBottom: 36, gap: 13 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14 },
  field: { marginBottom: 13 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right', marginBottom: 6 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 5 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 5 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  projectRow: { minHeight: 47, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 10 },
  projectName: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right' },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right' },
  saveButton: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
});
