import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, FlatList, TextInput, ActivityIndicator, Alert, Modal, Linking } from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useGetProjectSummary, useCreateCost, useUploadInvoicePhoto,
  useUpdateCost, useDeleteCost,
  useUpdateFormworkEntry, useDeleteFormworkEntry,
  useUpdatePourEntry, useDeletePourEntry,
  useExportReport, useListCraftsmen,
  FormworkEntry, PourEntry, CostEntry,
  ExportRequestReportType, ExportRequestFormat,
} from '@workspace/api-client-react';
import { useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { getGetProjectSummaryQueryKey } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');

// ─── helper: group entries by date ───────────────────────────────────
function groupByDate<T extends { date: string }>(items: T[]): { date: string; entries: T[] }[] {
  const map: Record<string, T[]> = {};
  for (const e of items) {
    if (!map[e.date]) map[e.date] = [];
    map[e.date].push(e);
  }
  return Object.entries(map)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, entries]) => ({ date, entries }));
}

// ─── Expandable daily row ─────────────────────────────────────────────
function DailyRow({
  date, total, children, colors,
}: { date: string; total: number; children: React.ReactNode; colors: any }) {
  const [open, setOpen] = useState(false);
  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  return (
    <View style={[dr.container, { borderColor: colors.border, backgroundColor: colors.card }]}>
      <Pressable style={dr.header} onPress={() => setOpen(v => !v)}>
        <Text style={[dr.date, { color: colors.foreground }]}>
          {format(new Date(date), 'EEEE dd MMM yyyy', { locale: ar })}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[dr.total, { color: colors.primary }]}>{formatJOD(total)}</Text>
          <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
        </View>
      </Pressable>
      {open && <View style={[dr.body, { borderTopColor: colors.border }]}>{children}</View>}
    </View>
  );
}

const dr = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 12, marginBottom: 10, overflow: 'hidden' },
  header:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14 },
  date:      { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  total:     { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  body:      { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingBottom: 10 },
});

