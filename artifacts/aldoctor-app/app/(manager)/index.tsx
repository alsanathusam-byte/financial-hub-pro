import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGetDashboard, useListProjects } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function ManagerHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data: dashboard, isLoading: isLoadingDashboard, refetch: refetchDashboard, isRefetching: isRefetchingDashboard } = useGetDashboard();
  const { data: projects, isLoading: isLoadingProjects, refetch: refetchProjects, isRefetching: isRefetchingProjects } = useListProjects();

  const isRefreshing = isRefetchingDashboard || isRefetchingProjects;

  const handleRefresh = () => {
    refetchDashboard();
    refetchProjects();
  };

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  if (isLoadingDashboard || isLoadingProjects) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView 
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      refreshControl={
        <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />
      }
    >
      <View style={styles.statsContainer}>
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.statIconContainer, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="briefcase" size={24} color={colors.primary} />
            </View>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{dashboard?.activeProjects || 0}</Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>مشاريع نشطة</Text>
          </View>
          
          <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.statIconContainer, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="trending-up" size={24} color={colors.accent} />
            </View>
            <Text style={[styles.statValue, { color: colors.foreground, fontSize: 18 }]} numberOfLines={1} adjustsFontSizeToFit>
              {formatJOD(dashboard?.totalCosts || 0)}
            </Text>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>إجمالي التكاليف</Text>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الوصول السريع</Text>
        <View style={styles.grid}>
          <QuickAction 
            icon="users" 
            label="المستخدمين" 
            onPress={() => router.push('/(manager)/users')} 
            colors={colors} 
          />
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
            icon="settings" 
            label="الإعدادات" 
            onPress={() => router.push('/(settings)')} 
            colors={colors} 
          />
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground, marginBottom: 0 }]}>المشاريع النشطة</Text>
          <Pressable onPress={() => router.push('/(manager)/projects')}>
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>عرض الكل</Text>
          </Pressable>
        </View>
        
        {projects?.filter(p => p.status === 'active').slice(0, 3).map((project) => (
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
        {(!projects || projects.filter(p => p.status === 'active').length === 0) && (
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
  statsContainer: {
    padding: 16,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 16,
  },
  statCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
  },
  statIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  statValue: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 24,
    marginBottom: 4,
  },
  statLabel: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
  },
  section: {
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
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
