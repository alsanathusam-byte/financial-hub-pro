import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, ScrollView,
  ActivityIndicator, Alert,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { LoadingState, ErrorState } from '@/components/ScreenState';
import {
  useGetSupervisorReport,
  customFetch,
  getGetSupervisorReportQueryKey,
} from '@workspace/api-client-react';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

const formatJOD = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

export default function FormworkHome() {
  const colors = useColors();
  const router  = useRouter();
  const { openWorkPortal } = useLocalSearchParams<{ openWorkPortal?: string }>();
  const queryClient = useQueryClient();
  const [showWorkPortal, setShowWorkPortal] = useState(false);

  useEffect(() => {
    if (openWorkPortal === '1') setShowWorkPortal(true);
  }, [openWorkPortal]);

  // Date-range filter for home summary
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo,   setFilterTo]   = useState('');
  const [showFilter, setShowFilter] = useState(false);

  const reportParams = useMemo(() => ({
    from: filterFrom || undefined,
    to: filterTo || undefined,
    workType: showWorkPortal ? 'formwork' as const : 'all' as const,
  }), [filterFrom, filterTo, showWorkPortal]);

  const { data: report, isLoading, isError, error, refetch } = useGetSupervisorReport(reportParams);

  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const [deletingDay, setDeletingDay]   = useState<string | null>(null);
  const isFiltered = !!(filterFrom || filterTo);

  const handleDeleteDay = (group: { date: string; entries: { id: number }[]; costs: { id: number }[] }) => {
    const label = format(new Date(group.date), 'EEEE dd MMM', { locale: ar });
    Alert.alert(
      'حذف عمال اليومية',
      `سيتم حذف إدخالات العمال (${group.entries.length}) ليوم "${label}" فقط.\n\nالمصاريف المسجلة في هذا اليوم (${group.costs.length}) لن تُحذف وستبقى محفوظة، ويمكن حذف أي مصروف منها بشكل منفصل.\n\nلا يمكن التراجع عن حذف إدخالات العمال.`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف إدخالات العمال',
          style: 'destructive',
          onPress: async () => {
            setDeletingDay(group.date);
            try {
              await customFetch(`/api/formwork-entries/by-date/${group.date}`, { method: 'DELETE' });
              queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
              Alert.alert(
                'تم الحذف',
                group.costs.length > 0
                  ? 'تم حذف إدخالات العمال لهذا اليوم فقط. المصاريف بقيت محفوظة ويمكن حذفها بشكل منفصل.'
                  : 'تم حذف إدخالات العمال لهذا اليوم.',
              );
            } catch (e: any) {
              Alert.alert('خطأ', e?.message ?? 'فشل حذف اليومية، حاول مجدداً');
            } finally {
              setDeletingDay(null);
            }
          },
        },
      ],
    );
  };

  const toggleDay = (date: string) =>
    setExpandedDays(prev => {
      const next = new Set(prev);
      next.has(date) ? next.delete(date) : next.add(date);
      return next;
    });

  // Group last 30 distinct days by date, newest first
  const dayGroups = useMemo(() => {
    const fwMap  = new Map<string, NonNullable<typeof report>['formworkEntries']>();
    const costMap = new Map<string, NonNullable<typeof report>['costs']>();

    for (const e of report?.formworkEntries ?? []) {
      const arr = fwMap.get(e.date) ?? [];
      arr.push(e);
      fwMap.set(e.date, arr);
    }
    for (const c of report?.costs ?? []) {
      const arr = costMap.get(c.date) ?? [];
      arr.push(c);
      costMap.set(c.date, arr);
    }

    // Union of all dates
    const allDates = new Set([...fwMap.keys(), ...costMap.keys()]);

    const sorted = Array.from(allDates).sort((a, b) => b.localeCompare(a));
    // Limit to 30 days only when no date filter is active
    const dates = isFiltered ? sorted : sorted.slice(0, 30);
    return dates.map(date => {
        const entries = (fwMap.get(date) ?? []).sort((a, b) =>
          a.craftsmanName.localeCompare(b.craftsmanName, 'ar')
        );
        const costs   = costMap.get(date) ?? [];
        const workersTotal = entries.reduce((s, e) => s + e.days * e.dailyWage + e.extraAmount, 0);
        const costsTotal   = costs.reduce((s, c) => s + c.amount, 0);
        return {
          date,
          entries,
          costs,
          total: workersTotal + costsTotal,
          projects: [...new Set(entries.map(e => e.projectName))],
        };
      });
  }, [report?.formworkEntries, report?.costs]);

  if (isLoading) {
    return <LoadingState />;
  }

  if (isError && !report) {
    return <ErrorState error={error} onRetry={() => { void refetch(); }} />;
  }

  if (!showWorkPortal) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', padding: 20 }]}>
        <Text style={{ color: colors.foreground, fontFamily: 'Cairo_700Bold', fontSize: 24, textAlign: 'center', marginBottom: 22 }}>
          اختر نوع الأعمال
        </Text>
        <View
          testID="combined-supervisor-total"
          style={{ padding: 18, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center', marginBottom: 20 }}
        >
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>
            المجموع الكلي لأعمال مسؤول الطوبار
          </Text>
          <Text style={{ color: colors.primary, fontFamily: 'Cairo_700Bold', fontSize: 26, marginTop: 4 }}>
            {formatJOD(report?.totalWork ?? 0)}
          </Text>
        </View>
        <View style={{ gap: 14 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowWorkPortal(true)}
            style={{ minHeight: 92, padding: 18, borderRadius: 16, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card, justifyContent: 'center' }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_700Bold', fontSize: 19, textAlign: 'center' }}>أعمال طوبار</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/(pour_supervisor)')}
            style={{ minHeight: 92, padding: 18, borderRadius: 16, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.card, justifyContent: 'center' }}
          >
            <Text style={{ color: colors.accent, fontFamily: 'Cairo_700Bold', fontSize: 19, textAlign: 'center' }}>أعمال صب</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: 32 }}
    >
      <Pressable onPress={() => setShowWorkPortal(false)} style={{ padding: 14 }}>
        <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', textAlign: 'center' }}>العودة لاختيار الأعمال</Text>
      </Pressable>
      {/* ── Summary header ── */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        {/* Label row + filter toggle */}
        <View style={styles.headerTop}>
          <Text style={[styles.headerLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
          <Pressable
            style={[styles.filterToggleBtn, {
              backgroundColor: isFiltered ? colors.primary + '18' : colors.secondary,
              borderColor: isFiltered ? colors.primary : colors.border,
            }]}
            onPress={() => setShowFilter(v => !v)}
          >
            <Feather name="calendar" size={13} color={isFiltered ? colors.primary : colors.mutedForeground} />
            <Text style={[styles.filterToggleText, { color: isFiltered ? colors.primary : colors.mutedForeground }]}>
              {isFiltered ? 'فلتر مفعّل' : 'فلتر التاريخ'}
            </Text>
            {isFiltered && (
              <Pressable onPress={() => { setFilterFrom(''); setFilterTo(''); }}>
                <Feather name="x" size={12} color={colors.destructive} />
              </Pressable>
            )}
          </Pressable>
        </View>

        {/* Date filter panel */}
        {showFilter && (
          <View style={[styles.filterPanel, { borderColor: colors.border }]}>
            <View style={styles.filterRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>من تاريخ</Text>
                <DayPickerDropdown value={filterFrom} onSelect={setFilterFrom} placeholder="البداية" onClear={() => setFilterFrom('')} daysBack={365} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
                <DayPickerDropdown value={filterTo} onSelect={setFilterTo} placeholder="النهاية" onClear={() => setFilterTo('')} daysBack={365} />
              </View>
            </View>
          </View>
        )}

        <Text style={[styles.balance, { color: (report?.remaining ?? 0) > 0 ? colors.accent : colors.mutedForeground }]}>
          {formatJOD(report?.remaining ?? 0)}
        </Text>

        {/* Breakdown: entries vs costs */}
        {(report?.totalEntries != null || report?.totalCosts != null) && (
          <View style={styles.breakdownRow}>
            <View style={styles.breakdownItem}>
              <Feather name="users" size={12} color={colors.mutedForeground} />
              <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>يوميات الصنايعية</Text>
              <Text style={[styles.breakdownValue, { color: colors.foreground }]}>{formatJOD((report?.totalEntries as number) ?? 0)}</Text>
            </View>
            <View style={[styles.vDivider, { backgroundColor: colors.border }]} />
            <View style={styles.breakdownItem}>
              <Feather name="dollar-sign" size={12} color={colors.accent} />
              <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>مصاريف المشرف</Text>
              <Text style={[styles.breakdownValue, { color: colors.accent }]}>{formatJOD((report?.totalCosts as number) ?? 0)}</Text>
            </View>
          </View>
        )}

        <View style={styles.statsRow}>
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
            <Text style={[styles.statValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid ?? 0)}</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المجموع الكلي</Text>
            <Text style={[styles.statValue, { color: colors.primary }]}>
              {formatJOD(report?.totalWork ?? 0)}
            </Text>
          </View>
        </View>
      </View>

      {/* ── Quick actions ── */}
      <View style={styles.actionsSection}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إجراءات سريعة</Text>
        <View style={styles.grid}>
          {([
            { label: 'يومية جديدة', icon: 'file-plus',  color: colors.primary, bg: colors.primary + '1A', route: '/(formwork_supervisor)/new' },
            { label: 'العمال',       icon: 'users',       color: '#10B981',       bg: '#10B9811A',            route: '/(formwork_supervisor)/workers' },
            { label: 'التقارير',     icon: 'bar-chart-2', color: colors.accent,   bg: colors.accent + '1A',  route: '/(formwork_supervisor)/reports' },
          ] as const).map(a => (
            <Pressable key={a.label}
              style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => router.push(a.route as any)}>
              <View style={[styles.iconBox, { backgroundColor: a.bg }]}>
                <Feather name={a.icon as any} size={24} color={a.color} />
              </View>
              <Text style={[styles.actionLabel, { color: colors.foreground }]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* ── Recent entries grouped by day ── */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>آخر اليوميات</Text>
          <Pressable onPress={() => router.push('/(formwork_supervisor)/reports')}>
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>عرض الكل</Text>
          </Pressable>
        </View>

        {dayGroups.length === 0 ? (
          <View style={styles.emptyState}>
            <Feather name="inbox" size={36} color={colors.mutedForeground} style={{ marginBottom: 10 }} />
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد يوميات مسجلة</Text>
          </View>
        ) : (
          dayGroups.map(group => {
            const isExpanded = expandedDays.has(group.date);
            return (
              <View key={group.date} style={[styles.dayCard, { backgroundColor: colors.card, borderColor: colors.border }]}>

                {/* ── Day header ── */}
                <View style={[styles.dayHeader, isExpanded && { borderBottomWidth: 1, borderBottomColor: colors.border }]}>
                  <Pressable style={styles.dayHeaderMain} onPress={() => toggleDay(group.date)}>
                    <View style={[styles.dayIconBox, { backgroundColor: colors.primary + '18' }]}>
                      <Feather name="calendar" size={18} color={colors.primary} />
                    </View>
                    <View style={styles.dayHeaderInfo}>
                      <Text style={[styles.dayTitle, { color: colors.foreground }]}>
                        {format(new Date(group.date), 'EEEE  dd MMM yyyy', { locale: ar })}
                      </Text>
                      <Text style={[styles.daySubtitle, { color: colors.mutedForeground }]}>
                        {group.entries.length > 0
                          ? `${group.entries.length} ${group.entries.length === 1 ? 'عامل' : 'عمال'}  •  ${group.projects.join('، ')}`
                          : 'مبالغ مشرف فقط'
                        }
                      </Text>
                    </View>
                    <View style={styles.dayHeaderRight}>
                      <Text style={[styles.dayTotal, { color: colors.primary }]}>{formatJOD(group.total)}</Text>
                      <Feather
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={colors.mutedForeground}
                        style={{ marginTop: 4 }}
                      />
                    </View>
                  </Pressable>
                  {/* Delete day work entries only (expenses preserved) */}
                  {group.entries.length > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="حذف إدخالات العمال لهذا اليوم فقط، المصاريف تبقى محفوظة"
                    hitSlop={8}
                    style={[styles.deleteDayBtn, { backgroundColor: colors.destructive + '12' }]}
                    onPress={() => handleDeleteDay(group)}
                    disabled={deletingDay === group.date}
                  >
                    {deletingDay === group.date
                      ? <ActivityIndicator size={14} color={colors.destructive} />
                      : <Feather name="trash-2" size={16} color={colors.destructive} />
                    }
                  </Pressable>
                  )}
                </View>

                {/* ── Expanded content ── */}
                {isExpanded && (
                  <>
                    {/* Workers */}
                    {group.entries.map((entry, i) => {
                      const entryTotal = entry.days * entry.dailyWage + entry.extraAmount;
                      const isLast = i === group.entries.length - 1 && group.costs.length === 0;
                      return (
                        <View key={entry.id} style={[
                          styles.workerRow,
                          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                        ]}>
                          <View style={[styles.workerAvatar, { backgroundColor: colors.secondary }]}>
                            <Feather name="user" size={14} color={colors.mutedForeground} />
                          </View>
                          <View style={styles.workerInfo}>
                            <Text style={[styles.workerName, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
                            <Text style={[styles.workerMeta, { color: colors.mutedForeground }]}>
                              {formatJOD(entry.dailyWage)}
                              {entry.notes ? `  •  ${entry.notes}` : ''}
                            </Text>
                          </View>
                          <Text style={[styles.workerTotal, { color: colors.foreground }]}>
                            {formatJOD(entryTotal)}
                          </Text>
                        </View>
                      );
                    })}

                    {/* Supervisor expenses */}
                    {group.costs.map((cost, i) => {
                      const isLast = i === group.costs.length - 1;
                      return (
                        <View key={cost.id} style={[
                          styles.workerRow,
                          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                        ]}>
                          <View style={[styles.workerAvatar, { backgroundColor: colors.accent + '20' }]}>
                            <Feather name="dollar-sign" size={14} color={colors.accent} />
                          </View>
                          <View style={styles.workerInfo}>
                            <Text style={[styles.workerName, { color: colors.foreground }]}>{cost.description}</Text>
                            <Text style={[styles.workerMeta, { color: colors.mutedForeground }]}>مبلغ مشرف</Text>
                          </View>
                          <Text style={[styles.workerTotal, { color: colors.accent }]}>
                            {formatJOD(cost.amount)}
                          </Text>
                        </View>
                      );
                    })}

                    {/* Edit day button */}
                    <View style={[styles.editBtnRow, { borderTopColor: colors.border }]}>
                      <Pressable
                        style={[styles.editDayBtn, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}
                        onPress={() => router.push({
                          pathname: '/(formwork_supervisor)/edit-day',
                          params: { date: group.date },
                        })}
                      >
                        <Feather name="edit-2" size={14} color={colors.primary} />
                        <Text style={[styles.editDayBtnText, { color: colors.primary }]}>تعديل هذا اليوم</Text>
                      </Pressable>
                    </View>
                  </>
                )}
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center:    { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },

  header:      { padding: 20, alignItems: 'center', borderBottomWidth: 1 },
  headerTop:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginBottom: 6 },
  headerLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 15 },
  filterToggleBtn:  { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1 },
  filterToggleText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  filterPanel: { width: '100%', borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 12 },
  filterRow:   { flexDirection: 'row', gap: 8 },
  filterLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 4, color: '#888' },
  balance:     { fontFamily: 'Cairo_700Bold', fontSize: 36, marginTop: 4, marginBottom: 8 },
  breakdownRow: { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center', marginBottom: 16, paddingVertical: 8 },
  breakdownItem: { alignItems: 'center', gap: 3 },
  breakdownLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  breakdownValue: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  vDivider:    { width: 1, height: 36 },
  statsRow:    { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center' },
  statCol:     { alignItems: 'center' },
  statLabel:   { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  statValue:   { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  divider:     { width: 1, height: 40 },

  actionsSection: { padding: 16 },
  sectionTitle:   { fontFamily: 'Cairo_700Bold', fontSize: 17, marginBottom: 14 },
  grid:           { flexDirection: 'row', gap: 12 },
  actionCard:     { flex: 1, borderWidth: 1, borderRadius: 14, padding: 14, alignItems: 'center' },
  iconBox:        { width: 46, height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  actionLabel:    { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'center' },

  section:       { paddingHorizontal: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  emptyState:    { alignItems: 'center', paddingVertical: 40 },

  dayCard:        { borderWidth: 1, borderRadius: 14, marginBottom: 12, overflow: 'hidden' },
  dayHeader:      { flexDirection: 'row', alignItems: 'center', paddingRight: 10 },
  dayHeaderMain:  { flex: 1, flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  dayIconBox:     { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  dayHeaderInfo:  { flex: 1 },
  dayHeaderRight: { alignItems: 'flex-end', gap: 2 },
  deleteDayBtn:   { width: 34, height: 34, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  dayTitle:       { fontFamily: 'Cairo_700Bold', fontSize: 14, marginBottom: 2 },
  daySubtitle:    { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  dayTotal:       { fontFamily: 'Cairo_700Bold', fontSize: 16 },

  workerRow:    { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, gap: 10 },
  workerAvatar: { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  workerInfo:   { flex: 1 },
  workerName:   { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 1 },
  workerMeta:   { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  workerTotal:  { fontFamily: 'Cairo_700Bold', fontSize: 13 },

  editBtnRow:     { borderTopWidth: 1, padding: 12 },
  editDayBtn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 10, paddingVertical: 10 },
  editDayBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
});
