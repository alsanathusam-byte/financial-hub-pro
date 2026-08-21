import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useListProjects, useListUsers } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function ManagerHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data: projects, isLoading: isLoadingProjects, refetch: refetchProjects, isRefetching: isRefetchingProjects } = useListProjects();
  const {
    data: users,
    isLoading: isLoadingUsers,
    refetch: refetchUsers,
    isRefetching: isRefetchingUsers,
  } = useListUsers();

  const isRefreshing = isRefetchingProjects || isRefetchingUsers;
  const handleRefresh = () => { refetchProjects(); refetchUsers(); };

  const formatJOD = (amount: number) =>
    `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  if (isLoadingProjects || isLoadingUsers) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const activeProjects = projects?.filter(p => p.status === 'active') || [];
  const accountant = users?.find(u => u.role === 'accountant' && u.active);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />}
    >
      {/* ── المشاريع النشطة ── */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>المشاريع النشطة</Text>
          <Pressable onPress={() => router.push('/(manager)/projects')}>
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>عرض كل المشاريع</Text>
          </Pressable>
        </View>

        {activeProjects.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="inbox" size={32} color={colors.mutedForeground} style={{ marginBottom: 12 }} />
            <Text style={{ fontFamily: 'Cairo_600SemiBold', color: colors.foreground, fontSize: 16 }}>لا يوجد مشاريع نشطة</Text>
          </View>
        ) : (
          activeProjects.map(project => (
            <Pressable
              key={project.id}
              style={({ pressed }) => [styles.projectCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
              onPress={() => router.push(`/(manager)/projects/${project.id}`)}
            >
              <View style={styles.projectHeader}>
                <Text style={[styles.projectName, { color: colors.foreground }]}>{project.name}</Text>
                <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
              </View>
              {project.location && (
                <View style={styles.projectLocationRow}>
                  <Feather name="map-pin" size={13} color={colors.mutedForeground} />
                  <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{project.location}</Text>
                </View>
              )}
              <View style={styles.projectFooter}>
                <Text style={[styles.projectDate, { color: colors.mutedForeground }]}>
                  {format(new Date(project.createdAt), 'dd MMMM yyyy', { locale: ar })}
                </Text>
                <Text style={[styles.projectCost, { color: colors.primary }]}>
                  {formatJOD(project.totalCosts)}
                </Text>
              </View>
            </Pressable>
          ))
        )}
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
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },

  /* project card */
  projectCard: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  projectHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  projectName: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  projectLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  projectFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  projectDate:  { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  projectCost:  { fontFamily: 'Cairo_700Bold', fontSize: 14 },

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

  emptyState: { borderWidth: 1, borderRadius: 16, padding: 32, alignItems: 'center', borderStyle: 'dashed' },
});
