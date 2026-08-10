import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useListProjects, useListUsers, User } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function ManagerHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data: projects, isLoading: isLoadingProjects, refetch: refetchProjects, isRefetching: isRefetchingProjects } = useListProjects();
  const { data: users, isLoading: isLoadingUsers, refetch: refetchUsers, isRefetching: isRefetchingUsers } = useListUsers();

  const isRefreshing = isRefetchingProjects || isRefetchingUsers;

  const handleRefresh = () => {
    refetchProjects();
    refetchUsers();
  };

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const getRoleName = (role: string) => {
    switch (role) {
      case 'manager': return 'مدير';
      case 'formwork_supervisor': return 'مسؤول طوبار';
      case 'pour_supervisor': return 'مسؤول صب';
      case 'accountant': return 'محاسب';
      case 'owner': return 'مالك';
      default: return role;
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'formwork_supervisor': return 'layers';
      case 'pour_supervisor': return 'droplet';
      case 'accountant': return 'dollar-sign';
      default: return 'user';
    }
  };

  const navigateToUserReport = (user: User) => {
    switch (user.role) {
      case 'formwork_supervisor':
        router.push(`/(manager)/users?userId=${user.id}&role=formwork_supervisor`);
        break;
      case 'pour_supervisor':
        router.push(`/(manager)/users?userId=${user.id}&role=pour_supervisor`);
        break;
      case 'accountant':
        router.push(`/(manager)/users?userId=${user.id}&role=accountant`);
        break;
      default:
        router.push('/(manager)/users');
    }
  };

  if (isLoadingProjects || isLoadingUsers) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const activeProjects = projects?.filter(p => p.status === 'active') || [];
  const reportableUsers = users?.filter(u => ['formwork_supervisor', 'pour_supervisor', 'accountant'].includes(u.role) && u.active) || [];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      refreshControl={
        <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />
      }
    >
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الوصول السريع</Text>
        <View style={styles.grid}>
          <QuickAction
            icon="tool"
            label="الصنايعية"
            onPress={() => router.push('/(manager)/craftsmen')}
            colors={colors}
          />
          <QuickAction
            icon="briefcase"
            label="المشاريع"
            onPress={() => router.push('/(manager)/projects')}
            colors={colors}
          />
          <QuickAction
            icon="dollar-sign"
            label="الميزانيات"
            onPress={() => router.push('/(manager)/budgets')}
            colors={colors}
          />
          <QuickAction
            icon="activity"
            label="سجل الحركات"
            onPress={() => router.push('/(manager)/logs')}
            colors={colors}
          />
          <QuickAction
            icon="users"
            label="المستخدمين"
            onPress={() => router.push('/(manager)/users')}
            colors={colors}
          />
          <QuickAction
            icon="settings"
            label="الإعدادات"
            onPress={() => router.push('/(settings)')}
            colors={colors}
          />
        </View>
      </View>

      {reportableUsers.length > 0 && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>المستخدمون</Text>
          {reportableUsers.map((user) => (
            <Pressable
              key={user.id}
              style={({ pressed }) => [
                styles.userCard,
                { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }
              ]}
              onPress={() => navigateToUserReport(user)}
            >
              <View style={[styles.userAvatarContainer, { backgroundColor: colors.primary + '1A' }]}>
                <Feather name={getRoleIcon(user.role) as any} size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.userName, { color: colors.foreground }]}>{user.name}</Text>
                <Text style={[styles.userRole, { color: colors.mutedForeground }]}>{getRoleName(user.role)}</Text>
              </View>
              <Feather name="chevron-left" size={18} color={colors.mutedForeground} />
            </Pressable>
          ))}
        </View>
      )}

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>المشاريع النشطة</Text>

        {activeProjects.map((project) => (
          <Pressable
            key={project.id}
            style={({ pressed }) => [
              styles.projectCard,
              { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }
            ]}
            onPress={() => router.push(`/(manager)/projects/${project.id}`)}
          >
            <View style={styles.projectHeader}>
              <Text style={[styles.projectName, { color: colors.foreground }]}>{project.name}</Text>
              <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
            </View>
            {project.location && (
              <View style={styles.projectLocationRow}>
                <Feather name="map-pin" size={14} color={colors.mutedForeground} />
                <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{project.location}</Text>
              </View>
            )}
            <View style={styles.projectFooter}>
              <Text style={[styles.projectDate, { color: colors.mutedForeground }]}>
                {format(new Date(project.createdAt), 'dd MMMM yyyy', { locale: ar })}
              </Text>
              <Text style={[styles.projectCost, { color: colors.foreground }]}>
                {formatJOD(project.totalCosts)}
              </Text>
            </View>
          </Pressable>
        ))}
        {activeProjects.length === 0 && (
          <View style={[styles.emptyState, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="inbox" size={32} color={colors.mutedForeground} style={{ marginBottom: 12 }} />
            <Text style={{ fontFamily: 'Cairo_600SemiBold', color: colors.foreground, fontSize: 16 }}>لا يوجد مشاريع نشطة</Text>
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, fontSize: 14, marginTop: 4 }}>قم بإضافة مشروع جديد للبدء</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

function QuickAction({ icon, label, onPress, colors }: any) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.actionCard,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }
      ]}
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
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    flex: 1,
  },
  section: {
    paddingHorizontal: 16,
    marginBottom: 24,
    marginTop: 16,
  },
  sectionTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 18,
    marginBottom: 16,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  actionCard: {
    width: '47%',
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
  },
  actionIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  actionLabel: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
    textAlign: 'center',
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },
  userAvatarContainer: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userName: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 15,
  },
  userRole: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 13,
  },
  projectCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
  },
  projectHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  projectName: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  },
  projectLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  projectLocation: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 13,
  },
  projectFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  projectDate: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
  },
  projectCost: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 14,
  },
  emptyState: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderStyle: 'dashed',
  }
});
