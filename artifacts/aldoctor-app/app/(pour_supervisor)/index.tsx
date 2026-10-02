import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useGetSupervisorReport } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function PourHome() {
  const colors = useColors();
  const router = useRouter();

  const { data: report, isLoading, refetch, isRefetching } = useGetSupervisorReport();

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView 
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: 24 }}
      refreshControl={<React.Fragment><ActivityIndicator style={{display:'none'}}/></React.Fragment>}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>إجمالي المنجز</Text>
        <Text style={[styles.balance, { color: colors.primary }]}>
          {formatJOD(report?.totalWork || 0)}
        </Text>
        
        <View style={styles.statsRow}>
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
            <Text style={[styles.statValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid || 0)}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
            <Text style={[styles.statValue, { color: report && report.remaining > 0 ? colors.accent : colors.mutedForeground }]}>
              {formatJOD(report?.remaining || 0)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsContainer}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إجراءات سريعة</Text>
        <View style={styles.grid}>
          <Pressable 
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(pour_supervisor)/new')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="file-plus" size={24} color={colors.primary} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>يومية صب جديدة</Text>
          </Pressable>

          <Pressable 
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(pour_supervisor)/reports')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="bar-chart-2" size={24} color={colors.accent} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>التقارير</Text>
          </Pressable>
          <Pressable
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(pour_supervisor)/workers')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="users" size={24} color={colors.accent} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>إدارة العمال</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>آخر يوميات الصب</Text>
          <Pressable onPress={() => router.push('/(pour_supervisor)/reports')}>
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>عرض الكل</Text>
          </Pressable>
        </View>

        {(() => {
          // Group entries by date, show last 5 days
          const grouped = new Map<string, { total: number; workerCount: number; projects: Set<string> }>();
          for (const entry of report?.pourEntries ?? []) {
            const existing = grouped.get(entry.date);
            if (existing) {
              existing.total += entry.cost;
              existing.workerCount += entry.numWorkers;
              existing.projects.add(entry.projectName);
            } else {
              grouped.set(entry.date, { total: entry.cost, workerCount: entry.numWorkers, projects: new Set([entry.projectName]) });
            }
          }
          const days = Array.from(grouped.entries())
            .sort((a, b) => b[0].localeCompare(a[0]))
            .slice(0, 5);
          return days.map(([dateStr, info]) => (
            <Pressable
              key={dateStr}
              testID={`pour-day-${dateStr}`}
              accessibilityRole="button"
              accessibilityLabel={`عرض صبات يوم ${format(new Date(dateStr), 'dd MMM yyyy', { locale: ar })}`}
              style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => router.push({
                pathname: '/(pour_supervisor)/reports',
                params: { from: dateStr, to: dateStr, apply: '1' },
              })}
            >
              <View style={styles.listItemIcon}>
                <Feather name="calendar" size={20} color={colors.primary} />
              </View>
              <View style={styles.listItemContent}>
                <Text style={[styles.listItemTitle, { color: colors.foreground }]}>
                  {format(new Date(dateStr), 'dd MMM yyyy', { locale: ar })}
                </Text>
                <Text style={[styles.listItemSubtitle, { color: colors.mutedForeground }]}>
                  {info.workerCount} {info.workerCount === 1 ? 'عامل' : 'عمال'} • {Array.from(info.projects).join('، ')}
                </Text>
              </View>
              <Text style={[styles.listItemAmount, { color: colors.primary }]}>
                {formatJOD(info.total)}
              </Text>
              <Feather name="chevron-left" size={18} color={colors.mutedForeground} style={{ marginRight: 8 }} />
            </Pressable>
          ));
        })()}

        {(!report || report.pourEntries.length === 0) && (
          <View style={styles.emptyState}>
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد يوميات صب مسجلة</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 24, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  title: { fontFamily: 'Cairo_600SemiBold', fontSize: 16, marginBottom: 8 },
  balance: { fontFamily: 'Cairo_700Bold', fontSize: 36, marginBottom: 24 },
  statsRow: { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center' },
  statCol: { alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  divider: { width: 1, height: 40, backgroundColor: '#E2E8F0' },
  actionsContainer: { padding: 16 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 16 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  actionCard: { flexGrow: 1, flexBasis: '40%', borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center' },
  iconContainer: { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  actionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  section: { padding: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  listItem: { flexDirection: 'row', alignItems: 'center', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 8 },
  listItemIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  listItemContent: { flex: 1 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, marginBottom: 4, textAlign: 'left' },
  listItemSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  emptyState: { alignItems: 'center', padding: 32 }
});
