import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable, Linking, Modal, TextInput, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import {
  useGetSupervisorReport,
  useExportReport,
  useUpdatePourEntry,
  useDeletePourEntry,
  useListProjects,
  ExportRequestReportType,
  ExportRequestFormat,
  getGetSupervisorReportQueryKey,
  getListPourEntriesQueryKey,
} from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';

interface PourEntryItem {
  id: number;
  projectId: number;
  projectName: string;
  date: string;
  numDays: number;
  numWorkers: number;
  cost: number;
  extraCost: number;
  extraDescription?: string | null;
  description: string;
  status: string;
  workers?: Array<{
    id: number;
    craftsmanId: number;
    craftsmanName: string;
    dailyWage: number;
  }>;
}

interface PourWorkerWageSummary {
  craftsmanId: number;
  craftsmanName: string;
  totalDays: number;
  totalWage: number;
  pourCount: number;
}

export default function PourReportsScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();

  // Filters
  const [filterProjectId, setFilterProjectId] = useState<number | undefined>(undefined);
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  const params: Record<string, any> = {};
  if (filterProjectId) params.projectId = filterProjectId;
  if (filterFrom) params.from = filterFrom;
  if (filterTo) params.to = filterTo;

  const { data: report, isLoading, refetch, isRefetching } = useGetSupervisorReport(
    Object.keys(params).length > 0 ? params : undefined
  );
  const { data: projects } = useListProjects();
  const exportMutation = useExportReport();
  const updateMutation = useUpdatePourEntry();
  const deleteMutation = useDeletePourEntry();
  const pourEntries = (report?.pourEntries ?? []) as PourEntryItem[];
  const workerWageSummary = useMemo(() => {
    const totals = new Map<number, PourWorkerWageSummary>();
    for (const entry of pourEntries) {
      if (entry.status !== 'submitted') continue;
      const days = Number(entry.numDays);
      if (!Number.isFinite(days) || days <= 0) continue;
      for (const worker of entry.workers ?? []) {
        const dailyWage = Number(worker.dailyWage);
        if (!Number.isFinite(dailyWage) || dailyWage < 0) continue;
        const total = totals.get(worker.craftsmanId) ?? {
          craftsmanId: worker.craftsmanId,
          craftsmanName: worker.craftsmanName,
          totalDays: 0,
          totalWage: 0,
          pourCount: 0,
        };
        total.totalDays += days;
        total.totalWage += dailyWage * days;
        total.pourCount += 1;
        totals.set(worker.craftsmanId, total);
      }
    }
    return [...totals.values()].sort((a, b) => a.craftsmanName.localeCompare(b.craftsmanName, 'ar'));
  }, [pourEntries]);
  const workerWagePeriodTotal = workerWageSummary.reduce((sum, worker) => sum + worker.totalWage, 0);

  // Edit modal state
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingEntry, setEditingEntry] = useState<PourEntryItem | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editNumWorkers, setEditNumWorkers] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'supervisor' as ExportRequestReportType, format: formatType } },
      {
        onSuccess: (res) => {
          Linking.openURL(res.url);
        },
      }
    );
  };

  const openEditModal = (item: PourEntryItem) => {
    setEditingEntry(item);
    setEditDescription(item.description);
    setEditNumWorkers(String(item.numWorkers));
    setEditCost(String(item.cost));
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleSaveEdit = () => {
    setEditError(null);
    if (!editingEntry) return;
    const hasWorkerWages = (editingEntry.workers?.length ?? 0) > 0;
    if (!editDescription.trim()) {
      setEditError('الرجاء إدخال وصف الصبة');
      return;
    }
    if (!hasWorkerWages && (!editCost || isNaN(parseFloat(editCost)))) {
      setEditError('الرجاء إدخال تكلفة صحيحة');
      return;
    }
    if (!hasWorkerWages && (!editNumWorkers || !Number.isFinite(Number(editNumWorkers)) || Number(editNumWorkers) < 0)) {
      setEditError('الرجاء إدخال عدد العمال بصورة صحيحة');
      return;
    }
    updateMutation.mutate(
      {
        id: editingEntry.id,
        data: {
          description: editDescription.trim(),
          ...(hasWorkerWages
            ? {}
            : {
                numWorkers: Number(editNumWorkers),
                cost: parseFloat(editCost),
              }),
        },
      },
      {
        onSuccess: () => {
          setEditModalVisible(false);
          queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListPourEntriesQueryKey() });
        },
        onError: (err: any) => setEditError(err?.message || 'فشل التعديل'),
      }
    );
  };

  const handleDelete = (item: PourEntryItem) => {
    Alert.alert('حذف الصبة', 'هل أنت متأكد من حذف هذه الصبة؟', [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => {
          deleteMutation.mutate(
            { id: item.id },
            {
              onSuccess: () => {
                queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
                queryClient.invalidateQueries({ queryKey: getListPourEntriesQueryKey() });
              },
              onError: () => Alert.alert('خطأ', 'تعذر حذف الصبة'),
            }
          );
        },
      },
    ]);
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Summary + Export */}
      <View style={[styles.summaryCard, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>إجمالي المنجز</Text>
            <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(report?.totalWork || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
            <Text style={[styles.summaryValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
            <Text style={[styles.summaryValue, { color: report && report.remaining > 0 ? colors.accent : colors.mutedForeground }]}>
              {formatJOD(report?.remaining || 0)}
            </Text>
          </View>
        </View>

        <View style={styles.exportRow}>
          <Pressable
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="file-text" size={16} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير PDF</Text>
          </Pressable>
          <Pressable
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="grid" size={16} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير Excel</Text>
          </Pressable>
        </View>
      </View>

      {/* Filters */}
      <View style={[styles.filterBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <FlatList
          horizontal
          showsHorizontalScrollIndicator={false}
          data={[{ id: undefined, name: 'الكل' }, ...(projects || []).map(p => ({ id: p.id, name: p.name }))]}
          keyExtractor={(item) => item.id != null ? String(item.id) : 'all'}
          contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
          renderItem={({ item }) => (
            <Pressable
              style={[
                styles.filterChip,
                {
                  backgroundColor: filterProjectId === item.id ? colors.primary : colors.background,
                  borderColor: filterProjectId === item.id ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setFilterProjectId(item.id as number | undefined)}
            >
              <Text style={[
                styles.filterChipText,
                { color: filterProjectId === item.id ? colors.primaryForeground : colors.foreground },
              ]}>
                {item.name}
              </Text>
            </Pressable>
          )}
        />

        <View style={styles.dateRangeRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>من تاريخ</Text>
            <DayPickerDropdown
              value={filterFrom}
              onSelect={setFilterFrom}
              placeholder="اختر تاريخ البداية"
              onClear={() => setFilterFrom('')}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
            <DayPickerDropdown
              value={filterTo}
              onSelect={setFilterTo}
              placeholder="اختر تاريخ النهاية"
              onClear={() => setFilterTo('')}
            />
          </View>
        </View>
      </View>

      <View
        testID="worker-period-summary"
        style={[styles.workerSummaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <View style={styles.workerSummaryHeader}>
          <View style={styles.workerSummaryTitleRow}>
            <Feather name="users" size={18} color={colors.primary} />
            <Text style={[styles.workerSummaryTitle, { color: colors.foreground }]}>أجور العمال في الفترة</Text>
          </View>
          <Text style={[styles.workerSummaryTotal, { color: colors.primary }]}>
            {formatJOD(workerWagePeriodTotal)}
          </Text>
        </View>
        <Text style={[styles.workerSummaryCaption, { color: colors.mutedForeground }]}>
          إجمالي الأجور المسجلة في الصبات المعتمدة ضمن المرشحات الحالية
        </Text>
        {workerWageSummary.length > 0 ? (
          <FlatList
            horizontal
            data={workerWageSummary}
            keyExtractor={(worker) => String(worker.craftsmanId)}
            showsHorizontalScrollIndicator={false}
            scrollEnabled={workerWageSummary.length > 1}
            contentContainerStyle={styles.workerSummaryList}
            renderItem={({ item }) => (
              <View style={[styles.workerSummaryItem, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Text numberOfLines={1} style={[styles.workerSummaryWorkerName, { color: colors.foreground }]}>
                  {item.craftsmanName}
                </Text>
                <Text style={[styles.workerSummaryAmount, { color: colors.primary }]}>{formatJOD(item.totalWage)}</Text>
                <View style={styles.workerSummaryMetaRow}>
                  <Text style={[styles.workerSummaryMeta, { color: colors.mutedForeground }]}>
                    {item.totalDays.toLocaleString('en-US', { maximumFractionDigits: 2 })} يوم
                  </Text>
                  <Text style={[styles.workerSummaryMeta, { color: colors.mutedForeground }]}>
                    {item.pourCount} صبة
                  </Text>
                </View>
              </View>
            )}
          />
        ) : (
          <Text style={[styles.workerSummaryEmpty, { color: colors.mutedForeground }]}>
            لا توجد أجور مفصلة لعمال ضمن الصبات المعتمدة في هذه الفترة
          </Text>
        )}
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الصبات المسجلة</Text>
      </View>

      <FlatList
        data={pourEntries}
        keyExtractor={(item) => `pe_${item.id}`}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        renderItem={({ item }) => (
          <View style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="droplet" size={20} color={colors.primary} />
            </View>
            <View style={styles.transactionContent}>
              <View style={styles.transactionHeader}>
                <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{item.description}</Text>
                <Text style={[styles.transactionAmount, { color: colors.foreground }]}>
                  {formatJOD(item.cost)}
                </Text>
              </View>
              <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]}>
                {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })} • {item.projectName}
              </Text>
              <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>عمال: {item.numWorkers}</Text>
              </View>
              {!!item.workers?.length && (
                <View style={[styles.workerBreakdown, { backgroundColor: colors.background, borderColor: colors.border }]}>
                  <Text style={[styles.workerBreakdownTitle, { color: colors.mutedForeground }]}>تفاصيل الأجور اليومية</Text>
                  {item.workers.map((worker) => (
                    <View key={worker.id} style={styles.workerWageRow}>
                      <Text style={[styles.workerWageName, { color: colors.foreground }]}>{worker.craftsmanName}</Text>
                      <Text style={[styles.workerWageAmount, { color: colors.mutedForeground }]}>
                        {formatJOD(worker.dailyWage)} / يوم
                      </Text>
                    </View>
                  ))}
                </View>
              )}
              {(item.extraCost > 0 || item.extraDescription?.trim()) && (
                <View style={[styles.workerBreakdown, { backgroundColor: colors.background, borderColor: colors.border }]}>
                  <View style={styles.workerWageRow}>
                    <Text style={[styles.workerWageName, { color: colors.foreground }]}>مصروف إضافي</Text>
                    <Text style={[styles.workerWageAmount, { color: colors.primary }]}>{formatJOD(item.extraCost)}</Text>
                  </View>
                  {!!item.extraDescription?.trim() && (
                    <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground, marginTop: 4 }]}>
                      {item.extraDescription}
                    </Text>
                  )}
                </View>
              )}
              <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 11, color: item.status === 'submitted' ? '#10B981' : colors.mutedForeground, backgroundColor: item.status === 'submitted' ? '#10B9811A' : colors.muted, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
                  {item.status === 'submitted' ? 'معتمد' : 'مسودة'}
                </Text>
              </View>

              {/* Edit / Delete buttons */}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <Pressable
                  style={[styles.actionBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}
                  onPress={() => openEditModal(item)}
                >
                  <Feather name="edit-2" size={13} color={colors.primary} />
                  <Text style={[styles.actionBtnText, { color: colors.primary }]}>تعديل</Text>
                </Pressable>
                <Pressable
                  style={[styles.actionBtn, { backgroundColor: colors.destructive + '15', borderColor: colors.destructive + '40' }]}
                  onPress={() => handleDelete(item)}
                >
                  <Feather name="trash-2" size={13} color={colors.destructive} />
                  <Text style={[styles.actionBtnText, { color: colors.destructive }]}>حذف</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد صبات</Text>
          </View>
        }
      />

      {/* Edit Modal */}
      <Modal
        visible={editModalVisible}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.background, padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل الصبة</Text>
            <Pressable onPress={() => setEditModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          {editingEntry && (
            <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
              {editingEntry.projectName} • {format(new Date(editingEntry.date), 'dd MMM yyyy', { locale: ar })}
            </Text>
          )}

          <View style={{ marginBottom: 16, marginTop: 16 }}>
            <Text style={[styles.label, { color: colors.foreground }]}>وصف الصبة *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editDescription}
              onChangeText={setEditDescription}
              textAlign="right"
            />
          </View>

          {!!editingEntry?.workers?.length ? (
            <View style={[styles.workerBreakdown, { backgroundColor: colors.card, borderColor: colors.border, marginBottom: 16 }]}>
              <Text style={[styles.workerBreakdownTitle, { color: colors.mutedForeground }]}>أجور العمال المسجلة</Text>
              {editingEntry.workers.map((worker) => (
                <View key={worker.id} style={styles.workerWageRow}>
                  <Text style={[styles.workerWageName, { color: colors.foreground }]}>{worker.craftsmanName}</Text>
                  <Text style={[styles.workerWageAmount, { color: colors.mutedForeground }]}>
                    {formatJOD(worker.dailyWage)} / يوم
                  </Text>
                </View>
              ))}
              {(editingEntry.extraCost > 0 || editingEntry.extraDescription?.trim()) && (
                <View style={[styles.workerWageRow, { marginTop: 6 }]}>
                  <Text style={[styles.workerWageName, { color: colors.foreground }]}>
                    {editingEntry.extraDescription?.trim()
                      ? `مصروف إضافي: ${editingEntry.extraDescription}`
                      : 'مصروف إضافي'}
                  </Text>
                  <Text style={[styles.workerWageAmount, { color: colors.mutedForeground }]}>
                    {formatJOD(editingEntry.extraCost)}
                  </Text>
                </View>
              )}
              <Text style={[styles.wageSummary, { color: colors.primary }]}>
                إجمالي الصبة: {formatJOD(
                  editingEntry.workers.reduce((sum, worker) => sum + worker.dailyWage, 0) * editingEntry.numDays
                    + editingEntry.extraCost,
                )}
              </Text>
            </View>
          ) : (
            <>
              <View style={{ marginBottom: 16 }}>
                <Text style={[styles.label, { color: colors.foreground }]}>عدد العمال</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                  value={editNumWorkers}
                  onChangeText={setEditNumWorkers}
                  keyboardType="number-pad"
                  textAlign="right"
                />
              </View>

              <View style={{ marginBottom: 16 }}>
                <Text style={[styles.label, { color: colors.foreground }]}>التكلفة (د.أ) *</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                  value={editCost}
                  onChangeText={setEditCost}
                  keyboardType="decimal-pad"
                  textAlign="right"
                />
              </View>
            </>
          )}

          {editError && (
            <Text style={[styles.errorText, { color: colors.destructive }]}>{editError}</Text>
          )}

          <Pressable
            style={[styles.button, { backgroundColor: updateMutation.isPending ? colors.muted : colors.primary, marginTop: 8 }]}
            onPress={handleSaveEdit}
            disabled={updateMutation.isPending}
          >
            {updateMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ التعديل</Text>
            )}
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  summaryCard: { padding: 20, borderBottomWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  summaryCol: { alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 4 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  exportRow: { flexDirection: 'row', gap: 12 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderWidth: 1, borderRadius: 8 },
  exportText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  filterBar: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 1 },
  filterChip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  filterChipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  dateRangeRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'flex-end' },
  filterLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 4 },
  filterInput: { height: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, fontSize: 13, fontFamily: 'Cairo_400Regular' },
  clearBtn: { width: 38, height: 38, borderRadius: 8, justifyContent: 'center', alignItems: 'center', alignSelf: 'flex-end' },
  sectionHeader: { padding: 16, paddingBottom: 0 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  listContent: { padding: 16, paddingBottom: 40 },
  transactionCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12, alignItems: 'flex-start' },
  iconContainer: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  transactionContent: { flex: 1 },
  transactionHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  transactionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  transactionAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  transactionSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  workerSummaryCard: { marginHorizontal: 16, marginTop: 12, padding: 14, borderWidth: 1, borderRadius: 14 },
  workerSummaryHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  workerSummaryTitleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  workerSummaryTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'left' },
  workerSummaryTotal: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  workerSummaryCaption: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 4, marginBottom: 10 },
  workerSummaryList: { gap: 8 },
  workerSummaryItem: { width: 162, padding: 10, borderWidth: 1, borderRadius: 10 },
  workerSummaryWorkerName: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'left' },
  workerSummaryAmount: { fontFamily: 'Cairo_700Bold', fontSize: 16, marginTop: 5 },
  workerSummaryMetaRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  workerSummaryMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  workerSummaryEmpty: { fontFamily: 'Cairo_400Regular', fontSize: 12, paddingVertical: 6 },
  workerBreakdown: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 8 },
  workerBreakdownTitle: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 6 },
  workerWageRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 3, gap: 8 },
  workerWageName: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  workerWageAmount: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  wageSummary: { fontFamily: 'Cairo_700Bold', fontSize: 13, marginTop: 8 },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  actionBtnText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  modalSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  button: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 12 },
});
