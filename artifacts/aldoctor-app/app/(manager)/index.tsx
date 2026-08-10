import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useListProjects, useListUsers, User } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

const ROLE_ORDER = ['formwork_supervisor', 'pour_supervisor', 'accountant'] as const;

const ROLE_META: Record<string, { label: string; icon: string; color: string }> = {
  formwork_supervisor: { label: 'مسؤول طوبار', icon: 'layers', color: '#3B82F6' },
  pour_supervisor:    { label: 'مسؤول صب',    icon: 'droplet', color: '#8B5CF6' },
  accountant:         { label: 'محاسب',        icon: 'dollar-sign', color: '#10B981' },
};

export default function ManagerHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data: projects, isLoading: isLoadingProjects, refetch: refetchProjects, isRefetching: isRefetchingProjects } = useListProjects();
  const { data: users,    isLoading: isLoadingUsers,    refetch: refetchUsers,    isRefetching: isRefetchingUsers }    = useListUsers();

  const isRefreshing = isRefetchingProjects || isRefetchingUsers;
  const handleRefresh = () => { refetchProjects(); refetchUsers(); };

  const formatJOD = (amount: number) =>
    `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const navigateToUser = (user: User) => {
    router.push(`/(manager)/users?userId=${user.id}&role=${user.role}`);
  };

  if (isLoadingProjects || isLoadingUsers) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const activeProjects = projects?.filter(p => p.status === 'active') || [];
  const activeUsers    = users?.filter(u => u.active) || [];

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
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>+ إضافة</Text>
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

      {/* ── المستخدمون حسب الدور ── */}
      {ROLE_ORDER.map(role => {
        const meta  = ROLE_META[role];
        const group = activeUsers.filter(u => u.role === role);
        if (group.length === 0) return null;
        return (
          <View key={role} style={styles.section}>
            <View style={[styles.roleHeader, { borderColor: meta.color + '40', backgroundColor: meta.color + '0D' }]}>
              <Feather name={meta.icon as any} size={18} color={meta.color} />
              <Text style={[styles.roleTitle, { color: meta.color }]}>{meta.label}</Text>
            </View>
            {group.map(user => (
              <Pressable
                key={user.id}
                style={({ pressed }) => [styles.userCard, { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }]}
                onPress={() => navigateToUser(user)}
              >
                <View style={[styles.userAvatar, { backgroundColor: meta.color + '1A' }]}>
                  <Text style={[styles.avatarLetter, { color: meta.color }]}>
                    {user.name.charAt(0)}
                  </Text>
                </View>
                <Text style={[styles.userName, { color: colors.foreground }]}>{user.name}</Text>
                <Feather name="chevron-left" size={18} color={colors.mutedForeground} />
              </Pressable>
            ))}
          </View>
        );
      })}

      {/* ── زر الصنايعية (بارز بعد المشاريع) ── */}
      <View style={{ paddingHorizontal: 16, marginBottom: 20 }}>
        <Pressable
          style={({ pressed }) => [styles.craftsmenBtn, { backgroundColor: colors.card, borderColor: '#F59E0B', opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.push('/(manager)/craftsmen')}
        >
          <View style={[styles.craftsmenIcon, { backgroundColor: '#F59E0B1A' }]}>
            <Feather name="tool" size={24} color="#F59E0B" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.craftsmenTitle, { color: colors.foreground }]}>الصنايعية</Text>
            <Text style={[styles.craftsmenSub, { color: colors.mutedForeground }]}>مسؤول الطوبار • مسؤول الصب • الصنايعية الآخرين</Text>
          </View>
          <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {/* ── الوصول السريع ── */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الوصول السريع</Text>
        <View style={styles.grid}>
          <QuickAction icon="users"         label="المستخدمين"  onPress={() => router.push('/(manager)/users')}     colors={colors} />
          <QuickAction icon="dollar-sign"   label="الميزانيات"  onPress={() => router.push('/(manager)/budgets')}   colors={colors} />
          <QuickAction icon="activity"      label="سجل الحركات" onPress={() => router.push('/(manager)/logs')}      colors={colors} />
          <QuickAction icon="settings"      label="الإعدادات"   onPress={() => router.push('/(settings)')}          colors={colors} />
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

  /* role header */
  roleHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, marginBottom: 10 },
  roleTitle:  { fontFamily: 'Cairo_700Bold', fontSize: 15 },

  /* user card */
  userCard:  { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 8 },
  userAvatar: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  avatarLetter: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  userName:  { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1 },

  /* project card */
  projectCard: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  projectHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  projectName: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  projectLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  projectFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  projectDate:  { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  projectCost:  { fontFamily: 'Cairo_700Bold', fontSize: 14 },

  /* craftsmen button */
  craftsmenBtn:   { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 2, borderRadius: 16, padding: 16 },
  craftsmenIcon:  { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center' },
  craftsmenTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, marginBottom: 2 },
  craftsmenSub:   { fontFamily: 'Cairo_400Regular', fontSize: 12 },

  /* quick actions */
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  actionCard: { width: '47%', borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center' },
  actionIcon: { width: 52, height: 52, borderRadius: 26, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  actionLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'center' },

  emptyState: { borderWidth: 1, borderRadius: 16, padding: 32, alignItems: 'center', borderStyle: 'dashed' },
});
