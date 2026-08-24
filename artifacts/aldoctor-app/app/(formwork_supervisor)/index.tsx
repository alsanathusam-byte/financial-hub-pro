import React, { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput,
  ActivityIndicator, Alert,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useGetSupervisorReport,
  customFetch,
  createCost,
  getGetSupervisorReportQueryKey,
  useListProjects,
} from '@workspace/api-client-react';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { ProjectPickerDropdown } from '@/components/ProjectPickerDropdown';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

const formatJOD = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function FormworkHome() {
  const colors = useColors();
  const router  = useRouter();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const activeProjects = useMemo(
    () => (projects ?? []).filter(project => project.status === 'active'),
    [projects],
  );

  // Date-range filter for home summary
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo,   setFilterTo]   = useState('');
  const [showFilter, setShowFilter] = useState(false);
  const [quickExpenseDate, setQuickExpenseDate] = useState(todayDateOnly());
  const [quickExpenseProjectId, setQuickExpenseProjectId] = useState<number | null>(null);
  const [sharqawiAmount, setSharqawiAmount] = useState('');
  const [brickAmount, setBrickAmount] = useState('');
  const [savingQuickExpenses, setSavingQuickExpenses] = useState(false);

  const reportParams = useMemo(() => {
    const p: Record<string, string> = {};
    if (filterFrom) p.from = filterFrom;
    if (filterTo)   p.to   = filterTo;
    return Object.keys(p).length ? p : undefined;
  }, [filterFrom, filterTo]);

  const { data: report, isLoading } = useGetSupervisorReport(reportParams);

  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const [deletingDay, setDeletingDay]   = useState<string | null>(null);
  const isFiltered = !!(filterFrom || filterTo);

  const handleDeleteDay = (group: { date: string; entries: { id: number }[]; costs: { id: number }[] }) => {
    const label = format(new Date(group.date), 'EEEE dd MMM', { locale: ar });
    Alert.alert(
      'حذف اليومية كاملة',
      `هل تريد حذف جميع إدخالات يوم "${label}"؟\nلا يمكن التراجع عن هذا الإجراء.`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: async () => {
            setDeletingDay(group.date);
            try {
              await customFetch(`/api/formwork-entries/by-date/${group.date}`, { method: 'DELETE' });
              queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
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

  const saveFixedExpenses = async () => {
    const entries = [
      { amount: sharqawiAmount, description: 'أجور صب شرقاوي' },
      { amount: brickAmount, description: 'أجور بناء طوب' },
    ].filter(item => item.amount.trim() !== '');
    const projectId = quickExpenseProjectId;
    if (!projectId) {
      Alert.alert('المشروع مطلوب', 'اختر المشروع المرتبط بالمبلغ أولًا.');
      return;
    }
    if (!quickExpenseDate) {
      Alert.alert('التاريخ مطلوب', 'اختر تاريخ المصروف أولًا.');
      return;
    }
    if (!entries.length) {
      Alert.alert('المبلغ مطلوب', 'أدخل مبلغًا واحدًا على الأقل.');
      return;
    }
    if (entries.some(item => !Number.isFinite(Number(item.amount)) || Number(item.amount) <= 0)) {
      Alert.alert('مبلغ غير صالح', 'يجب أن يكون كل مبلغ رقمًا أكبر من صفر.');
      return;
    }
    setSavingQuickExpenses(true);
    try {
      await Promise.all(entries.map(item => createCost({
        projectId,
        date: quickExpenseDate,
        amount: Number(item.amount),
        description: item.description,
        category: 'wages',
      })));
      queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
      setSharqawiAmount('');
      setBrickAmount('');
      Alert.alert('تم الحفظ', `تم تسجيل ${entries.length === 2 ? 'البندين' : 'البند'} ضمن مصاريف المشرف.`);
    } catch (e: any) {
      Alert.alert('تعذر الحفظ', e?.message ?? 'فشل تسجيل المبلغ، حاول مجددًا.');
    } finally {
      setSavingQuickExpenses(false);
    }
  };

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
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <KeyboardAwareScrollViewCompat
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: 32 }}
      bottomOffset={24}
    >
      {/* ── Summary header ── */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        {/* Label row + filter toggle */}
        <View style={styles.headerTop}>
          <Text style={[styles.headerLabel, { color: colors.mutedForeground }]}>إجمالي المنجز</Text>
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

        <Text style={[styles.balance, { color: colors.primary }]}>{formatJOD(report?.totalWork ?? 0)}</Text>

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
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
            <Text style={[styles.statValue, { color: (report?.remaining ?? 0) > 0 ? colors.accent : colors.mutedForeground }]}>
              {formatJOD(report?.remaining ?? 0)}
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

      <View style={styles.section}>
        <View style={[styles.fixedWagesCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.fixedWagesHeader}>
            <View style={[styles.fixedWagesIcon, { backgroundColor: colors.accent + '18' }]}>
              <Feather name="dollar-sign" size={18} color={colors.accent} />
            </View>
            <View style={styles.fixedWagesTitleWrap}>
              <Text style={[styles.fixedWagesTitle, { color: colors.foreground }]}>أجور إضافية</Text>
              <Text style={[styles.fixedWagesSubtitle, { color: colors.mutedForeground }]}>سجّل كل بند كمصروف مشرف مستقل</Text>
            </View>
          </View>

          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>المشروع والتاريخ</Text>
          <View style={styles.fixedWagesSelectors}>
            <View style={styles.selectorHalf}>
              <ProjectPickerDropdown
                value={quickExpenseProjectId}
                onSelect={setQuickExpenseProjectId}
                projects={activeProjects}
                placeholder="اختر المشروع"
              />
            </View>
            <View style={styles.selectorHalf}>
              <DayPickerDropdown
                value={quickExpenseDate}
                onSelect={setQuickExpenseDate}
                daysBack={365}
                placeholder="اختر التاريخ"
              />
            </View>
          </View>

          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>المبالغ (د.أ)</Text>
          <View style={[styles.fixedWageRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <View style={[styles.fixedWageDot, { backgroundColor: colors.accent }]} />
            <Text style={[styles.fixedWageLabel, { color: colors.foreground }]}>أجور صب شرقاوي</Text>
            <TextInput
              testID="sharqawi-wages-amount"
              style={[styles.fixedWageInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.input }]}
              value={sharqawiAmount}
              onChangeText={setSharqawiAmount}
              placeholder="0.00"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="left"
            />
          </View>
          <View style={[styles.fixedWageRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <View style={[styles.fixedWageDot, { backgroundColor: colors.primary }]} />
            <Text style={[styles.fixedWageLabel, { color: colors.foreground }]}>أجور بناء طوب</Text>
            <TextInput
              testID="brick-building-wages-amount"
              style={[styles.fixedWageInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.input }]}
              value={brickAmount}
              onChangeText={setBrickAmount}
              placeholder="0.00"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="left"
            />
          </View>
          <Pressable
            testID="save-fixed-formwork-wages"
            style={({ pressed }) => [styles.saveFixedWagesButton, { backgroundColor: colors.primary, opacity: pressed || savingQuickExpenses ? 0.75 : 1 }]}
            onPress={saveFixedExpenses}
            disabled={savingQuickExpenses}
          >
            {savingQuickExpenses
              ? <ActivityIndicator color={colors.primaryForeground} />
              : <><Feather name="check" size={17} color={colors.primaryForeground} /><Text style={[styles.saveFixedWagesText, { color: colors.primaryForeground }]}>حفظ الأجور</Text></>}
          </Pressable>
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
                  {/* Delete entire day */}
                  <Pressable
                    style={[styles.deleteDayBtn, { backgroundColor: colors.destructive + '12' }]}
                    onPress={() => handleDeleteDay(group)}
                    disabled={deletingDay === group.date}
                  >
                    {deletingDay === group.date
                      ? <ActivityIndicator size={14} color={colors.destructive} />
                      : <Feather name="trash-2" size={16} color={colors.destructive} />
                    }
                  </Pressable>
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
    </KeyboardAwareScrollViewCompat>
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
  fixedWagesCard: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 20 },
  fixedWagesHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  fixedWagesIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  fixedWagesTitleWrap: { flex: 1 },
  fixedWagesTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  fixedWagesSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 2 },
  fieldLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 7, textAlign: 'left' },
  fixedWagesSelectors: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  selectorHalf: { flex: 1 },
  fixedWageRow: { minHeight: 54, borderWidth: 1, borderRadius: 10, padding: 8, paddingLeft: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  fixedWageDot: { width: 8, height: 8, borderRadius: 4 },
  fixedWageLabel: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  fixedWageInput: { width: 82, height: 38, borderWidth: 1, borderRadius: 7, paddingHorizontal: 8, fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  saveFixedWagesButton: { height: 46, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 4 },
  saveFixedWagesText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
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
