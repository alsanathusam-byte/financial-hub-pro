/**
 * شاشة تعديل يوم كامل — تُفتح عند الضغط على بطاقة يوم من آخر اليوميات
 * تعرض جميع عمال ذلك اليوم بحقول قابلة للتعديل،
 * وتسمح بتغيير التاريخ / حذف عامل / إضافة عمال جدد.
 */
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput,
  ActivityIndicator, Alert, ScrollView,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { ProjectPickerDropdown } from '@/components/ProjectPickerDropdown';
import {
  useGetSupervisorReport,
  useListCraftsmen,
  useListProjects,
  updateFormworkEntry,
  deleteFormworkEntry,
  createFormworkEntry,
  getGetSupervisorReportQueryKey,
  FormworkEntry,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

const formatJOD = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

interface EntryEdit {
  wage: string;
  extra: string;
  notes: string;
  projectId: number;
}

interface NewWorker {
  craftsmanId: number;
  dailyWage: string;
  extraAmount: string;
  notes: string;
}

export default function EditDayScreen() {
  const { date: initialDate } = useLocalSearchParams<{ date: string }>();
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: report, isLoading } = useGetSupervisorReport();
  const { data: allCraftsmen } = useListCraftsmen();
  const { data: projects } = useListProjects();

  // ── Date (shared for all entries + new ones) ──────────────
  const [date, setDate] = useState(initialDate ?? '');

  // ── Existing entries state ─────────────────────────────────
  const [entryEdits, setEntryEdits] = useState<Record<number, EntryEdit>>({});
  const [deletedIds, setDeletedIds] = useState<Set<number>>(new Set());

  // ── New workers section ────────────────────────────────────
  const [newProjectId, setNewProjectId] = useState<number | null>(null);
  const [newSelected, setNewSelected] = useState<Record<number, NewWorker>>({});

  // ── Saving / error ─────────────────────────────────────────
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filter entries for this day
  const dayEntries: FormworkEntry[] = useMemo(
    () => (report?.formworkEntries ?? []).filter(e => e.date === initialDate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [report?.formworkEntries, initialDate],
  );

  // Init edits once entries load
  const initKey = dayEntries.map(e => e.id).join(',');
  useEffect(() => {
    if (dayEntries.length === 0) return;
    setEntryEdits(prev => {
      const next: Record<number, EntryEdit> = {};
      for (const e of dayEntries) {
        // keep any already-edited values
        next[e.id] = prev[e.id] ?? {
          wage:      e.dailyWage.toString(),
          extra:     (e.extraAmount ?? 0).toString(),
          notes:     e.notes ?? '',
          projectId: e.projectId,
        };
      }
      return next;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initKey]);

  const updateEdit = (id: number, field: keyof EntryEdit, value: string | number) =>
    setEntryEdits(prev => ({ ...prev, [id]: { ...prev[id]!, [field]: value } }));

  const markDeleted = (entry: FormworkEntry) => {
    Alert.alert('حذف عامل', `هل تريد حذف يومية "${entry.craftsmanName}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => setDeletedIds(prev => new Set(prev).add(entry.id)) },
    ]);
  };

  const undelete = (id: number) =>
    setDeletedIds(prev => { const s = new Set(prev); s.delete(id); return s; });

  // Craftsmen available for adding (exclude existing unless deleted)
  const existingIds = useMemo(
    () => new Set(dayEntries.filter(e => !deletedIds.has(e.id)).map(e => e.craftsmanId)),
    [dayEntries, deletedIds],
  );

  const availableCraftsmen = useMemo(
    () => (allCraftsmen ?? []).filter(
      c => (c.category === 'طوبار' || c.category === 'عامل') &&
        c.active !== false &&
        !existingIds.has(c.id),
    ),
    [allCraftsmen, existingIds],
  );

  const toggleNew = (id: number) => {
    setNewSelected(prev => {
      if (prev[id]) { const n = { ...prev }; delete n[id]; return n; }
      const craftsman = allCraftsmen?.find(c => c.id === id);
      return {
        ...prev,
        [id]: {
          craftsmanId: id,
          dailyWage:   craftsman?.defaultDailyWage != null ? craftsman.defaultDailyWage.toString() : '',
          extraAmount: '',
          notes:       '',
        },
      };
    });
  };

  const updateNew = (id: number, field: keyof NewWorker, value: string) =>
    setNewSelected(prev => ({ ...prev, [id]: { ...prev[id]!, [field]: value } }));

  // ── Grand total ────────────────────────────────────────────
  const existingTotal = dayEntries
    .filter(e => !deletedIds.has(e.id))
    .reduce((s, e) => {
      const ed = entryEdits[e.id];
      return s + (ed ? parseFloat(ed.wage || '0') + parseFloat(ed.extra || '0') : e.dailyWage + e.extraAmount);
    }, 0);

  const newTotal = Object.values(newSelected).reduce(
    (s, w) => s + parseFloat(w.dailyWage || '0') + parseFloat(w.extraAmount || '0'), 0,
  );

  // ── Save ──────────────────────────────────────────────────
  const handleSave = async () => {
    setError(null);

    // Validate new workers
    if (Object.keys(newSelected).length > 0 && !newProjectId) {
      setError('الرجاء اختيار مشروع للعمال الجدد'); return;
    }
    for (const w of Object.values(newSelected)) {
      const wage = parseFloat(w.dailyWage);
      if (isNaN(wage) || wage <= 0) { setError('يومية غير صحيحة لأحد العمال الجدد'); return; }
    }

    setSaving(true);
    try {
      // 1. Update existing (non-deleted) entries
      const keepEntries = dayEntries.filter(e => !deletedIds.has(e.id));
      await Promise.all(keepEntries.map(e => {
        const ed = entryEdits[e.id];
        if (!ed) return Promise.resolve();
        const wage  = parseFloat(ed.wage);
        const extra = parseFloat(ed.extra || '0');
        if (isNaN(wage) || wage <= 0) throw new Error(`يومية غير صحيحة للعامل ${e.craftsmanName}`);
        return updateFormworkEntry(e.id, {
          date,
          projectId:   ed.projectId,
          dailyWage:   wage,
          extraAmount: extra,
          notes:       ed.notes.trim() || undefined,
        });
      }));

      // 2. Delete marked entries
      await Promise.all(Array.from(deletedIds).map(id => deleteFormworkEntry(id)));

      // 3. Create new entries
      await Promise.all(Object.values(newSelected).map(w =>
        createFormworkEntry({
          date,
          projectId:   newProjectId!,
          craftsmanId: w.craftsmanId,
          days:        1,
          dailyWage:   parseFloat(w.dailyWage),
          extraAmount: parseFloat(w.extraAmount || '0'),
          notes:       w.notes.trim() || undefined,
          status:      'submitted',
        }),
      ));

      queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
      router.back();
    } catch (e: any) {
      setError(e?.message || 'فشل الحفظ — حاول مجدداً');
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const keepEntries = dayEntries.filter(e => !deletedIds.has(e.id));
  const hasNew      = Object.keys(newSelected).length > 0;

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      bottomOffset={20}
    >
      {/* ── Title / date ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[s.sectionHeader, { marginBottom: 14 }]}>
          <Feather name="calendar" size={18} color={colors.primary} />
          <Text style={[s.sectionTitle, { color: colors.foreground }]}>
            {initialDate ? format(new Date(initialDate), 'EEEE  dd MMM yyyy', { locale: ar }) : 'تعديل اليوم'}
          </Text>
        </View>

        {/* Date picker — changes date for ALL entries */}
        <Text style={[s.label, { color: colors.foreground }]}>تعديل تاريخ اليوم</Text>
        <DayPickerDropdown value={date} onSelect={setDate} daysBack={90} />
      </View>

      {/* ── Existing entries ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 14 }]}>
        <Text style={[s.sectionTitle, { color: colors.foreground, marginBottom: 14 }]}>
          العمال الحاليون ({keepEntries.length})
        </Text>

        {dayEntries.length === 0 && (
          <Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد عمال لهذا اليوم</Text>
        )}

        {dayEntries.map(entry => {
          const isDeleted = deletedIds.has(entry.id);
          const ed = entryEdits[entry.id];

          return (
            <View key={entry.id} style={[
              s.entryBlock,
              {
                borderColor: isDeleted ? colors.destructive + '50' : colors.border,
                backgroundColor: isDeleted ? colors.destructive + '08' : colors.background,
              },
            ]}>
              {/* Header row */}
              <View style={s.entryHeaderRow}>
                <View style={[s.workerAvatar, { backgroundColor: isDeleted ? colors.destructive + '20' : colors.secondary }]}>
                  <Feather name="user" size={15} color={isDeleted ? colors.destructive : colors.mutedForeground} />
                </View>
                <Text style={[s.workerName, { color: isDeleted ? colors.destructive : colors.foreground, flex: 1 }]}>
                  {entry.craftsmanName}
                  {isDeleted && '  (سيُحذف)'}
                </Text>
                {isDeleted ? (
                  <Pressable style={[s.tagBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}
                    onPress={() => undelete(entry.id)}>
                    <Feather name="rotate-ccw" size={12} color={colors.primary} />
                    <Text style={[s.tagText, { color: colors.primary }]}>تراجع</Text>
                  </Pressable>
                ) : (
                  <Pressable style={[s.tagBtn, { backgroundColor: colors.destructive + '12', borderColor: colors.destructive + '40' }]}
                    onPress={() => markDeleted(entry)}>
                    <Feather name="trash-2" size={12} color={colors.destructive} />
                    <Text style={[s.tagText, { color: colors.destructive }]}>حذف</Text>
                  </Pressable>
                )}
              </View>

              {/* Editable fields (only if not deleted) */}
              {!isDeleted && ed && (
                <>
                  {/* Project */}
                  <View style={s.fieldGroup}>
                    <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>المشروع</Text>
                    <ProjectPickerDropdown
                      value={ed.projectId}
                      onSelect={v => updateEdit(entry.id, 'projectId', v as number)}
                      projects={(projects ?? []).filter(p => p.status === 'active')}
                    />
                  </View>

                  {/* Wage + Extra */}
                  <View style={s.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>اليومية (د.أ)</Text>
                      <TextInput
                        style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                        value={ed.wage}
                        onChangeText={v => updateEdit(entry.id, 'wage', v)}
                        keyboardType="decimal-pad"
                        textAlign="right"
                        placeholder="0"
                        placeholderTextColor={colors.mutedForeground}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>مبلغ إضافي</Text>
                      <TextInput
                        style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                        value={ed.extra}
                        onChangeText={v => updateEdit(entry.id, 'extra', v)}
                        keyboardType="decimal-pad"
                        textAlign="right"
                        placeholder="0"
                        placeholderTextColor={colors.mutedForeground}
                      />
                    </View>
                  </View>

                  {/* Notes */}
                  <TextInput
                    style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                    value={ed.notes}
                    onChangeText={v => updateEdit(entry.id, 'notes', v)}
                    placeholder="ملاحظات (اختياري)"
                    placeholderTextColor={colors.mutedForeground}
                    textAlign="right"
                  />
                </>
              )}
            </View>
          );
        })}
      </View>

      {/* ── Add new workers ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 14 }]}>
        <Text style={[s.sectionTitle, { color: colors.foreground, marginBottom: 14 }]}>
          إضافة عمال جدد {hasNew ? `(${Object.keys(newSelected).length})` : ''}
        </Text>

        {/* Project for new workers */}
        <View style={s.fieldGroup}>
          <Text style={[s.label, { color: colors.foreground }]}>مشروع العمال الجدد</Text>
          <ProjectPickerDropdown
            value={newProjectId}
            onSelect={setNewProjectId}
            projects={(projects ?? []).filter(p => p.status === 'active')}
            placeholder="اختر المشروع"
          />
        </View>

        {availableCraftsmen.length === 0 ? (
          <Text style={[s.empty, { color: colors.mutedForeground }]}>جميع العمال مسجلون لهذا اليوم</Text>
        ) : (
          availableCraftsmen.map(craftsman => {
            const isSelected = !!newSelected[craftsman.id];
            return (
              <View key={craftsman.id} style={[
                s.workerCard,
                {
                  backgroundColor: isSelected ? colors.primary + '0C' : colors.background,
                  borderColor: isSelected ? colors.primary : colors.border,
                },
              ]}>
                <Pressable style={s.workerCardHeader} onPress={() => toggleNew(craftsman.id)}>
                  <View style={[s.checkbox, {
                    backgroundColor: isSelected ? colors.primary : 'transparent',
                    borderColor: isSelected ? colors.primary : colors.border,
                  }]}>
                    {isSelected && <Feather name="check" size={13} color={colors.primaryForeground} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.workerName, { color: colors.foreground }]}>{craftsman.name}</Text>
                    <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                      {craftsman.category}
                    </Text>
                  </View>
                  {craftsman.defaultDailyWage != null && !isSelected && (
                    <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 13, color: colors.mutedForeground }}>
                      {craftsman.defaultDailyWage} د.أ
                    </Text>
                  )}
                </Pressable>

                {isSelected && (
                  <View style={[s.workerFields, { borderTopColor: colors.border }]}>
                    <View style={s.twoCol}>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>اليومية (د.أ) *</Text>
                        <TextInput
                          style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                          value={newSelected[craftsman.id]!.dailyWage}
                          onChangeText={v => updateNew(craftsman.id, 'dailyWage', v)}
                          keyboardType="decimal-pad" textAlign="right"
                          placeholder="0" placeholderTextColor={colors.mutedForeground}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>مبلغ إضافي</Text>
                        <TextInput
                          style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                          value={newSelected[craftsman.id]!.extraAmount}
                          onChangeText={v => updateNew(craftsman.id, 'extraAmount', v)}
                          keyboardType="decimal-pad" textAlign="right"
                          placeholder="0" placeholderTextColor={colors.mutedForeground}
                        />
                      </View>
                    </View>
                    <TextInput
                      style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, marginTop: 8 }]}
                      value={newSelected[craftsman.id]!.notes}
                      onChangeText={v => updateNew(craftsman.id, 'notes', v)}
                      placeholder="ملاحظات (اختياري)"
                      placeholderTextColor={colors.mutedForeground}
                      textAlign="right"
                    />
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>

      {/* ── Summary + Save ── */}
      {(keepEntries.length > 0 || hasNew) && (
        <View style={[s.summary, { backgroundColor: colors.muted, borderColor: colors.border, marginTop: 14 }]}>
          <View style={s.summaryRow}>
            <Text style={[s.summaryLabel, { color: colors.mutedForeground }]}>عمال حاليون</Text>
            <Text style={[s.summaryValue, { color: colors.foreground }]}>{keepEntries.length}</Text>
          </View>
          {hasNew && (
            <View style={s.summaryRow}>
              <Text style={[s.summaryLabel, { color: colors.mutedForeground }]}>عمال جدد</Text>
              <Text style={[s.summaryValue, { color: colors.foreground }]}>{Object.keys(newSelected).length}</Text>
            </View>
          )}
          <View style={s.summaryRow}>
            <Text style={[s.summaryLabel, { color: colors.mutedForeground }]}>الإجمالي</Text>
            <Text style={[s.summaryValue, { color: colors.primary, fontSize: 18 }]}>
              {formatJOD(existingTotal + newTotal)}
            </Text>
          </View>
        </View>
      )}

      {error && <Text style={[s.errorText, { color: colors.destructive }]}>{error}</Text>}

      <Pressable
        style={[s.saveBtn, { backgroundColor: saving ? colors.muted : colors.primary, marginTop: 14 }]}
        onPress={handleSave}
        disabled={saving}
      >
        {saving
          ? <ActivityIndicator color={colors.primaryForeground} />
          : <Text style={[s.saveBtnText, { color: colors.primaryForeground }]}>حفظ التعديلات</Text>}
      </Pressable>
    </KeyboardAwareScrollViewCompat>
  );
}

const s = StyleSheet.create({
  center:     { flex: 1, justifyContent: 'center', alignItems: 'center' },
  card:       { borderWidth: 1, borderRadius: 16, padding: 16 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  sectionTitle:  { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  label:      { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8 },
  empty:      { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', paddingVertical: 16 },

  // Existing entry block
  entryBlock:     { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 10 },
  entryHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  workerAvatar:   { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  workerName:     { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  tagBtn:         { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  tagText:        { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },

  fieldGroup: { marginBottom: 10 },
  fieldLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 5 },
  twoCol:     { flexDirection: 'row', gap: 8, marginBottom: 8 },
  input:      { fontFamily: 'Cairo_400Regular', height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },

  // New worker cards
  workerCard:       { borderWidth: 1.5, borderRadius: 12, marginBottom: 8, overflow: 'hidden' },
  workerCardHeader: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  checkbox:         { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  workerFields:     { borderTopWidth: 1, padding: 12 },

  // Summary
  summary:      { borderWidth: 1, borderRadius: 12, padding: 14 },
  summaryRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  summaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },

  saveBtn:     { height: 52, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  saveBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText:   { fontFamily: 'Cairo_400Regular', fontSize: 14, marginTop: 10, textAlign: 'center' },
});