// ─── Main screen ──────────────────────────────────────────────────────
export default function ManagerProjectDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const queryClient = useQueryClient();
  const projectId = Number(id);

  const { data: summary, isLoading, refetch } = useGetProjectSummary(projectId);
  const { data: allCraftsmen } = useListCraftsmen();
  const createCostMutation      = useCreateCost();
  const uploadPhotoMutation     = useUploadInvoicePhoto();
  const updateCostMutation      = useUpdateCost();
  const deleteCostMutation      = useDeleteCost();
  const updateFormworkMutation  = useUpdateFormworkEntry();
  const deleteFormworkMutation  = useDeleteFormworkEntry();
  const updatePourMutation      = useUpdatePourEntry();
  const deletePourMutation      = useDeletePourEntry();
  const exportMutation          = useExportReport();

  const [activeTab, setActiveTab] = useState<'overview' | 'costs' | 'formwork' | 'pour'>('overview');
  const [isAddCostMode, setIsAddCostMode] = useState(false);

  // Add cost form
  const [costAmount, setCostAmount]         = useState('');
  const [costDesc, setCostDesc]             = useState('');
  const [costCategory, setCostCategory]     = useState<'materials' | 'craftsman'>('materials');
  const [selectedCraftsmanId, setSelectedCraftsmanId] = useState<number | null>(null);
  const [invoiceImage, setInvoiceImage]     = useState<{ uri: string; base64: string; type: string } | null>(null);

  // Edit cost modal
  const [editingCost, setEditingCost]     = useState<CostEntry | null>(null);
  const [editCostAmount, setEditCostAmount] = useState('');
  const [editCostDesc, setEditCostDesc]   = useState('');

  // Entry detail modal (formwork / pour)
  const [detailEntry, setDetailEntry] = useState<{ type: 'formwork' | 'pour'; item: any } | null>(null);

  // Edit formwork entry modal
  const [editingFormwork, setEditingFormwork]   = useState<FormworkEntry | null>(null);
  const [editFormworkDays, setEditFormworkDays]   = useState('');
  const [editFormworkWage, setEditFormworkWage]   = useState('');
  const [editFormworkExtra, setEditFormworkExtra] = useState('');
  const [editFormworkNotes, setEditFormworkNotes] = useState('');

  // Edit pour entry modal
  const [editingPour, setEditingPour]         = useState<PourEntry | null>(null);
  const [editPourNumDays, setEditPourNumDays]   = useState('');
  const [editPourNumWorkers, setEditPourNumWorkers] = useState('');
  const [editPourCost, setEditPourCost]         = useState('');
  const [editPourDesc, setEditPourDesc]         = useState('');

  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(projectId) });

  // Other craftsmen (not طوبار or صب)
  const otherCraftsmen = useMemo(
    () => (allCraftsmen ?? []).filter(c => c.category !== 'طوبار' && c.category !== 'صب'),
    [allCraftsmen]
  );

  // Grouped entries
  const formworkGroups = useMemo(() => groupByDate(summary?.formworkEntries ?? []), [summary?.formworkEntries]);
  const pourGroups     = useMemo(() => groupByDate(summary?.pourEntries ?? []),     [summary?.pourEntries]);

  // ── Export ──────────────────────────────────────────────────────────
  const handleExport = (fmt: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'project' as ExportRequestReportType, format: fmt, projectId } },
      { onSuccess: (res) => Linking.openURL(res.url) }
    );
  };

  // ── Pick image ──────────────────────────────────────────────────────
  const handlePickImage = async () => {
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true, quality: 0.7, base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setInvoiceImage({ uri: result.assets[0].uri, base64: result.assets[0].base64, type: 'image/jpeg' });
    }
  };

  // ── Add cost ────────────────────────────────────────────────────────
  const handleAddCost = async () => {
    if (!costAmount || !costDesc.trim()) return;
    let photoUrl: string | undefined;
    if (invoiceImage) {
      try {
        const res = await uploadPhotoMutation.mutateAsync({ data: { imageBase64: invoiceImage.base64, mimeType: invoiceImage.type } });
        photoUrl = res.url;
      } catch { return; }
    }
    const desc = costCategory === 'craftsman' && selectedCraftsmanId
      ? `${otherCraftsmen.find(c => c.id === selectedCraftsmanId)?.name ?? ''} — ${costDesc.trim()}`
      : costDesc.trim();

    createCostMutation.mutate(
      { data: { projectId, amount: parseFloat(costAmount), description: desc, category: costCategory === 'craftsman' ? 'other_craftsman' : 'materials', date: todayDateOnly(), invoicePhotoUrl: photoUrl } },
      { onSuccess: () => { setIsAddCostMode(false); setCostAmount(''); setCostDesc(''); setInvoiceImage(null); setSelectedCraftsmanId(null); invalidate(); } }
    );
  };

  // ── Edit cost ───────────────────────────────────────────────────────
  const openEditCost = (cost: CostEntry) => { setEditingCost(cost); setEditCostAmount(cost.amount.toString()); setEditCostDesc(cost.description); };
  const handleSaveCost = () => {
    if (!editingCost) return;
    updateCostMutation.mutate(
      { id: editingCost.id, data: { amount: parseFloat(editCostAmount), description: editCostDesc.trim() } },
      { onSuccess: () => { setEditingCost(null); invalidate(); } }
    );
  };
  const handleDeleteCost = (cost: CostEntry) => {
    Alert.alert('حذف المصروف', `هل أنت متأكد من حذف "${cost.description}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => deleteCostMutation.mutate({ id: cost.id }, { onSuccess: invalidate }) },
    ]);
  };

  // ── Formwork edit/delete ────────────────────────────────────────────
  const openEditFormwork = (e: FormworkEntry) => {
    setEditingFormwork(e);
    setEditFormworkDays(e.days.toString());
    setEditFormworkWage(e.dailyWage.toString());
    setEditFormworkExtra(e.extraAmount.toString());
    setEditFormworkNotes(e.notes || '');
  };
  const handleSaveFormwork = () => {
    if (!editingFormwork) return;
    updateFormworkMutation.mutate(
      { id: editingFormwork.id, data: { days: parseFloat(editFormworkDays), dailyWage: parseFloat(editFormworkWage), extraAmount: parseFloat(editFormworkExtra) || 0, notes: editFormworkNotes.trim() || undefined } },
      { onSuccess: () => { setEditingFormwork(null); invalidate(); } }
    );
  };
  const handleDeleteFormwork = (e: FormworkEntry) => {
    Alert.alert('حذف يومية طوبار', `هل أنت متأكد من حذف يومية ${e.craftsmanName}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => deleteFormworkMutation.mutate({ id: e.id }, { onSuccess: invalidate }) },
    ]);
  };

  // ── Pour edit/delete ────────────────────────────────────────────────
  const openEditPour = (e: PourEntry) => {
    setEditingPour(e);
    setEditPourNumDays(e.numDays.toString());
    setEditPourNumWorkers(e.numWorkers.toString());
    setEditPourCost(e.cost.toString());
    setEditPourDesc(e.description);
  };
  const handleSavePour = () => {
    if (!editingPour) return;
    updatePourMutation.mutate(
      { id: editingPour.id, data: { numDays: parseFloat(editPourNumDays), numWorkers: parseFloat(editPourNumWorkers), cost: parseFloat(editPourCost), description: editPourDesc.trim() } },
      { onSuccess: () => { setEditingPour(null); invalidate(); } }
    );
  };
  const handleDeletePour = (e: PourEntry) => {
    Alert.alert('حذف يومية صب', `هل أنت متأكد من حذف "${e.description}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => deletePourMutation.mutate({ id: e.id }, { onSuccess: invalidate }) },
    ]);
  };

  if (isLoading || !summary) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.projectTitle, { color: colors.foreground }]}>{summary.project.name}</Text>
          <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{summary.project.location || 'لا يوجد موقع'}</Text>
        </View>
        {/* Export buttons */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable style={[styles.exportBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="file-text" size={14} color={colors.primary} />
            <Text style={[styles.exportBtnText, { color: colors.primary }]}>PDF</Text>
          </Pressable>
          <Pressable style={[styles.exportBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="grid" size={14} color={colors.primary} />
            <Text style={[styles.exportBtnText, { color: colors.primary }]}>Excel</Text>
          </Pressable>
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          {[
            { id: 'overview', label: 'نظرة عامة' },
            { id: 'costs',    label: 'المصاريف والفواتير' },
            { id: 'formwork', label: 'الطوبار' },
            { id: 'pour',     label: 'الصب' },
          ].map(tab => (
            <Pressable key={tab.id}
              style={[styles.tab, activeTab === tab.id && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
              onPress={() => { setActiveTab(tab.id as any); setIsAddCostMode(false); }}>
              <Text style={[styles.tabText, { color: activeTab === tab.id ? colors.primary : colors.mutedForeground }]}>{tab.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {isAddCostMode ? (
        /* ── Add cost form ── */
        <KeyboardAwareScrollViewCompat style={{ flex: 1 }} contentContainerStyle={styles.addCostContainer}>
          <Text style={[styles.addCostTitle, { color: colors.foreground }]}>إضافة مصروف / فاتورة</Text>

          {/* نوع المصروف */}
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>نوع المصروف</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[{ id: 'materials', label: 'مواد / مشتريات' }, { id: 'craftsman', label: 'أجرة صنايعي' }].map(opt => (
                <Pressable key={opt.id}
                  style={[styles.chip, { flex: 1, backgroundColor: costCategory === opt.id ? colors.primary : colors.card, borderColor: costCategory === opt.id ? colors.primary : colors.border }]}
                  onPress={() => { setCostCategory(opt.id as any); setSelectedCraftsmanId(null); }}>
                  <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 14, color: costCategory === opt.id ? colors.primaryForeground : colors.foreground, textAlign: 'center' }}>{opt.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Craftsman picker */}
          {costCategory === 'craftsman' && (
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>الصنايعي</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {otherCraftsmen.map(c => (
                    <Pressable key={c.id}
                      style={[styles.craftsmanChip, { backgroundColor: selectedCraftsmanId === c.id ? colors.primary : colors.card, borderColor: selectedCraftsmanId === c.id ? colors.primary : colors.border }]}
                      onPress={() => setSelectedCraftsmanId(c.id)}>
                      <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 13, color: selectedCraftsmanId === c.id ? colors.primaryForeground : colors.foreground }}>{c.name}</Text>
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: selectedCraftsmanId === c.id ? colors.primaryForeground + 'CC' : colors.mutedForeground }}>{c.category}</Text>
                    </Pressable>
                  ))}
                  {otherCraftsmen.length === 0 && (
                    <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, fontSize: 13 }}>لا يوجد صنايعية آخرون. أضفهم أولاً من شاشة الصنايعية.</Text>
                  )}
                </View>
              </ScrollView>
            </View>
          )}

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
            <TextInput style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={costAmount} onChangeText={setCostAmount} keyboardType="decimal-pad" textAlign="right" />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>الوصف / الملاحظة</Text>
            <TextInput style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={costDesc} onChangeText={setCostDesc} textAlign="right" />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>صورة الفاتورة</Text>
            <Pressable style={[styles.photoButton, { backgroundColor: colors.secondary, borderColor: colors.border }]} onPress={handlePickImage}>
              <Feather name={invoiceImage ? 'check-circle' : 'camera'} size={24} color={invoiceImage ? colors.primary : colors.mutedForeground} />
              <Text style={{ fontFamily: 'Cairo_600SemiBold', color: invoiceImage ? colors.primary : colors.mutedForeground, marginTop: 8 }}>
                {invoiceImage ? 'تم التقاط الصورة (اضغط للتغيير)' : 'التقاط صورة الفاتورة'}
              </Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
            <Pressable style={[styles.btn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, flex: 1 }]} onPress={() => setIsAddCostMode(false)}>
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.foreground }}>إلغاء</Text>
            </Pressable>
            <Pressable style={[styles.btn, { backgroundColor: colors.primary, flex: 2 }]} onPress={handleAddCost}
              disabled={createCostMutation.isPending || uploadPhotoMutation.isPending}>
              {createCostMutation.isPending || uploadPhotoMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>}
            </Pressable>
          </View>
        </KeyboardAwareScrollViewCompat>
      ) : (
        <ScrollView style={styles.content}>
          {/* ── Overview ── */}
          {activeTab === 'overview' && (
            <View style={styles.overviewGrid}>
              {[
                { label: 'إجمالي التكاليف', value: summary.totalCosts, color: colors.primary },
                { label: 'مصاريف الطوبار',  value: summary.totalFormwork, color: colors.foreground },
                { label: 'مصاريف الصب',     value: summary.totalPours,    color: colors.foreground },
                { label: 'المواد والمشتريات', value: summary.totalMaterials, color: colors.foreground },
              ].map(card => (
                <View key={card.label} style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>{card.label}</Text>
                  <Text style={[styles.summaryValue, { color: card.color }]}>{formatJOD(card.value)}</Text>
                </View>
              ))}
            </View>
          )}

          {/* ── Costs ── */}
          {activeTab === 'costs' && (
            <View style={{ paddingBottom: 80 }}>
              <Pressable style={[styles.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]} onPress={() => setIsAddCostMode(true)}>
                <Feather name="plus-circle" size={20} color={colors.primary} />
                <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>إضافة مصروف / أجرة صنايعي</Text>
              </Pressable>
              {summary.costs.map(cost => (
                <View key={cost.id} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.listItemHeader}>
                    <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{cost.description}</Text>
                    <Text style={[styles.listItemAmount, { color: colors.primary }]}>{formatJOD(cost.amount)}</Text>
                  </View>
                  <View style={styles.listItemFooter}>
                    <Text style={[styles.listItemDate, { color: colors.mutedForeground }]}>
                      {format(new Date(cost.date), 'dd MMM yyyy', { locale: ar })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                      {cost.invoicePhotoUrl && <Feather name="image" size={14} color={colors.accent} />}
                      <Pressable onPress={() => openEditCost(cost)} style={[styles.actionBtn, { backgroundColor: colors.accent + '1A' }]}>
                        <Feather name="edit-2" size={14} color={colors.accent} />
                      </Pressable>
                      <Pressable onPress={() => handleDeleteCost(cost)} style={[styles.actionBtn, { backgroundColor: colors.destructive + '1A' }]}>
                        <Feather name="trash-2" size={14} color={colors.destructive} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              ))}
              {summary.costs.length === 0 && (
                <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingVertical: 32 }}>لا يوجد مصاريف</Text>
              )}
            </View>
          )}

          {/* ── Formwork (grouped by date) ── */}
          {activeTab === 'formwork' && (
            <View style={{ paddingBottom: 80 }}>
              {formworkGroups.length === 0 && (
                <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingVertical: 32 }}>لا يوجد يوميات طوبار</Text>
              )}
              {formworkGroups.map(({ date, entries }) => {
                const dayTotal = entries.reduce((s, e) => s + e.days * e.dailyWage + e.extraAmount, 0);
                return (
                  <DailyRow key={date} date={date} total={dayTotal} colors={colors}>
                    {entries.map(entry => (
                      <View key={entry.id} style={{ paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                          <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 14, color: colors.foreground }}>{entry.craftsmanName}</Text>
                          <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 14, color: colors.foreground }}>{formatJOD(entry.days * entry.dailyWage + entry.extraAmount)}</Text>
                        </View>
                        <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                          {entry.days} أيام × {entry.dailyWage} د.أ
                          {entry.extraAmount > 0 ? ` + إضافي ${entry.extraAmount} د.أ` : ''}
                        </Text>
                        {entry.notes && (
                          <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>{entry.notes}</Text>
                        )}
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                          <Pressable onPress={() => openEditFormwork(entry)} style={[styles.actionBtn, { backgroundColor: colors.accent + '1A' }]}>
                            <Feather name="edit-2" size={13} color={colors.accent} />
                          </Pressable>
                          <Pressable onPress={() => handleDeleteFormwork(entry)} style={[styles.actionBtn, { backgroundColor: colors.destructive + '1A' }]}>
                            <Feather name="trash-2" size={13} color={colors.destructive} />
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </DailyRow>
                );
              })}
            </View>
          )}

          {/* ── Pour (grouped by date) ── */}
          {activeTab === 'pour' && (
            <View style={{ paddingBottom: 80 }}>
              {pourGroups.length === 0 && (
                <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingVertical: 32 }}>لا يوجد يوميات صب</Text>
              )}
              {pourGroups.map(({ date, entries }) => {
                const dayTotal = entries.reduce((s, e) => s + e.cost, 0);
                return (
                  <DailyRow key={date} date={date} total={dayTotal} colors={colors}>
                    {entries.map(entry => (
                      <View key={entry.id} style={{ paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                          <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 14, color: colors.foreground, flex: 1, marginLeft: 8 }}>{entry.description}</Text>
                          <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 14, color: colors.foreground }}>{formatJOD(entry.cost)}</Text>
                        </View>
                        <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                          عمال: {entry.numWorkers} • أيام: {entry.numDays}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                          <Pressable onPress={() => openEditPour(entry)} style={[styles.actionBtn, { backgroundColor: colors.accent + '1A' }]}>
                            <Feather name="edit-2" size={13} color={colors.accent} />
                          </Pressable>
                          <Pressable onPress={() => handleDeletePour(entry)} style={[styles.actionBtn, { backgroundColor: colors.destructive + '1A' }]}>
                            <Feather name="trash-2" size={13} color={colors.destructive} />
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </DailyRow>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      {/* ── Edit Cost Modal ── */}
      <Modal visible={editingCost !== null} animationType="fade" transparent onRequestClose={() => setEditingCost(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.editModal, { backgroundColor: colors.card }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.foreground }]}>تعديل المصروف</Text>
              <Pressable onPress={() => setEditingCost(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
              <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editCostAmount} onChangeText={setEditCostAmount} keyboardType="decimal-pad" textAlign="right" />
            </View>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>الوصف</Text>
              <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editCostDesc} onChangeText={setEditCostDesc} textAlign="right" />
            </View>
            <Pressable style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleSaveCost} disabled={updateCostMutation.isPending}>
              {updateCostMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Edit Formwork Modal ── */}
      <Modal visible={editingFormwork !== null} animationType="fade" transparent onRequestClose={() => setEditingFormwork(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.editModal, { backgroundColor: colors.card }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.foreground }]}>تعديل يومية طوبار</Text>
              <Pressable onPress={() => setEditingFormwork(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            {editingFormwork && <Text style={{ fontFamily: 'Cairo_600SemiBold', color: colors.mutedForeground, marginBottom: 12 }}>{editingFormwork.craftsmanName}</Text>}
            {[
              { label: 'عدد الأيام', value: editFormworkDays, set: setEditFormworkDays },
              { label: 'اليومية (د.أ)', value: editFormworkWage, set: setEditFormworkWage },
              { label: 'مبلغ إضافي (د.أ)', value: editFormworkExtra, set: setEditFormworkExtra },
            ].map(f => (
              <View key={f.label} style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.foreground }]}>{f.label}</Text>
                <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={f.value} onChangeText={f.set} keyboardType="decimal-pad" textAlign="right" />
              </View>
            ))}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
              <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editFormworkNotes} onChangeText={setEditFormworkNotes} textAlign="right" />
            </View>
            <Pressable style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleSaveFormwork} disabled={updateFormworkMutation.isPending}>
              {updateFormworkMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Edit Pour Modal ── */}
      <Modal visible={editingPour !== null} animationType="fade" transparent onRequestClose={() => setEditingPour(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.editModal, { backgroundColor: colors.card }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.foreground }]}>تعديل يومية صب</Text>
              <Pressable onPress={() => setEditingPour(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>الوصف</Text>
              <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editPourDesc} onChangeText={setEditPourDesc} textAlign="right" />
            </View>
            {[
              { label: 'عدد الأيام', value: editPourNumDays, set: setEditPourNumDays },
              { label: 'عدد العمال', value: editPourNumWorkers, set: setEditPourNumWorkers },
              { label: 'التكلفة (د.أ)', value: editPourCost, set: setEditPourCost },
            ].map(f => (
              <View key={f.label} style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.foreground }]}>{f.label}</Text>
                <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={f.value} onChangeText={f.set} keyboardType="decimal-pad" textAlign="right" />
              </View>
            ))}
            <Pressable style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleSavePour} disabled={updatePourMutation.isPending}>
              {updatePourMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 16, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center' },
  projectTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20, marginBottom: 2 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  exportBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderRadius: 8 },
  exportBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  tabsContainer: { borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  tabsScroll: { paddingHorizontal: 16 },
  tab: { paddingVertical: 14, paddingHorizontal: 12, marginRight: 8 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 15 },
  content: { flex: 1, padding: 16 },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  summaryCard: { width: '48%', padding: 16, borderRadius: 12, borderWidth: 1 },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 8 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  listItem: { padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  listItemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, marginRight: 8 },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  listItemFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  listItemDate: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  actionBtn: { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  addCostContainer: { padding: 16 },
  addCostTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20, marginBottom: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  chip: { borderWidth: 1, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
  craftsmanChip: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, alignItems: 'center', minWidth: 80 },
  photoButton: { borderWidth: 1, borderRadius: 8, height: 100, justifyContent: 'center', alignItems: 'center', borderStyle: 'dashed' },
  btn: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  modalOverlay: { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  editModal: { width: '100%', maxWidth: 480, borderRadius: 16, padding: 20 },
  editModalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  editModalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
});
