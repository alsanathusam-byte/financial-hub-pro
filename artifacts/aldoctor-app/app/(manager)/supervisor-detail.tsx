/**
 * شاشة تفاصيل المشرف — يفتحها المدير لأي مسؤول طوبار أو صب
 * يستقبل: userId + type (formwork | pour)
 */
import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ScrollView, Pressable, ActivityIndicator, Linking, Alert, Modal, TextInput } from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useGetSupervisorReport,
  useExportReport,
  useUpdateFormworkEntry, useDeleteFormworkEntry,
  useUpdatePourEntry, useDeletePourEntry,
  useListProjects,
  useCreatePayment,
  useUpdatePayment,
  useDeletePayment,
  ExportRequestReportType, ExportRequestFormat,
  getGetSupervisorReportQueryKey,
} from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format, format as formatDate } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';

type TabId = 'recent' | 'workers' | 'entries' | 'pourEntries' | 'payments';

export default function SupervisorDetailScreen() {
  const { userId, type, name } = useLocalSearchParams<{ userId: string; type: string; name: string }>();
  const colors = useColors();
  const queryClient = useQueryClient();

  const [filterProjectId, setFilterProjectId] = useState<number | undefined>(undefined);
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>(type === 'formwork' ? 'recent' : 'entries');
  const [expandedRecentDays, setExpandedRecentDays] = useState<Set<string>>(new Set());

  const params: Record<string, any> = { userId: Number(userId) };
  if (filterProjectId) params.projectId = filterProjectId;
  if (filterFrom) params.from = filterFrom;
  if (filterTo) params.to = filterTo;

  const { data: report, isLoading, refetch, isRefetching } = useGetSupervisorReport(params);
  const { data: projects } = useListProjects();

  const exportMutation         = useExportReport();
  const updateFormworkMutation = useUpdateFormworkEntry();
  const deleteFormworkMutation = useDeleteFormworkEntry();
  const updatePourMutation     = useUpdatePourEntry();
  const deletePourMutation     = useDeletePourEntry();
  const createPaymentMutation  = useCreatePayment();
  const updatePaymentMutation  = useUpdatePayment();
  const deletePaymentMutation  = useDeletePayment();

  const isFormwork = type === 'formwork';

  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey(params) });

  // ── New payment ────────────────────────────────────────────
  const [payModalVisible, setPayModalVisible] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payNotes,  setPayNotes]  = useState('');
  const [payError,  setPayError]  = useState<string | null>(null);

  const handlePay = () => {
    setPayError(null);
    const amt = parseFloat(payAmount);
    if (!payAmount || isNaN(amt) || amt <= 0) { setPayError('الرجاء إدخال مبلغ صحيح'); return; }
    createPaymentMutation.mutate(
      { data: { amount: amt, date: formatDate(new Date(), 'yyyy-MM-dd'), payeeUserId: Number(userId), notes: payNotes.trim() || undefined } },
      {
        onSuccess: () => { setPayModalVisible(false); setPayAmount(''); setPayNotes(''); invalidate(); },
        onError: (e: any) => setPayError(e?.message || 'فشل تسجيل الدفعة'),
      }
    );
  };

  // ── Edit entry (formwork / pour) ───────────────────────────
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editWage,  setEditWage]  = useState('');
  const [editExtra, setEditExtra] = useState('');
  const [editCost,  setEditCost]  = useState('');
  const [editDesc,  setEditDesc]  = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editingEntryType, setEditingEntryType] = useState<'formwork' | 'pour'>('formwork');

  const openEdit = (item: any, entryType: 'formwork' | 'pour' = isFormwork ? 'formwork' : 'pour') => {
    setEditingId(item.id);
    setEditingEntryType(entryType);
    if (entryType === 'formwork') { setEditWage(String(item.dailyWage)); setEditExtra(String(item.extraAmount ?? 0)); }
    else            { setEditCost(String(item.cost)); setEditDesc(item.description ?? ''); }
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleSave = () => {
    setEditError(null);
    if (editingId === null) return;
    if (editingEntryType === 'formwork') {
      if (!editWage || isNaN(parseFloat(editWage))) { setEditError('الرجاء إدخال يومية صحيحة'); return; }
      updateFormworkMutation.mutate(
        { id: editingId, data: { dailyWage: parseFloat(editWage), extraAmount: editExtra ? parseFloat(editExtra) : 0 } },
        { onSuccess: () => { setEditModalVisible(false); invalidate(); }, onError: (e: any) => setEditError(e?.message || 'فشل التعديل') }
      );
    } else {
      if (!editCost || isNaN(parseFloat(editCost))) { setEditError('الرجاء إدخال تكلفة صحيحة'); return; }
      updatePourMutation.mutate(
        { id: editingId, data: { cost: parseFloat(editCost), description: editDesc.trim() } },
        { onSuccess: () => { setEditModalVisible(false); invalidate(); }, onError: (e: any) => setEditError(e?.message || 'فشل التعديل') }
      );
    }
  };

  const handleDeleteEntry = (item: any, entryType: 'formwork' | 'pour' = isFormwork ? 'formwork' : 'pour') => {
    Alert.alert('حذف', 'هل أنت متأكد من حذف هذه اليومية؟', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () => {
          const opts = { onSuccess: invalidate, onError: () => Alert.alert('خطأ', 'تعذر الحذف') };
          entryType === 'formwork'
            ? deleteFormworkMutation.mutate({ id: item.id }, opts)
            : deletePourMutation.mutate({ id: item.id }, opts);
        },
      },
    ]);
  };

  // ── Edit payment ───────────────────────────────────────────
  const [editPayId,     setEditPayId]     = useState<number | null>(null);
  const [editPayAmount, setEditPayAmount] = useState('');
  const [editPayNotes,  setEditPayNotes]  = useState('');
  const [editPayError,  setEditPayError]  = useState<string | null>(null);

  const openEditPay = (p: { id: number; amount: number; notes?: string | null }) => {
    setEditPayId(p.id);
    setEditPayAmount(p.amount.toString());
    setEditPayNotes(p.notes ?? '');
    setEditPayError(null);
  };

  const handleSaveEditPay = () => {
    if (editPayId === null) return;
    setEditPayError(null);
    const amt = parseFloat(editPayAmount);
    if (isNaN(amt) || amt <= 0) { setEditPayError('الرجاء إدخال مبلغ صحيح'); return; }
    updatePaymentMutation.mutate(
      { id: editPayId, data: { amount: amt, notes: editPayNotes.trim() || undefined } },
      {
        onSuccess: () => { setEditPayId(null); invalidate(); },
        onError: (e: any) => setEditPayError(e?.message || 'فشل التعديل'),
      }
    );
  };

  const handleDeletePay = (p: { id: number; amount: number }) => {
    Alert.alert('حذف الدفعة', `هل تريد حذف دفعة ${formatJOD(p.amount)}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () => deletePaymentMutation.mutate(
          { id: p.id },
          { onSuccess: invalidate, onError: () => Alert.alert('خطأ', 'تعذر حذف الدفعة') }
        ),
      },
    ]);
  };

  const handleExport = (fmt: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'supervisor' as ExportRequestReportType, format: fmt, userId: Number(userId) } },
      { onSuccess: (res) => Linking.openURL(res.url) }
    );
  };

  const recentDayGroups = useMemo(() => {
    if (!isFormwork) return [];

    const entriesByDate = new Map<string, any[]>();
    const costsByDate = new Map<string, any[]>();
    for (const entry of report?.formworkEntries ?? []) {
      const dayEntries = entriesByDate.get(entry.date) ?? [];
      dayEntries.push(entry);
      entriesByDate.set(entry.date, dayEntries);
    }
    for (const cost of report?.costs ?? []) {
      const dayCosts = costsByDate.get(cost.date) ?? [];
      dayCosts.push(cost);
      costsByDate.set(cost.date, dayCosts);
    }

    return Array.from(new Set([...entriesByDate.keys(), ...costsByDate.keys()]))
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 30)
      .map(date => {
        const entries = (entriesByDate.get(date) ?? []).sort((a, b) =>
          a.craftsmanName.localeCompare(b.craftsmanName, 'ar'),
        );
        const costs = costsByDate.get(date) ?? [];
        const workersTotal = entries.reduce((sum, entry) => sum + entry.days * entry.dailyWage + entry.extraAmount, 0);
        const costsTotal = costs.reduce((sum, cost) => sum + cost.amount, 0);
        return {
          date,
          entries,
          costs,
          total: workersTotal + costsTotal,
          projects: [...new Set(entries.map(entry => entry.projectName))],
        };
      });
  }, [isFormwork, report?.formworkEntries, report?.costs]);

  const toggleRecentDay = (date: string) => {
    setExpandedRecentDays(previous => {
      const next = new Set(previous);
      next.has(date) ? next.delete(date) : next.add(date);
      return next;
    });
  };

  if (isLoading) {
    return <View style={[s.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  const entries  = isFormwork ? (report?.formworkEntries ?? []) as any[] : (report?.pourEntries ?? []) as any[];
  const payments = (report?.payments ?? []) as any[];
  const activeFilterCount = Number(filterProjectId !== undefined) + Number(Boolean(filterFrom)) + Number(Boolean(filterTo));
  const activeMovementCount = activeTab === 'recent'
    ? recentDayGroups.reduce((count, group) => count + group.entries.length + group.costs.length, 0)
    : activeTab === 'workers'
      ? (report?.workerTotals?.length ?? 0)
      : activeTab === 'pourEntries'
        ? (report?.pourEntries?.length ?? 0)
        : activeTab === 'payments'
          ? payments.length
          : entries.length;

  // Formwork supervisors can also submit pour entries; expose their own entries
  // to the manager without mixing them into the formwork daily log.
  const TABS: { id: TabId; label: string }[] = isFormwork
    ? [{ id: 'recent', label: 'آخر اليوميات' }, { id: 'workers', label: 'الصنايعية' }, { id: 'entries', label: 'كل اليوميات' }, { id: 'pourEntries', label: 'أعمال الصب' }, { id: 'payments', label: 'الدفعات' }]
    : [{ id: 'entries', label: 'اليوميات' }, { id: 'payments', label: 'الدفعات' }];

  const pageHeader = (
    <>
      <View style={[s.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={s.summaryHeading}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[s.supervisorName, { color: colors.foreground }]} numberOfLines={2}>{name}</Text>
            <View style={[s.roleBadge, { backgroundColor: colors.primary + '15' }]}>
              <Text style={[s.supervisorType, { color: colors.primary }]}>{isFormwork ? 'مسؤول الطوبار' : 'مسؤول الصب'}</Text>
            </View>
          </View>
          {exportMutation.isPending && <ActivityIndicator size="small" color={colors.primary} />}
        </View>

        <View style={s.statsRow}>
          <View style={[s.stat, { backgroundColor: colors.background }]}>
            <Text style={[s.statLabel, { color: colors.mutedForeground }]}>إجمالي العمل</Text>
            <Text style={[s.statValue, { color: colors.foreground }]} adjustsFontSizeToFit numberOfLines={2}>{formatJOD(report?.totalWork ?? 0)}</Text>
          </View>
          <View style={[s.stat, { backgroundColor: colors.background }]}>
            <Text style={[s.statLabel, { color: colors.mutedForeground }]}>المدفوع</Text>
            <Text style={[s.statValue, { color: '#10B981' }]} adjustsFontSizeToFit numberOfLines={2}>{formatJOD(report?.totalPaid ?? 0)}</Text>
          </View>
          <View style={[s.stat, { backgroundColor: colors.background }]}>
            <Text style={[s.statLabel, { color: colors.mutedForeground }]}>المتبقي</Text>
            <Text style={[s.statValue, { color: (report?.remaining ?? 0) > 0 ? '#EF4444' : colors.mutedForeground }]} adjustsFontSizeToFit numberOfLines={2}>
              {formatJOD(report?.remaining ?? 0)}
            </Text>
          </View>
        </View>

        <View style={s.summaryActions}>
          <Pressable accessibilityLabel="تصدير PDF" style={[s.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="file-text" size={15} color={colors.primary} />
            <Text style={[s.exportText, { color: colors.primary }]}>PDF</Text>
          </Pressable>
          <Pressable accessibilityLabel="تصدير Excel" style={[s.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="grid" size={15} color={colors.primary} />
            <Text style={[s.exportText, { color: colors.primary }]}>Excel</Text>
          </Pressable>
          <Pressable
            style={[s.payBtn, { backgroundColor: colors.primary }]}
            onPress={() => { setPayAmount(''); setPayNotes(''); setPayError(null); setPayModalVisible(true); }}>
            <Feather name="dollar-sign" size={16} color={colors.primaryForeground} />
            <Text style={[s.payBtnText, { color: colors.primaryForeground }]}>تسجيل دفعة</Text>
          </Pressable>
        </View>
      </View>

      <View style={[s.filterBar, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: filtersExpanded }}
          style={s.filterToggle}
          onPress={() => setFiltersExpanded(value => !value)}>
          <View style={s.filterToggleTitle}>
            <Feather name="sliders" size={16} color={colors.primary} />
            <Text style={[s.filterToggleText, { color: colors.foreground }]}>الفلاتر</Text>
            {activeFilterCount > 0 && (
              <View style={[s.filterCount, { backgroundColor: colors.primary }]}>
                <Text style={[s.filterCountText, { color: colors.primaryForeground }]}>{activeFilterCount}</Text>
              </View>
            )}
          </View>
          <View style={s.filterToggleRight}>
            {activeFilterCount === 0 && <Text style={[s.filterHint, { color: colors.mutedForeground }]}>المشاريع والتاريخ</Text>}
            <Feather name={filtersExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
          </View>
        </Pressable>
        {filtersExpanded && (
          <View style={s.filterContents}>
            <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>المشروع</Text>
            <FlatList
              horizontal showsHorizontalScrollIndicator={false}
              data={[{ id: undefined as any, name: 'كل المشاريع' }, ...(projects ?? []).map(p => ({ id: p.id, name: p.name }))]}
              keyExtractor={p => p.id != null ? String(p.id) : 'all'}
              contentContainerStyle={s.projectChips}
              renderItem={({ item }) => (
                <Pressable
                  style={[s.chip, { backgroundColor: filterProjectId === item.id ? colors.primary : colors.background, borderColor: filterProjectId === item.id ? colors.primary : colors.border }]}
                  onPress={() => setFilterProjectId(item.id)}>
                  <Text style={[s.chipText, { color: filterProjectId === item.id ? colors.primaryForeground : colors.foreground }]}>{item.name}</Text>
                </Pressable>
              )}
            />
            <View style={s.dateRow}>
              <View style={{ flex: 1 }}>
                <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>من تاريخ</Text>
                <DayPickerDropdown value={filterFrom} onSelect={setFilterFrom} placeholder="تاريخ البداية" onClear={() => setFilterFrom('')} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.filterLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
                <DayPickerDropdown value={filterTo} onSelect={setFilterTo} placeholder="تاريخ النهاية" onClear={() => setFilterTo('')} />
              </View>
            </View>
            {activeFilterCount > 0 && (
              <Pressable style={s.clearFilters} onPress={() => { setFilterProjectId(undefined); setFilterFrom(''); setFilterTo(''); }}>
                <Feather name="x-circle" size={14} color={colors.destructive} />
                <Text style={[s.clearFiltersText, { color: colors.destructive }]}>مسح الفلاتر</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      <View style={s.sectionHeading}>
        <Text style={[s.sectionTitle, { color: colors.foreground }]}>الحركات المالية</Text>
        <Text style={[s.sectionHint, { color: colors.mutedForeground }]}>عدد الحركات: {activeMovementCount}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabsRow}>
        {TABS.map(tab => (
          <Pressable key={tab.id}
            accessibilityRole="button"
            accessibilityState={{ selected: activeTab === tab.id }}
            style={[s.tab, { backgroundColor: activeTab === tab.id ? colors.primary : colors.card, borderColor: activeTab === tab.id ? colors.primary : colors.border }]}
            onPress={() => setActiveTab(tab.id)}>
            <Text style={[s.tabText, { color: activeTab === tab.id ? colors.primaryForeground : colors.foreground }]}>{tab.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>

      {/* ── Tab: الصنايعية (formwork only) ── */}
      {activeTab === 'recent' && (
        <FlatList
          style={s.flexList}
          data={recentDayGroups}
          keyExtractor={group => group.date}
          contentContainerStyle={s.listContent}
          ListHeaderComponent={pageHeader}
          onRefresh={refetch}
          refreshing={isRefetching}
          renderItem={({ item: group }) => {
            const isExpanded = expandedRecentDays.has(group.date);
            return (
              <View style={[s.recentDayCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Pressable
                  style={[s.recentDayHeader, isExpanded && { borderBottomWidth: 1, borderBottomColor: colors.border }]}
                  onPress={() => toggleRecentDay(group.date)}
                >
                  <View style={[s.recentDayIcon, { backgroundColor: colors.primary + '18' }]}>
                    <Feather name="calendar" size={18} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.cardTitle, { color: colors.foreground }]}>
                      {format(new Date(group.date), 'EEEE  dd MMM yyyy', { locale: ar })}
                    </Text>
                    <Text style={[s.recentDayMeta, { color: colors.mutedForeground }]}>
                      {group.entries.length > 0
                        ? `${group.entries.length} ${group.entries.length === 1 ? 'عامل' : 'عمال'} • ${group.projects.join('، ')}`
                        : 'مصاريف مشرف فقط'}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 2 }}>
                    <Text style={[s.cardAmount, { color: colors.primary }]}>{formatJOD(group.total)}</Text>
                    <Feather name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
                  </View>
                </Pressable>

                {isExpanded && (
                  <View>
                    {group.entries.map((entry, index) => {
                      const total = entry.days * entry.dailyWage + entry.extraAmount;
                      const isLast = index === group.entries.length - 1 && group.costs.length === 0;
                      return (
                        <View
                          key={`entry_${entry.id}`}
                          style={[s.recentEntryRow, !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
                        >
                          <View style={[s.recentEntryIcon, { backgroundColor: colors.secondary }]}>
                            <Feather name="user" size={14} color={colors.mutedForeground} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[s.recentEntryName, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
                            <Text style={[s.recentEntryMeta, { color: colors.mutedForeground }]}>
                              {formatJOD(entry.dailyWage)}{entry.notes ? ` • ${entry.notes}` : ''}
                            </Text>
                          </View>
                          <Text style={[s.cardAmount, { color: colors.foreground }]}>{formatJOD(total)}</Text>
                        </View>
                      );
                    })}
                    {group.costs.map((cost, index) => (
                      <View
                        key={`cost_${cost.id}`}
                        style={[s.recentEntryRow, index !== group.costs.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
                      >
                        <View style={[s.recentEntryIcon, { backgroundColor: colors.accent + '20' }]}>
                          <Feather name="dollar-sign" size={14} color={colors.accent} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[s.recentEntryName, { color: colors.foreground }]}>{cost.description}</Text>
                          <Text style={[s.recentEntryMeta, { color: colors.mutedForeground }]}>مبلغ مشرف</Text>
                        </View>
                        <Text style={[s.cardAmount, { color: colors.accent }]}>{formatJOD(cost.amount)}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            );
          }}
          ListEmptyComponent={<Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد يوميات مسجلة</Text>}
        />
      )}

      {/* ── Tab: الصنايعية (formwork only) ── */}
      {activeTab === 'workers' && (() => {
        const workerTotals    = report?.workerTotals ?? [];
        const grandTotalDays  = workerTotals.reduce((acc, w) => acc + w.totalDays,   0);
        const grandTotalAmt   = workerTotals.reduce((acc, w) => acc + w.totalAmount, 0);
        return (
          <FlatList
            style={s.flexList}
            data={workerTotals}
            keyExtractor={w => `w_${w.craftsmanId}`}
            contentContainerStyle={s.listContent}
            onRefresh={refetch} refreshing={isRefetching}
            ListHeaderComponent={
              <>
                {pageHeader}
                {workerTotals.length > 0 && (
                  <View style={[s.wagesSummary, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}>
                    <View style={s.wagesStat}>
                      <Text style={[s.wagesStatLabel, { color: colors.mutedForeground }]}>إجمالي الأيام</Text>
                      <Text style={[s.wagesStatValue, { color: colors.foreground }]}>{grandTotalDays} يوم</Text>
                    </View>
                    <View style={[s.wagesDivider, { backgroundColor: colors.border }]} />
                    <View style={s.wagesStat}>
                      <Text style={[s.wagesStatLabel, { color: colors.mutedForeground }]}>مجموع الأجور</Text>
                      <Text style={[s.wagesStatValue, { color: colors.primary }]}>{formatJOD(grandTotalAmt)}</Text>
                    </View>
                  </View>
                )}
              </>
            }
            renderItem={({ item }) => {
              const avgWage = item.totalDays > 0 ? item.totalAmount / item.totalDays : 0;
              return (
                <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                    <Text style={[s.cardTitle, { color: colors.foreground }]}>{item.craftsmanName}</Text>
                    <Text style={[s.cardAmount, { color: colors.primary }]}>{formatJOD(item.totalAmount)}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 16 }}>
                    <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                      {item.totalDays} {item.totalDays === 1 ? 'يوم' : 'أيام'}
                    </Text>
                    {item.totalDays > 0 && (
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                        متوسط اليومية: {formatJOD(avgWage)}
                      </Text>
                    )}
                  </View>
                </View>
              );
            }}
            ListEmptyComponent={<Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد بيانات</Text>}
          />
        );
      })()}

      {/* ── Tab: اليوميات ── */}
      {activeTab === 'entries' && (
        <FlatList
          style={s.flexList}
          data={entries}
          keyExtractor={(e) => `e_${e.id}`}
          contentContainerStyle={s.listContent}
          ListHeaderComponent={pageHeader}
          onRefresh={refetch} refreshing={isRefetching}
          renderItem={({ item }) => (
            <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={[s.cardTitle, { color: colors.foreground }]}>
                  {isFormwork ? item.craftsmanName : item.description}
                </Text>
                <Text style={[s.cardAmount, { color: colors.foreground }]}>
                  {formatJOD(isFormwork ? (item.days * item.dailyWage + item.extraAmount) : item.cost)}
                </Text>
              </View>
              <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })} • {item.projectName}
              </Text>
              {isFormwork && (
                <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: colors.mutedForeground, marginTop: 2 }}>
                  {item.days} أيام • يومية: {item.dailyWage} د.أ
                  {item.extraAmount > 0 ? ` • إضافي: ${item.extraAmount} د.أ` : ''}
                </Text>
              )}
              {item.notes && <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground, marginTop: 4 }}>{item.notes}</Text>}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <Pressable style={[s.actionBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]} onPress={() => openEdit(item)}>
                  <Feather name="edit-2" size={12} color={colors.primary} />
                  <Text style={[s.actionText, { color: colors.primary }]}>تعديل</Text>
                </Pressable>
                <Pressable style={[s.actionBtn, { backgroundColor: colors.destructive + '15', borderColor: colors.destructive + '40' }]} onPress={() => handleDeleteEntry(item)}>
                  <Feather name="trash-2" size={12} color={colors.destructive} />
                  <Text style={[s.actionText, { color: colors.destructive }]}>حذف</Text>
                </Pressable>
              </View>
            </View>
          )}
          ListEmptyComponent={<Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد يوميات</Text>}
        />
      )}

      {/* ── Tab: pour expenses entered by this formwork supervisor ── */}
      {activeTab === 'pourEntries' && isFormwork && (
        <FlatList
          style={s.flexList}
          data={(report?.pourEntries ?? []) as any[]}
          keyExtractor={(entry) => `pour_${entry.id}`}
          contentContainerStyle={s.listContent}
          onRefresh={refetch}
          refreshing={isRefetching}
          ListHeaderComponent={
            <>
              {pageHeader}
              {(report?.pourEntries?.length ?? 0) > 0 && (
                <View style={[s.wagesSummary, { backgroundColor: '#8B5CF612', borderColor: '#8B5CF640' }]}>
                  <View style={s.wagesStat}>
                    <Text style={[s.wagesStatLabel, { color: colors.mutedForeground }]}>عدد إدخالات الصب</Text>
                    <Text style={[s.wagesStatValue, { color: colors.foreground }]}>{report!.pourEntries.length}</Text>
                  </View>
                  <View style={[s.wagesDivider, { backgroundColor: colors.border }]} />
                  <View style={s.wagesStat}>
                    <Text style={[s.wagesStatLabel, { color: colors.mutedForeground }]}>إجمالي أعمال الصب</Text>
                    <Text style={[s.wagesStatValue, { color: '#8B5CF6' }]}>
                      {formatJOD(report!.pourEntries.reduce((sum, entry) => sum + Number(entry.cost), 0))}
                    </Text>
                  </View>
                </View>
              )}
            </>
          }
          renderItem={({ item }) => (
            <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={[s.cardTitle, { color: colors.foreground }]}>{item.description || 'أعمال صب'}</Text>
                <Text style={[s.cardAmount, { color: '#8B5CF6' }]}>{formatJOD(Number(item.cost))}</Text>
              </View>
              <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })} • {item.projectName}
              </Text>
              {item.extraDescription ? (
                <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground, marginTop: 4 }}>
                  {item.extraDescription}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <Pressable
                  style={[s.actionBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}
                  onPress={() => openEdit(item, 'pour')}
                >
                  <Feather name="edit-2" size={12} color={colors.primary} />
                  <Text style={[s.actionText, { color: colors.primary }]}>تعديل</Text>
                </Pressable>
                <Pressable
                  style={[s.actionBtn, { backgroundColor: colors.destructive + '15', borderColor: colors.destructive + '40' }]}
                  onPress={() => handleDeleteEntry(item, 'pour')}
                >
                  <Feather name="trash-2" size={12} color={colors.destructive} />
                  <Text style={[s.actionText, { color: colors.destructive }]}>حذف</Text>
                </Pressable>
              </View>
            </View>
          )}
          ListEmptyComponent={<Text style={[s.empty, { color: colors.mutedForeground }]}>لا توجد مصاريف أو يوميات صب لهذا المسؤول</Text>}
        />
      )}

      {/* ── Tab: الدفعات ── */}
      {activeTab === 'payments' && (
        <FlatList
          style={s.flexList}
          data={payments}
          keyExtractor={(p) => `p_${p.id}`}
          contentContainerStyle={s.listContent}
          onRefresh={refetch} refreshing={isRefetching}
          ListHeaderComponent={
            <>
              {pageHeader}
              {payments.length > 0 && (
                <View style={[s.wagesSummary, { backgroundColor: '#10B98112', borderColor: '#10B98133' }]}>
                  <View style={s.wagesStat}>
                    <Text style={[s.wagesStatLabel, { color: colors.mutedForeground }]}>عدد الدفعات</Text>
                    <Text style={[s.wagesStatValue, { color: colors.foreground }]}>{payments.length}</Text>
                  </View>
                  <View style={[s.wagesDivider, { backgroundColor: colors.border }]} />
                  <View style={s.wagesStat}>
                    <Text style={[s.wagesStatLabel, { color: colors.mutedForeground }]}>إجمالي المدفوع</Text>
                    <Text style={[s.wagesStatValue, { color: '#10B981' }]}>
                      {formatJOD(payments.reduce((acc: number, p: any) => acc + p.amount, 0))}
                    </Text>
                  </View>
                </View>
              )}
            </>
          }
          renderItem={({ item }) => (
            <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                <View style={[s.payIconBox, { backgroundColor: '#10B9811A' }]}>
                  <Feather name="dollar-sign" size={16} color="#10B981" />
                </View>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={[s.cardAmount, { color: '#10B981', fontSize: 16 }]}>{formatJOD(item.amount)}</Text>
                  <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
                    {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })} - {format(new Date(item.createdAt), 'hh:mm a', { locale: ar })}
                  </Text>
                  {item.notes && (
                    <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground, marginTop: 4 }}>
                      {item.notes}
                    </Text>
                  )}
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <Pressable
                  style={[s.actionBtn, { backgroundColor: colors.accent + '15', borderColor: colors.accent + '40' }]}
                  onPress={() => openEditPay(item)}>
                  <Feather name="edit-2" size={12} color={colors.accent} />
                  <Text style={[s.actionText, { color: colors.accent }]}>تعديل</Text>
                </Pressable>
                <Pressable
                  style={[s.actionBtn, { backgroundColor: colors.destructive + '15', borderColor: colors.destructive + '40' }]}
                  onPress={() => handleDeletePay(item)}>
                  <Feather name="trash-2" size={12} color={colors.destructive} />
                  <Text style={[s.actionText, { color: colors.destructive }]}>حذف</Text>
                </Pressable>
              </View>
            </View>
          )}
          ListEmptyComponent={<Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد دفعات مسجلة</Text>}
        />
      )}

      {/* ── New Payment Modal ── */}
      <Modal visible={payModalVisible} animationType="fade" transparent onRequestClose={() => setPayModalVisible(false)}>
        <View style={s.modalOverlay}>
          <View style={[s.modal, { backgroundColor: colors.card }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}>
              <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 17, color: colors.foreground }}>تسجيل دفعة</Text>
              <Pressable onPress={() => setPayModalVisible(false)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <Text style={[s.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
            <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
              value={payAmount} onChangeText={setPayAmount}
              keyboardType="decimal-pad" textAlign="right" placeholder="0.00"
              placeholderTextColor={colors.mutedForeground} />
            <Text style={[s.label, { color: colors.foreground, marginTop: 12 }]}>ملاحظات (اختياري)</Text>
            <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
              value={payNotes} onChangeText={setPayNotes}
              textAlign="right" placeholder="ملاحظات..." placeholderTextColor={colors.mutedForeground} />
            {payError && <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.destructive, marginTop: 8 }}>{payError}</Text>}
            <Pressable style={[s.saveBtn, { backgroundColor: createPaymentMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
              onPress={handlePay} disabled={createPaymentMutation.isPending}>
              {createPaymentMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ الدفعة</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Edit Entry Modal ── */}
      <Modal visible={editModalVisible} animationType="fade" transparent onRequestClose={() => setEditModalVisible(false)}>
        <View style={s.modalOverlay}>
          <View style={[s.modal, { backgroundColor: colors.card }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}>
              <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 17, color: colors.foreground }}>تعديل اليومية</Text>
              <Pressable onPress={() => setEditModalVisible(false)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            {editingEntryType === 'formwork' ? (
              <>
                <Text style={[s.label, { color: colors.foreground }]}>اليومية (د.أ)</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editWage} onChangeText={setEditWage} keyboardType="decimal-pad" textAlign="right" />
                <Text style={[s.label, { color: colors.foreground, marginTop: 12 }]}>مبلغ إضافي</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editExtra} onChangeText={setEditExtra} keyboardType="decimal-pad" textAlign="right" />
              </>
            ) : (
              <>
                <Text style={[s.label, { color: colors.foreground }]}>الوصف</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editDesc} onChangeText={setEditDesc} textAlign="right" />
                <Text style={[s.label, { color: colors.foreground, marginTop: 12 }]}>التكلفة (د.أ)</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editCost} onChangeText={setEditCost} keyboardType="decimal-pad" textAlign="right" />
              </>
            )}
            {editError && <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.destructive, marginTop: 8 }}>{editError}</Text>}
            <Pressable style={[s.saveBtn, { backgroundColor: colors.primary, marginTop: 16 }]} onPress={handleSave}
              disabled={updateFormworkMutation.isPending || updatePourMutation.isPending}>
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Edit Payment Modal ── */}
      <Modal visible={editPayId !== null} animationType="fade" transparent onRequestClose={() => setEditPayId(null)}>
        <View style={s.modalOverlay}>
          <View style={[s.modal, { backgroundColor: colors.card }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 }}>
              <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 17, color: colors.foreground }}>تعديل الدفعة</Text>
              <Pressable onPress={() => setEditPayId(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <Text style={[s.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
            <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
              value={editPayAmount} onChangeText={setEditPayAmount} keyboardType="decimal-pad" textAlign="right" />
            <Text style={[s.label, { color: colors.foreground, marginTop: 12 }]}>ملاحظات (اختياري)</Text>
            <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border, height: 72 }]}
              value={editPayNotes} onChangeText={setEditPayNotes} multiline textAlign="right"
              placeholder="اختياري" placeholderTextColor={colors.mutedForeground} />
            {editPayError && <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.destructive, marginTop: 8 }}>{editPayError}</Text>}
            <Pressable style={[s.saveBtn, { backgroundColor: updatePaymentMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
              onPress={handleSaveEditPay} disabled={updatePaymentMutation.isPending}>
              {updatePaymentMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ التعديل</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

    </View>
  );
}

const s = StyleSheet.create({
  center:          { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container:       { flex: 1 },
  summaryCard:     { marginHorizontal: 12, marginTop: 12, padding: 14, borderWidth: 1, borderRadius: 16 },
  summaryHeading:  { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  supervisorName:  { fontFamily: 'Cairo_700Bold', fontSize: 18, lineHeight: 26 },
  roleBadge:       { alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 2, borderRadius: 12, marginTop: 4 },
  supervisorType:  { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  statsRow:        { flexDirection: 'row', justifyContent: 'space-between', gap: 7, marginBottom: 12 },
  stat:            { alignItems: 'center', justifyContent: 'center', flex: 1, minWidth: 0, minHeight: 62, paddingHorizontal: 3, paddingVertical: 7, borderRadius: 11 },
  statLabel:       { fontFamily: 'Cairo_600SemiBold', fontSize: 10, marginBottom: 3, textAlign: 'center' },
  statValue:       { fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'center', flexShrink: 1, lineHeight: 17 },
  exportRow:       { flexDirection: 'row', gap: 10 },
  summaryActions:  { flexDirection: 'row', alignItems: 'center', gap: 7 },
  exportBtn:       { flex: 1, minWidth: 50, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, borderWidth: 1, borderRadius: 10 },
  exportText:      { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  filterBar:       { marginHorizontal: 12, marginTop: 10, paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderRadius: 14 },
  filterToggle:    { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  filterToggleTitle:{ flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterToggleText:{ fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  filterToggleRight:{ flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterHint:      { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  filterCount:     { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  filterCountText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  filterContents:  { paddingBottom: 9 },
  projectChips:    { gap: 7, paddingTop: 7, paddingBottom: 2 },
  clearFilters:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingTop: 6, paddingBottom: 2 },
  clearFiltersText:{ fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  dateRow:         { flexDirection: 'row', gap: 8, marginTop: 8 },
  filterLabel:     { fontFamily: 'Cairo_600SemiBold', fontSize: 11, marginBottom: 4, textAlign: 'right' },
  chip:            { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 16, borderWidth: 1 },
  chipText:        { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  sectionHeading:  { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 16, paddingBottom: 2 },
  sectionTitle:    { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  sectionHint:     { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  tabsRow:         { flexDirection: 'row', gap: 7, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center' },
  tab:             { minHeight: 38, paddingHorizontal: 13, paddingVertical: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1 },
  tabText:         { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  flexList:        { flex: 1 },
  listContent:     { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 28, flexGrow: 1 },
  card:            { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  cardTitle:       { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1 },
  cardAmount:      { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  actionBtn:       { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  actionText:      { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  payIconBox:      { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginLeft: 0 },
  empty:           { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', paddingVertical: 40 },
  modalOverlay:    { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modal:           { width: '100%', maxWidth: 400, borderRadius: 16, padding: 20 },
  label:           { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 6 },
  input:           { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  saveBtn:         { height: 46, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  payBtn:          { flex: 2, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8, paddingVertical: 7, borderRadius: 10 },
  payBtnText:      { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  recentDayCard:   { borderWidth: 1, borderRadius: 14, marginBottom: 12, overflow: 'hidden' },
  recentDayHeader: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  recentDayIcon:   { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  recentDayMeta:   { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 },
  recentEntryRow:  { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, gap: 10 },
  recentEntryIcon: { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  recentEntryName: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 1 },
  recentEntryMeta: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  // Workers/wages summary
  wagesSummary:    { flexDirection: 'row', borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 12, alignItems: 'center' },
  wagesStat:       { flex: 1, alignItems: 'center' },
  wagesStatLabel:  { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 4 },
  wagesStatValue:  { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  wagesDivider:    { width: 1, height: 36 },
});
