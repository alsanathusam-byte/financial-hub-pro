/**
 * شاشة تعديل يوم كامل — تُفتح عند الضغط على "تعديل هذا اليوم"
 * - تعديل التاريخ (لجميع مدخلات اليوم)
 * - تعديل / حذف إدخالات العمال
 * - إضافة عمال جدد
 * - تعديل / حذف مبالغ المشرف
 * - إضافة مبالغ مشرف جديدة
 */
import React, { useState, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput,
  ActivityIndicator, Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { ProjectPickerDropdown } from '@/components/ProjectPickerDropdown';
import { SupplierPicker } from '@/components/SupplierPicker';
import {
  useGetSupervisorReport,
  useListCraftsmen,
  useListProjects,
  updateFormworkEntry,
  deleteFormworkEntry,
  createFormworkEntry,
  updateCost,
  deleteCost,
  createCost,
  getGetSupervisorReportQueryKey,
  FormworkEntry,
  CostEntry,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

const formatJOD = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

interface EntryEdit { wage: string; notes: string; projectId: number }
interface NewWorker  { craftsmanId: number; dailyWage: string; notes: string }
interface CostEdit   { amount: string; description: string }

export default function EditDayScreen() {
  const { date: initialDate } = useLocalSearchParams<{ date: string }>();
  const colors = useColors();
  const router  = useRouter();
  const queryClient = useQueryClient();

  const { data: report, isLoading } = useGetSupervisorReport({ workType: 'formwork' });
  const { data: allCraftsmen } = useListCraftsmen();
  const { data: projects }     = useListProjects();

  /* ── Shared date ─────────────────────────────────────────── */
  const [date, setDate] = useState(initialDate ?? '');

  /* ── Existing worker entries ─────────────────────────────── */
  const [entryEdits, setEntryEdits]   = useState<Record<number, EntryEdit>>({});
  const [deletedEntryIds, setDeletedEntryIds] = useState<Set<number>>(new Set());

  /* ── Existing costs (supervisor expenses) ────────────────── */
  const [costEdits, setCostEdits]     = useState<Record<number, CostEdit>>({});
  const [deletedCostIds, setDeletedCostIds]   = useState<Set<number>>(new Set());

  /* ── New workers ─────────────────────────────────────────── */
  const [newProjectId, setNewProjectId] = useState<number | null>(null);
  const [newSelected, setNewSelected]   = useState<Record<number, NewWorker>>({});

  /* ── New cost ─────────────────────────────────────────────── */
  const [newCostAmount, setNewCostAmount] = useState('');
  const [newCostDesc, setNewCostDesc]     = useState('');
  const [newCostProject, setNewCostProject] = useState<number | null>(null);
  const [showNewCost, setShowNewCost]     = useState(false);
  const [newCostSupplierId, setNewCostSupplierId] = useState<number | null>(null);
  const [pendingCosts, setPendingCosts]   = useState<{ amount: string; description: string; projectId: number | null; supplierId: number | null }[]>([]);

  /* ── Saving ───────────────────────────────────────────────── */
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState<string | null>(null);

  /* ── Data for this day ────────────────────────────────────── */
  const dayEntries: FormworkEntry[] = useMemo(
    () => (report?.formworkEntries ?? []).filter(e => e.date === initialDate),
    [report?.formworkEntries, initialDate],
  );
  const dayCosts: CostEntry[] = useMemo(
    () => (report?.costs ?? []).filter(c => c.date === initialDate),
    [report?.costs, initialDate],
  );

  /* Initialise entry edits once */
  const initKey = dayEntries.map(e => e.id).join(',');
  useEffect(() => {
    if (!dayEntries.length) return;
    setEntryEdits(prev => {
      const next: Record<number, EntryEdit> = {};
      for (const e of dayEntries)
        next[e.id] = prev[e.id] ?? { wage: e.dailyWage.toString(), notes: e.notes ?? '', projectId: e.projectId };
      return next;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initKey]);

  /* Initialise cost edits once */
  const costKey = dayCosts.map(c => c.id).join(',');
  useEffect(() => {
    if (!dayCosts.length) return;
    setCostEdits(prev => {
      const next: Record<number, CostEdit> = {};
      for (const c of dayCosts)
        next[c.id] = prev[c.id] ?? { amount: c.amount.toString(), description: c.description };
      return next;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [costKey]);

  /* ── Workers helpers ─────────────────────────────────────── */
  const updateEntry = (id: number, f: keyof EntryEdit, v: string | number) =>
    setEntryEdits(p => ({ ...p, [id]: { ...p[id]!, [f]: v } }));

  const markEntryDeleted = (e: FormworkEntry) =>
    Alert.alert('حذف عامل', `هل تريد حذف يومية "${e.craftsmanName}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => setDeletedEntryIds(p => new Set(p).add(e.id)) },
    ]);

  /* ── Costs helpers ───────────────────────────────────────── */
  const updateCostEdit = (id: number, f: keyof CostEdit, v: string) =>
    setCostEdits(p => ({ ...p, [id]: { ...p[id]!, [f]: v } }));

  const markCostDeleted = (c: CostEntry) =>
    Alert.alert('حذف المبلغ', `هل تريد حذف "${c.description}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => setDeletedCostIds(p => new Set(p).add(c.id)) },
    ]);

  /* ── New workers helpers ──────────────────────────────────── */
  const existingIds = useMemo(
    () => new Set(dayEntries.filter(e => !deletedEntryIds.has(e.id)).map(e => e.craftsmanId)),
    [dayEntries, deletedEntryIds],
  );
  const availableCraftsmen = useMemo(
    () => (allCraftsmen ?? []).filter(
      c => (c.category === 'طوبار' || c.category === 'عامل') && c.active !== false && !existingIds.has(c.id),
    ),
    [allCraftsmen, existingIds],
  );
  const toggleNew = (id: number) =>
    setNewSelected(prev => {
      if (prev[id]) { const n = { ...prev }; delete n[id]; return n; }
      const craft = allCraftsmen?.find(c => c.id === id);
      return { ...prev, [id]: { craftsmanId: id, dailyWage: craft?.defaultDailyWage?.toString() ?? '', notes: '' } };
    });

  /* ── Pending new costs helpers ───────────────────────────── */
  const addPendingCost = () => {
    const amt = parseFloat(newCostAmount);
    if (!newCostAmount || isNaN(amt) || amt <= 0 || !newCostDesc.trim()) return;
    setPendingCosts(p => [...p, { amount: newCostAmount, description: newCostDesc.trim(), projectId: newCostProject, supplierId: newCostSupplierId }]);
    setNewCostAmount(''); setNewCostDesc(''); setNewCostSupplierId(null); setShowNewCost(false);
  };

  /* ── Save ────────────────────────────────────────────────── */
  const handleSave = async () => {
    setError(null);
    if (Object.keys(newSelected).length > 0 && !newProjectId) {
      setError('الرجاء اختيار مشروع للعمال الجدد'); return;
    }
    for (const w of Object.values(newSelected)) {
      if (isNaN(parseFloat(w.dailyWage)) || parseFloat(w.dailyWage) <= 0) {
        setError('يومية غير صحيحة لأحد العمال الجدد'); return;
      }
    }
    setSaving(true);
    try {
      /* 1. Update existing entries */
      await Promise.all(
        dayEntries
          .filter(e => !deletedEntryIds.has(e.id))
          .map(e => {
            const ed = entryEdits[e.id];
            if (!ed) return Promise.resolve();
            const wage = parseFloat(ed.wage);
            if (isNaN(wage) || wage <= 0) throw new Error(`يومية غير صحيحة: ${e.craftsmanName}`);
            return updateFormworkEntry(e.id, { date, projectId: ed.projectId, dailyWage: wage, extraAmount: 0, notes: ed.notes.trim() || undefined });
          })
      );

      /* 2. Delete entries */
      await Promise.all(Array.from(deletedEntryIds).map(id => deleteFormworkEntry(id)));

      /* 3. Update existing costs */
      await Promise.all(
        dayCosts
          .filter(c => !deletedCostIds.has(c.id))
          .map(c => {
            const ed = costEdits[c.id];
            if (!ed) return Promise.resolve();
            const amt = parseFloat(ed.amount);
            if (isNaN(amt) || amt <= 0) throw new Error(`مبلغ غير صحيح: ${c.description}`);
            return updateCost(c.id, { date, amount: amt, description: ed.description.trim() });
          })
      );

      /* 4. Delete costs */
      await Promise.all(Array.from(deletedCostIds).map(id => deleteCost(id)));

      /* 5. Create new entries */
      await Promise.all(
        Object.values(newSelected).map(w =>
          createFormworkEntry({
            date, projectId: newProjectId!, craftsmanId: w.craftsmanId,
            days: 1, dailyWage: parseFloat(w.dailyWage), extraAmount: 0,
            notes: w.notes.trim() || undefined, status: 'submitted',
          })
        )
      );

      /* 6. Create new costs */
      await Promise.all(
        pendingCosts.map(c =>
          createCost({
            date,
            projectId: c.projectId ?? (dayEntries[0]?.projectId ?? newProjectId!),
            amount: parseFloat(c.amount),
            description: c.description,
            category: 'materials',
            supplierId: c.supplierId ?? undefined,
          })
        )
      );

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

  const keepEntries = dayEntries.filter(e => !deletedEntryIds.has(e.id));
  const keepCosts   = dayCosts.filter(c => !deletedCostIds.has(c.id));

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      bottomOffset={20}
    >

      {/* ── Date ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={s.cardHeader}>
          <Feather name="calendar" size={17} color={colors.primary} />
          <Text style={[s.cardTitle, { color: colors.foreground }]}>
            {initialDate ? format(new Date(initialDate), 'EEEE  dd MMM yyyy', { locale: ar }) : 'تعديل اليوم'}
          </Text>
        </View>
        <Text style={[s.label, { color: colors.foreground }]}>تعديل التاريخ (يُطبَّق على الجميع)</Text>
        <DayPickerDropdown value={date} onSelect={setDate} daysBack={90} />
      </View>

      {/* ── Existing workers ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 14 }]}>
        <Text style={[s.cardTitle, { color: colors.foreground, marginBottom: 14 }]}>
          العمال الحاليون ({keepEntries.length})
        </Text>

        {dayEntries.length === 0 && (
          <Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد عمال لهذا اليوم</Text>
        )}

        {dayEntries.map(entry => {
          const isDeleted = deletedEntryIds.has(entry.id);
          const ed = entryEdits[entry.id];
          return (
            <View key={entry.id} style={[
              s.block,
              { borderColor: isDeleted ? colors.destructive + '50' : colors.border,
                backgroundColor: isDeleted ? colors.destructive + '08' : colors.background },
            ]}>
              <View style={s.blockHeader}>
                <View style={[s.avatar, { backgroundColor: isDeleted ? colors.destructive + '20' : colors.secondary }]}>
                  <Feather name="user" size={14} color={isDeleted ? colors.destructive : colors.mutedForeground} />
                </View>
                <Text style={[s.workerName, { color: isDeleted ? colors.destructive : colors.foreground, flex: 1 }]}>
                  {entry.craftsmanName}{isDeleted ? '  (سيُحذف)' : ''}
                </Text>
                {isDeleted
                  ? <Pressable style={[s.tagBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}
                      onPress={() => setDeletedEntryIds(p => { const s = new Set(p); s.delete(entry.id); return s; })}>
                      <Feather name="rotate-ccw" size={12} color={colors.primary} />
                      <Text style={[s.tagText, { color: colors.primary }]}>تراجع</Text>
                    </Pressable>
                  : <Pressable style={[s.tagBtn, { backgroundColor: colors.destructive + '12', borderColor: colors.destructive + '40' }]}
                      onPress={() => markEntryDeleted(entry)}>
                      <Feather name="trash-2" size={12} color={colors.destructive} />
                      <Text style={[s.tagText, { color: colors.destructive }]}>حذف</Text>
                    </Pressable>
                }
              </View>

              {!isDeleted && ed && (
                <>
                  <View style={s.fieldGroup}>
                    <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>المشروع</Text>
                    <ProjectPickerDropdown
                      value={ed.projectId}
                      onSelect={v => updateEntry(entry.id, 'projectId', v as number)}
                      projects={(projects ?? []).filter(p => p.status === 'active')}
                    />
                  </View>
                  <View style={s.fieldGroup}>
                    <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>اليومية (د.أ)</Text>
                    <TextInput
                      style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                      value={ed.wage} onChangeText={v => updateEntry(entry.id, 'wage', v)}
                      keyboardType="decimal-pad" textAlign="right"
                    />
                  </View>
                  <TextInput
                    style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                    value={ed.notes} onChangeText={v => updateEntry(entry.id, 'notes', v)}
                    placeholder="ملاحظات (اختياري)" placeholderTextColor={colors.mutedForeground} textAlign="right"
                  />
                </>
              )}
            </View>
          );
        })}
      </View>

      {/* ── Existing supervisor expenses ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 14 }]}>
        <Text style={[s.cardTitle, { color: colors.foreground, marginBottom: 14 }]}>
          مبالغ المشرف ({keepCosts.length})
        </Text>

        {dayCosts.length === 0 && pendingCosts.length === 0 && (
          <Text style={[s.empty, { color: colors.mutedForeground }]}>لا يوجد مبالغ مشرف لهذا اليوم</Text>
        )}

        {dayCosts.map(cost => {
          const isDeleted = deletedCostIds.has(cost.id);
          const ed = costEdits[cost.id];
          return (
            <View key={cost.id} style={[
              s.block,
              { borderColor: isDeleted ? colors.destructive + '50' : colors.border,
                backgroundColor: isDeleted ? colors.destructive + '08' : colors.background },
            ]}>
              <View style={s.blockHeader}>
                <View style={[s.avatar, { backgroundColor: isDeleted ? colors.destructive + '20' : colors.accent + '20' }]}>
                  <Feather name="dollar-sign" size={14} color={isDeleted ? colors.destructive : colors.accent} />
                </View>
                <Text style={[s.workerName, { color: isDeleted ? colors.destructive : colors.foreground, flex: 1 }]}>
                  {cost.description}{isDeleted ? '  (سيُحذف)' : ''}
                </Text>
                {isDeleted
                  ? <Pressable style={[s.tagBtn, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}
                      onPress={() => setDeletedCostIds(p => { const n = new Set(p); n.delete(cost.id); return n; })}>
                      <Feather name="rotate-ccw" size={12} color={colors.primary} />
                      <Text style={[s.tagText, { color: colors.primary }]}>تراجع</Text>
                    </Pressable>
                  : <Pressable style={[s.tagBtn, { backgroundColor: colors.destructive + '12', borderColor: colors.destructive + '40' }]}
                      onPress={() => markCostDeleted(cost)}>
                      <Feather name="trash-2" size={12} color={colors.destructive} />
                      <Text style={[s.tagText, { color: colors.destructive }]}>حذف</Text>
                    </Pressable>
                }
              </View>

              {!isDeleted && ed && (
                <View style={s.twoCol}>
                  <View style={{ flex: 2 }}>
                    <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>الوصف</Text>
                    <TextInput
                      style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                      value={ed.description} onChangeText={v => updateCostEdit(cost.id, 'description', v)} textAlign="right"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>المبلغ (د.أ)</Text>
                    <TextInput
                      style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                      value={ed.amount} onChangeText={v => updateCostEdit(cost.id, 'amount', v)}
                      keyboardType="decimal-pad" textAlign="right"
                    />
                  </View>
                </View>
              )}
            </View>
          );
        })}

        {/* Pending new costs (not yet saved) */}
        {pendingCosts.map((c, i) => (
          <View key={`pending_${i}`} style={[s.block, { borderColor: colors.accent + '50', backgroundColor: colors.accent + '08' }]}>
            <View style={s.blockHeader}>
              <View style={[s.avatar, { backgroundColor: colors.accent + '20' }]}>
                <Feather name="plus" size={14} color={colors.accent} />
              </View>
              <Text style={[s.workerName, { color: colors.foreground, flex: 1 }]}>{c.description}</Text>
              <Text style={[s.workerName, { color: colors.accent }]}>{formatJOD(parseFloat(c.amount))}</Text>
              <Pressable onPress={() => setPendingCosts(p => p.filter((_, j) => j !== i))} style={{ marginRight: 6 }}>
                <Feather name="x" size={16} color={colors.destructive} />
              </Pressable>
            </View>
          </View>
        ))}

        {/* Add new cost */}
        {!showNewCost ? (
          <Pressable
            style={[s.addBtn, { borderColor: colors.accent + '60' }]}
            onPress={() => setShowNewCost(true)}
          >
            <Feather name="plus" size={14} color={colors.accent} />
            <Text style={[s.addBtnText, { color: colors.accent }]}>إضافة مبلغ جديد</Text>
          </Pressable>
        ) : (
          <View style={[s.block, { borderColor: colors.accent + '60', backgroundColor: colors.background }]}>
            <TextInput
              style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, marginBottom: 8 }]}
              value={newCostDesc} onChangeText={setNewCostDesc}
              placeholder="وصف المبلغ (مثال: وقود، أدوات...)"
              placeholderTextColor={colors.mutedForeground} textAlign="right"
            />
            <SupplierPicker value={newCostSupplierId} onChange={setNewCostSupplierId} />
            <View style={s.twoCol}>
              <TextInput
                style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, flex: 1 }]}
                value={newCostAmount} onChangeText={setNewCostAmount}
                placeholder="المبلغ (د.أ)" placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad" textAlign="right"
              />
              <Pressable onPress={addPendingCost} style={[s.miniBtn, { backgroundColor: colors.accent }]}>
                <Text style={{ fontFamily: 'Cairo_700Bold', color: '#fff', fontSize: 13 }}>إضافة</Text>
              </Pressable>
              <Pressable onPress={() => setShowNewCost(false)} style={[s.miniBtn, { backgroundColor: colors.muted }]}>
                <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.foreground, fontSize: 13 }}>إلغاء</Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* ── Add new workers ── */}
      <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 14 }]}>
        <Text style={[s.cardTitle, { color: colors.foreground, marginBottom: 14 }]}>
          إضافة عمال جدد {Object.keys(newSelected).length > 0 ? `(${Object.keys(newSelected).length})` : ''}
        </Text>

        <View style={s.fieldGroup}>
          <Text style={[s.label, { color: colors.foreground }]}>مشروع العمال الجدد</Text>
          <ProjectPickerDropdown
            value={newProjectId} onSelect={setNewProjectId}
            projects={(projects ?? []).filter(p => p.status === 'active')}
            placeholder="اختر المشروع"
          />
        </View>

        {availableCraftsmen.length === 0
          ? <Text style={[s.empty, { color: colors.mutedForeground }]}>جميع العمال مسجلون لهذا اليوم</Text>
          : availableCraftsmen.map(craftsman => {
              const isSel = !!newSelected[craftsman.id];
              return (
                <View key={craftsman.id} style={[
                  s.workerCard,
                  { backgroundColor: isSel ? colors.primary + '0C' : colors.background, borderColor: isSel ? colors.primary : colors.border },
                ]}>
                  <Pressable style={s.workerCardHeader} onPress={() => toggleNew(craftsman.id)}>
                    <View style={[s.checkbox, { backgroundColor: isSel ? colors.primary : 'transparent', borderColor: isSel ? colors.primary : colors.border }]}>
                      {isSel && <Feather name="check" size={13} color={colors.primaryForeground} />}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[s.workerName, { color: colors.foreground }]}>{craftsman.name}</Text>
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>{craftsman.category}</Text>
                    </View>
                    {craftsman.defaultDailyWage != null && !isSel && (
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 13, color: colors.mutedForeground }}>{craftsman.defaultDailyWage} د.أ</Text>
                    )}
                  </Pressable>
                  {isSel && (
                    <View style={[s.workerFields, { borderTopColor: colors.border }]}>
                      <View style={s.fieldGroup}>
                        <Text style={[s.fieldLabel, { color: colors.mutedForeground }]}>اليومية (د.أ) *</Text>
                        <TextInput
                          style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                          value={newSelected[craftsman.id]!.dailyWage}
                          onChangeText={v => setNewSelected(p => ({ ...p, [craftsman.id]: { ...p[craftsman.id]!, dailyWage: v } }))}
                          keyboardType="decimal-pad" textAlign="right"
                          placeholder="0" placeholderTextColor={colors.mutedForeground}
                        />
                      </View>
                      <TextInput
                        style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                        value={newSelected[craftsman.id]!.notes}
                        onChangeText={v => setNewSelected(p => ({ ...p, [craftsman.id]: { ...p[craftsman.id]!, notes: v } }))}
                        placeholder="ملاحظات (اختياري)" placeholderTextColor={colors.mutedForeground} textAlign="right"
                      />
                    </View>
                  )}
                </View>
              );
            })
        }
      </View>

      {error && <Text style={[s.errorText, { color: colors.destructive }]}>{error}</Text>}

      <Pressable
        style={[s.saveBtn, { backgroundColor: saving ? colors.muted : colors.primary, marginTop: 14 }]}
        onPress={handleSave} disabled={saving}
      >
        {saving
          ? <ActivityIndicator color={colors.primaryForeground} />
          : <Text style={[s.saveBtnText, { color: colors.primaryForeground }]}>حفظ التعديلات</Text>}
      </Pressable>
    </KeyboardAwareScrollViewCompat>
  );
}

const s = StyleSheet.create({
  center:    { flex: 1, justifyContent: 'center', alignItems: 'center' },
  card:      { borderWidth: 1, borderRadius: 16, padding: 16 },
  cardHeader:{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  cardTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  label:     { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8 },
  empty:     { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', paddingVertical: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginTop: 10, textAlign: 'center' },

  block:       { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 10 },
  blockHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  avatar:      { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  workerName:  { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  tagBtn:      { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1 },
  tagText:     { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },

  fieldGroup: { marginBottom: 10 },
  fieldLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 5 },
  twoCol:     { flexDirection: 'row', gap: 8 },
  input:      { fontFamily: 'Cairo_400Regular', height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },

  addBtn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderStyle: 'dashed', borderRadius: 10, paddingVertical: 10, marginTop: 4 },
  addBtnText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  miniBtn:    { height: 44, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },

  workerCard:       { borderWidth: 1.5, borderRadius: 12, marginBottom: 8, overflow: 'hidden' },
  workerCardHeader: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  checkbox:         { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  workerFields:     { borderTopWidth: 1, padding: 12 },

  saveBtn:     { height: 52, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  saveBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});
