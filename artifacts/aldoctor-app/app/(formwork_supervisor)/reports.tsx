import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, FlatList, RefreshControl, ActivityIndicator, Pressable, Linking, Modal, TextInput, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import {
  useGetSupervisorReport,
  useExportReport,
  useUpdateFormworkEntry,
  useDeleteFormworkEntry,
  useListProjects,
  ExportRequestReportType,
  ExportRequestFormat,
  getGetSupervisorReportQueryKey,
  getListFormworkEntriesQueryKey,
} from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';

interface FormworkEntryItem {
  id: number;
  craftsmanId: number;
  craftsmanName: string;
  projectId: number;
  projectName: string;
  date: string;
  days: number;
  dailyWage: number;
  extraAmount: number;
  notes?: string;
  status: string;
}

export default function FormworkReportsScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();

  // Filters
  const [filterProjectId, setFilterProjectId] = useState<number | undefined>(undefined);
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');

  const params: Record<string, any> = { workType: 'formwork' };
  if (filterProjectId) params.projectId = filterProjectId;
  if (filterFrom) params.from = filterFrom;
  if (filterTo) params.to = filterTo;

  const { data: report, isLoading, refetch, isRefetching } = useGetSupervisorReport(
    Object.keys(params).length > 0 ? params : undefined
  );
  const { data: projects } = useListProjects();
  const exportMutation = useExportReport();
  const updateMutation = useUpdateFormworkEntry();
  const deleteMutation = useDeleteFormworkEntry();

  const [activeTab, setActiveTab] = useState<'entries' | 'workers'>('workers');

  // Edit modal state
  const [editModalVisible, setEditModalVisible] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FormworkEntryItem | null>(null);
  const [editDailyWage, setEditDailyWage] = useState('');
  const [editExtraAmount, setEditExtraAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'supervisor' as ExportRequestReportType, format: formatType, workType: 'formwork' } },
      {
        onSuccess: (res) => {
          Linking.openURL(res.url);
        },
      }
    );
  };

  const openEditModal = (item: FormworkEntryItem) => {
    setEditingEntry(item);
    setEditDailyWage(String(item.dailyWage));
    setEditExtraAmount(String(item.extraAmount));
    setEditNotes(item.notes || '');
    setEditError(null);
    setEditModalVisible(true);
  };

  const handleSaveEdit = () => {
    setEditError(null);
    if (!editingEntry) return;
    if (!editDailyWage || isNaN(parseFloat(editDailyWage))) {
      setEditError('الرجاء إدخال يومية صحيحة');
      return;
    }
    updateMutation.mutate(
      {
        id: editingEntry.id,
        data: {
          dailyWage: parseFloat(editDailyWage),
          extraAmount: editExtraAmount ? parseFloat(editExtraAmount) : 0,
          notes: editNotes.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          setEditModalVisible(false);
          queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
          queryClient.invalidateQueries({ queryKey: getListFormworkEntriesQueryKey() });
        },
        onError: (err: any) => setEditError(err?.message || 'فشل التعديل'),
      }
    );
  };

  const handleDelete = (item: FormworkEntryItem) => {
    Alert.alert('حذف اليومية', 'هل أنت متأكد من حذف هذه اليومية؟', [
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
                queryClient.invalidateQueries({ queryKey: getListFormworkEntriesQueryKey() });
              },
              onError: () => Alert.alert('خطأ', 'تعذر حذف اليومية'),
            }
          );
        },
      },
    ]);
  };

  const formworkEntries = report?.formworkEntries ?? [];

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
      contentContainerStyle={styles.scrollContent}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={refetch}
          colors={[colors.primary]}
        />
      }
    >
      {/* Summary + Export */}
      <View style={[styles.summaryCard, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        {/* Main totals row */}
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

        {/* Breakdown row: entries vs supervisor costs */}
        <View style={[styles.breakdownRow, { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth }]}>
          <View style={styles.breakdownCol}>
            <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>اليوميات</Text>
            <Text style={[styles.breakdownValue, { color: colors.foreground }]}>{formatJOD((report as any)?.totalEntries || 0)}</Text>
          </View>
          <View style={[styles.breakdownDivider, { backgroundColor: colors.border }]} />
          <View style={styles.breakdownCol}>
            <Text style={[styles.breakdownLabel, { color: colors.mutedForeground }]}>مصاريف المشرف</Text>
            <Text style={[styles.breakdownValue, { color: colors.accent }]}>{formatJOD((report as any)?.totalCosts || 0)}</Text>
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
        {/* Project filter chips */}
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

        {/* Date range */}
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

      {/* Tabs */}
      <View style={styles.tabsRow}>
        {[
          { id: 'workers', label: 'حسب الصنايعي/العامل' },
          { id: 'entries', label: 'اليوميات' },
        ].map(tab => (
          <Pressable
            key={tab.id}
            style={[
              styles.tab,
              {
                backgroundColor: activeTab === tab.id ? colors.primary : colors.card,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setActiveTab(tab.id as any)}
          >
            <Text style={[
              styles.tabText,
              { color: activeTab === tab.id ? colors.primaryForeground : colors.foreground },
            ]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {activeTab === 'workers' && (
        <View style={styles.listContent}>
          {(report?.workerTotals?.length ?? 0) > 0 ? report?.workerTotals?.map((item) => (
            <View key={`w_${item.craftsmanId}`} style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
                <Feather name="user" size={20} color={colors.primary} />
              </View>
              <View style={styles.transactionContent}>
                <View style={styles.transactionHeader}>
                  <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{item.craftsmanName}</Text>
                  <Text style={[styles.transactionAmount, { color: colors.foreground }]}>
                    {formatJOD(item.totalAmount)}
                  </Text>
                </View>
                <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]}>
                  إجمالي الأيام المنجزة: {item.totalDays}
                </Text>
              </View>
            </View>
          )) : (
            <View style={styles.emptyState}>
              <Feather name="users" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد عمال</Text>
            </View>
          )}
        </View>
      )}

      {activeTab === 'entries' && (
        <View style={styles.listContent}>
          {formworkEntries.length > 0 ? formworkEntries.map((item) => {
            const entry = item as FormworkEntryItem;
            return (
            <View key={`e_${entry.id}`} style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
                <Feather name="clock" size={20} color={colors.primary} />
              </View>
              <View style={styles.transactionContent}>
                <View style={styles.transactionHeader}>
                  <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
                  <Text style={[styles.transactionAmount, { color: colors.foreground }]}>
                    {formatJOD(entry.days * entry.dailyWage + entry.extraAmount)}
                  </Text>
                </View>
                <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]}>
                  {format(new Date(entry.date), 'dd MMM yyyy', { locale: ar })} • {entry.projectName}
                </Text>
                <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                  <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>{entry.days} أيام</Text>
                  <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>يومية: {entry.dailyWage}</Text>
                  {entry.extraAmount > 0 && <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.accent }}>إضافي: {entry.extraAmount}</Text>}
                </View>
                <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                  <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 11, color: entry.status === 'submitted' ? '#10B981' : colors.mutedForeground, backgroundColor: entry.status === 'submitted' ? '#10B9811A' : colors.muted, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
                    {entry.status === 'submitted' ? 'معتمد' : 'مسودة'}
                  </Text>
                </View>

                {/* Edit / Delete buttons */}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}
                    onPress={() => openEditModal(entry)}
                  >
                    <Feather name="edit-2" size={13} color={colors.primary} />
                    <Text style={[styles.actionBtnText, { color: colors.primary }]}>تعديل</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: colors.destructive + '15', borderColor: colors.destructive + '40' }]}
                    onPress={() => handleDelete(entry)}
                  >
                    <Feather name="trash-2" size={13} color={colors.destructive} />
                    <Text style={[styles.actionBtnText, { color: colors.destructive }]}>حذف</Text>
                  </Pressable>
                </View>
              </View>
            </View>
            );
          }) : (
            <View style={styles.emptyState}>
              <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد يوميات</Text>
            </View>
          )}
        </View>
      )}

      {/* Edit Modal */}
      <Modal
        visible={editModalVisible}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={() => setEditModalVisible(false)}
      >
        <View style={{ flex: 1, backgroundColor: colors.background, padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل اليومية</Text>
            <Pressable onPress={() => setEditModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          {editingEntry && (
            <Text style={[styles.modalSubtitle, { color: colors.mutedForeground }]}>
              {editingEntry.craftsmanName} • {format(new Date(editingEntry.date), 'dd MMM yyyy', { locale: ar })}
            </Text>
          )}

          <View style={{ marginBottom: 16, marginTop: 16 }}>
            <Text style={[styles.label, { color: colors.foreground }]}>اليومية (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editDailyWage}
              onChangeText={setEditDailyWage}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={{ marginBottom: 16 }}>
            <Text style={[styles.label, { color: colors.foreground }]}>مبلغ إضافي (د.أ)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editExtraAmount}
              onChangeText={setEditExtraAmount}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          <View style={{ marginBottom: 16 }}>
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editNotes}
              onChangeText={setEditNotes}
              placeholder="ملاحظات..."
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  scrollContent: { paddingBottom: 40 },
  summaryCard: { padding: 20, borderBottomWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 16 },
  summaryCol: { alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 4 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingTop: 12, marginBottom: 16 },
  breakdownCol: { alignItems: 'center' },
  breakdownLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 2 },
  breakdownValue: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  breakdownDivider: { width: 1, height: 32 },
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
  tabsRow: { flexDirection: 'row', padding: 16, gap: 12 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderRadius: 20 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  listContent: { padding: 16, paddingBottom: 40 },
  transactionCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12, alignItems: 'flex-start' },
  iconContainer: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  transactionContent: { flex: 1 },
  transactionHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  transactionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  transactionAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  transactionSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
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
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 12, color: 'red' },
});
