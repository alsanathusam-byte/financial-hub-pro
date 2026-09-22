import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useListUsers } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';

export default function ManagerHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const {
    data: users,
    isLoading: isLoadingUsers,
    refetch: refetchUsers,
    isRefetching: isRefetchingUsers,
  } = useListUsers();

  const isRefreshing = isRefetchingUsers;
  const handleRefresh = () => { refetchUsers(); };

  if (isLoadingUsers) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const accountant = users?.find(u => u.role === 'accountant' && u.active);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />}
    >
      {/* ── زر المشاريع ── */}
      <View style={{ paddingHorizontal: 16, marginTop: 16, marginBottom: 12 }}>
        <Pressable
          style={({ pressed }) => [styles.bigBtn, { backgroundColor: colors.card, borderColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.push('/(manager)/projects')}
        >
          <View style={[styles.bigBtnIcon, { backgroundColor: colors.primary + '1A' }]}>
            <Feather name="folder" size={24} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigBtnTitle, { color: colors.foreground }]}>المشاريع</Text>
            <Text style={[styles.bigBtnSub, { color: colors.mutedForeground }]}>عرض المشاريع وإضافة مشروع جديد</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── زر الصنايعية ── */}
      <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
        <Pressable
          style={({ pressed }) => [styles.bigBtn, { backgroundColor: colors.card, borderColor: '#F59E0B', opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.push('/(manager)/craftsmen')}
        >
          <View style={[styles.bigBtnIcon, { backgroundColor: '#F59E0B1A' }]}>
            <Feather name="tool" size={24} color="#F59E0B" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigBtnTitle, { color: colors.foreground }]}>الصنايعية</Text>
            <Text style={[styles.bigBtnSub, { color: colors.mutedForeground }]}>مسؤول الطوبار • مسؤول الصب • الصنايعية الآخرين</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── زر الموظفين والرواتب ── */}
      <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
        <Pressable
          style={({ pressed }) => [styles.bigBtn, { backgroundColor: colors.card, borderColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.push('/(manager)/employees')}
        >
          <View style={[styles.bigBtnIcon, { backgroundColor: colors.primary + '1A' }]}>
            <Feather name="briefcase" size={24} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigBtnTitle, { color: colors.foreground }]}>الموظفون والرواتب</Text>
            <Text style={[styles.bigBtnSub, { color: colors.mutedForeground }]}>تعريف الموظفين • الرواتب الشهرية • مراجعة الدفعات</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── زر المحاسبة ── */}
      <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
        <Pressable
          style={({ pressed }) => [styles.bigBtn, { backgroundColor: colors.card, borderColor: '#0EA5A4', opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.push('/(warehouse)')}
        >
          <View style={[styles.bigBtnIcon, { backgroundColor: '#0EA5A41A' }]}>
            <Feather name="archive" size={24} color="#0EA5A4" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigBtnTitle, { color: colors.foreground }]}>المستودع</Text>
            <Text style={[styles.bigBtnSub, { color: colors.mutedForeground }]}>المدخلات • المخرجات • أرصدة المواد</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── زر المحاسبة ── */}
      {/* ── زر الموردين ── */}
      <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
        <Pressable
          style={({ pressed }) => [styles.bigBtn, { backgroundColor: colors.card, borderColor: '#8B5CF6', opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.push('/(manager)/suppliers')}
        >
          <View style={[styles.bigBtnIcon, { backgroundColor: '#8B5CF61A' }]}>
            <Feather name="truck" size={24} color="#8B5CF6" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigBtnTitle, { color: colors.foreground }]}>الموردون</Text>
            <Text style={[styles.bigBtnSub, { color: colors.mutedForeground }]}>الفواتير • الدفعات • الأرصدة</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── زر المحاسبة ── */}
      <View style={{ paddingHorizontal: 16, marginBottom: 20 }}>
        <Pressable
          style={({ pressed }) => [styles.bigBtn, { backgroundColor: colors.card, borderColor: '#10B981', opacity: pressed ? 0.85 : 1 }]}
          onPress={() => accountant
            ? router.push(`/(manager)/accountant-detail?userId=${accountant.id}&name=${encodeURIComponent(accountant.name)}`)
            : router.push('/(manager)/accounting')}
        >
          <View style={[styles.bigBtnIcon, { backgroundColor: '#10B9811A' }]}>
            <Feather name="dollar-sign" size={24} color="#10B981" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.bigBtnTitle, { color: colors.foreground }]}>المحاسبة</Text>
            <Text style={[styles.bigBtnSub, { color: colors.mutedForeground }]}>المقبوضات • المصاريف • الميزانيات</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── الوصول السريع ── */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الوصول السريع</Text>
        <View style={styles.grid}>
          <QuickAction icon="users"    label="المستخدمين"  onPress={() => router.push('/(manager)/users')}    colors={colors} />
          <QuickAction icon="activity" label="سجل الحركات" onPress={() => router.push('/(manager)/logs')}     colors={colors} />
          <QuickAction icon="settings" label="الإعدادات"   onPress={() => router.push('/(settings)')}         colors={colors} />
        </View>
      </View>
    </ScrollView>
  );
}

function QuickAction({ icon, label, onPress, colors }: any) {
  return (
    <Pressable
      style={({ pressed }) => [styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
      onPress={onPress}
    >
      <View style={[styles.actionIcon, { backgroundColor: colors.secondary }]}>
        <Feather name={icon} size={24} color={colors.primary} />
      </View>
      <Text style={[styles.actionLabel, { color: colors.foreground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center:   { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  section:  { paddingHorizontal: 16, marginBottom: 20, marginTop: 16 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },

  /* big nav buttons (صنايعية / محاسبة) */
  bigBtn:     { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 16, padding: 16 },
  bigBtnIcon: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  bigBtnTitle:{ fontFamily: 'Cairo_700Bold', fontSize: 16, marginBottom: 2 },
  bigBtnSub:  { fontFamily: 'Cairo_400Regular', fontSize: 12 },

  /* quick actions */
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  actionCard: { width: '47%', borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center' },
  actionIcon: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  actionLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'center' },
});
