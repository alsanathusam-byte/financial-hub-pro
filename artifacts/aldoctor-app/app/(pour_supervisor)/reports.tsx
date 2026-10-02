import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable, Modal, TextInput, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import {
  useGetSupervisorReport,
  useUpdatePourEntry,
  useDeletePourEntry,
  useListProjects,
  getGetSupervisorReportQueryKey,
  getListPourEntriesQueryKey,
} from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';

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

interface WorkerWageSummary {
  craftsmanId: number;
  craftsmanName: string;
  totalDays: number;
  totalWage: number;
  pourCount: number;
}

export default function PourReportsScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { from: routeFrom, to: routeTo, apply: autoApply } = useLocalSearchParams<{
    from?: string;
    to?: string;
    apply?: string;
  }>();
  const initialFrom = typeof routeFrom === 'string' ? routeFrom : '';
  const initialTo = typeof routeTo === 'string' ? routeTo : '';

  // Draft filter values do not affect the report until the user applies them.
  const [draftProjectId, setDraftProjectId] = useState<number | undefined>(undefined);
  const [draftFrom, setDraftFrom] = useState(initialFrom);
  const [draftTo, setDraftTo] = useState(initialTo);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [hasAppliedFilters, setHasAppliedFilters] = useState(autoApply === '1');
  const [appliedFilters, setAppliedFilters] = useState<{
    projectId?: number;
    from?: string;
    to?: string;
  }>({
    ...(initialFrom ? { from: initialFrom } : {}),
    ...(initialTo ? { to: initialTo } : {}),
  });

  const params: Record<string, any> = {};
  if (appliedFilters.projectId) params.projectId = appliedFilters.projectId;
  if (appliedFilters.from) params.from = appliedFilters.from;
  if (appliedFilters.to) params.to = appliedFilters.to;

  const queryParams = Object.keys(params).length > 0 ? params : undefined;
  const { data: report, isLoading, refetch, isRefetching, error } = useGetSupervisorReport(
    queryParams,
    {
      query: {
        enabled: hasAppliedFilters,
        queryKey: getGetSupervisorReportQueryKey(queryParams),
      },
    },
  );
  const { data: projects } = useListProjects();
  const updateMutation = useUpdatePourEntry();
  const deleteMutation = useDeletePourEntry();
  const visibleReport = hasAppliedFilters ? report : undefined;
  const pourEntries = (visibleReport?.pourEntries ?? []) as PourEntryItem[];
  const workerWageSummary = useMemo(() => {
    const totals = new Map<number, WorkerWageSummary>();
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
  const totalWorkerWages = workerWageSummary.reduce((sum, worker) => sum + worker.totalWage, 0);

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

  const handleApplyFilters = () => {
    if (draftFrom && draftTo && draftFrom > draftTo) {
      setFilterError('تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مساويًا له');
      return;
    }

    setFilterError(null);
    setAppliedFilters({
      ...(draftProjectId ? { projectId: draftProjectId } : {}),
      ...(draftFrom ? { from: draftFrom } : {}),
      ...(draftTo ? { to: draftTo } : {}),
    });
    setHasAppliedFilters(true);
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

  if (hasAppliedFilters && isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {visibleReport && (
        <>
          {/* Summary */}
          <View style={[styles.summaryCard, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
            <View style={styles.summaryRow}>
              <View style={styles.summaryCol}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>إجمالي المنجز</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(visibleReport.totalWork || 0)}</Text>
              </View>
              <View style={styles.summaryCol}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
                <Text style={[styles.summaryValue, { color: '#10B981' }]}>{formatJOD(visibleReport.totalPaid || 0)}</Text>
              </View>
              <View style={styles.summaryCol}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
                <Text style={[styles.summaryValue, { color: visibleReport.remaining > 0 ? colors.accent : colors.mutedForeground }]}>
                  {formatJOD(visibleReport.remaining || 0)}
                </Text>
              </View>
            </View>
          </View>
        </>
      )}

      {/* Filters */}
      <View style={[styles.filterBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.filterHeader}>
          <Text style={[styles.filterTitle, { color: colors.foreground }]}>تصفية التقرير</Text>
          <Pressable
            testID="apply-report-filters"
            style={[styles.filterApplyButton, { backgroundColor: hasAppliedFilters && isRefetching ? colors.muted : colors.primary }]}
            onPress={handleApplyFilters}
            disabled={hasAppliedFilters && isRefetching}
          >
            {hasAppliedFilters && isRefetching ? (
              <ActivityIndicator size="small" color={colors.primaryForeground} />
            ) : (
              <Feather name="filter" size={16} color={colors.primaryForeground} />
            )}
            <Text style={[styles.filterApplyText, { color: colors.primaryForeground }]}>فلترة</Text>
          </Pressable>
        </View>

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
                  backgroundColor: draftProjectId === item.id ? colors.primary : colors.background,
                  borderColor: draftProjectId === item.id ? colors.primary : colors.border,
                },
              ]}
              onPress={() => setDraftProjectId(item.id as number | undefined)}
              testID={item.id != null ? `report-project-${item.id}` : 'report-project-all'}
            >
              <Text style={[
                styles.filterChipText,
                { color: draftProjectId === item.id ? colors.primaryForeground : colors.foreground },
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
              value={draftFrom}
              onSelect={setDraftFrom}
              placeholder="اختر تاريخ البداية"
              onClear={() => setDraftFrom('')}
              daysBack={3650}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
            <DayPickerDropdown
              value={draftTo}
              onSelect={setDraftTo}
              placeholder="اختر تاريخ النهاية"
              onClear={() => setDraftTo('')}
              daysBack={3650}
            />
          </View>
        </View>
        {filterError && (
          <Text style={[styles.errorText, { color: colors.destructive, marginTop: 10, marginBottom: 0 }]}>
            {filterError}
          </Text>
        )}
      </View>

      <Pressable
        testID="open-worker-wages"
        style={[styles.wageReportCard, { backgroundColor: colors.card, borderColor: colors.border }]}
        onPress={() => router.push('/(pour_supervisor)/wages')}
      >
        <View style={[styles.wageReportIcon, { backgroundColor: colors.primary + '15' }]}>
          <Feather name="users" size={18} color={colors.primary} />
        </View>
        <View style={styles.wageReportCopy}>
          <Text style={[styles.wageReportTitle, { color: colors.foreground }]}>مستحقات العمال</Text>
          <Text style={[styles.wageReportCaption, { color: colors.mutedForeground }]}>
            عرض أجور عمال الصب خلال فترة محددة
          </Text>
        </View>
        <Feather name="chevron-left" size={18} color={colors.mutedForeground} />
      </Pressable>

      <FlatList
        data={pourEntries}
        keyExtractor={(item) => `pe_${item.id}`}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={hasAppliedFilters ? (
          <View>
            <View style={[styles.workerReportCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.workerReportHeader}>
                <View style={[styles.wageReportIcon, { backgroundColor: colors.primary + '15' }]}>
                  <Feather name="users" size={18} color={colors.primary} />
                </View>
                <View style={styles.wageReportCopy}>
                  <Text style={[styles.wageReportTitle, { color: colors.foreground }]}>مستحقات العمال</Text>
                  <Text style={[styles.wageReportCaption, { color: colors.mutedForeground }]}>
                    أجور الصبات المعتمدة حسب الفلاتر المطبّقة، دون خصم الدفعات
                  </Text>
                </View>
              </View>
              <View style={[styles.workerReportTotal, { borderTopColor: colors.border }]}>
                <Text style={[styles.workerReportTotalLabel, { color: colors.mutedForeground }]}>الإجمالي</Text>
                <Text testID="filtered-worker-wages-total" style={[styles.workerReportTotalAmount, { color: colors.primary }]}>
                  {formatJOD(totalWorkerWages)}
                </Text>
              </View>
              {workerWageSummary.length > 0 ? (
                <View style={styles.workerReportList}>
                  {workerWageSummary.map((worker) => (
                    <View key={worker.craftsmanId} style={[styles.workerWageRow, styles.workerReportRow, { borderTopColor: colors.border }]}>
                      <View style={styles.workerReportWorker}>
                        <Text style={[styles.workerWageName, { color: colors.foreground }]}>{worker.craftsmanName}</Text>
                        <Text style={[styles.workerReportMeta, { color: colors.mutedForeground }]}>
                          {worker.totalDays.toLocaleString('en-US', { maximumFractionDigits: 2 })} يوم • {worker.pourCount} صبة
                        </Text>
                      </View>
                      <Text style={[styles.workerWageAmount, { color: colors.foreground }]}>{formatJOD(worker.totalWage)}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.workerReportEmpty, { color: colors.mutedForeground }]}>
                  لا توجد أجور عمال مسجلة في الصبات المعتمدة ضمن هذه الفلاتر
                </Text>
              )}
            </View>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الصبات المسجلة</Text>
              {appliedFilters.from && appliedFilters.from === appliedFilters.to && (
                <Text style={[styles.sectionDate, { color: colors.mutedForeground }]}>
                  {format(parseISO(appliedFilters.from), 'dd MMM yyyy', { locale: ar })}
                </Text>
              )}
            </View>
          </View>
        ) : null}
        onRefresh={() => {
          if (hasAppliedFilters) refetch();
        }}
        refreshing={hasAppliedFilters && isRefetching}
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
          !hasAppliedFilters ? (
            <View style={styles.emptyState}>
              <Feather name="filter" size={38} color={colors.mutedForeground} style={{ marginBottom: 12 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>اختر الفلاتر ثم اضغط «فلترة» لعرض التقرير</Text>
            </View>
          ) : error && !visibleReport ? (
            <View style={styles.emptyState}>
              <Feather name="alert-circle" size={38} color={colors.destructive} style={{ marginBottom: 12 }} />
              <Text style={[styles.emptyTitle, { color: colors.destructive }]}>
                {error instanceof Error ? error.message : 'تعذر تحميل التقرير. حاول مرة أخرى.'}
              </Text>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد صبات</Text>
            </View>
          )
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
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryCol: { alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 4 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  filterBar: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderBottomWidth: 1 },
  filterHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  filterTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  filterApplyButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minWidth: 100, height: 40, paddingHorizontal: 14, borderRadius: 10 },
  filterApplyText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  filterChip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16 },
  filterChipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  dateRangeRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'flex-end' },
  filterLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 4 },
  wageReportCard: { marginHorizontal: 16, marginTop: 12, padding: 14, borderWidth: 1, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  wageReportIcon: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  wageReportCopy: { flex: 1 },
  wageReportTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'left' },
  wageReportCaption: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2, textAlign: 'left' },
  workerReportCard: { marginBottom: 4, padding: 14, borderWidth: 1, borderRadius: 14 },
  workerReportHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  workerReportTotal: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, marginTop: 12, paddingTop: 10 },
  workerReportTotalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  workerReportTotalAmount: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  workerReportList: { marginTop: 4 },
  workerReportRow: { borderTopWidth: 1, paddingVertical: 7 },
  workerReportWorker: { flex: 1 },
  workerReportMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 1 },
  workerReportEmpty: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 8, textAlign: 'left' },
  sectionHeader: { paddingHorizontal: 4, paddingTop: 14, paddingBottom: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  sectionDate: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  listContent: { padding: 16, paddingBottom: 40 },
  transactionCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12, alignItems: 'flex-start' },
  iconContainer: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  transactionContent: { flex: 1 },
  transactionHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  transactionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  transactionAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  transactionSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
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
