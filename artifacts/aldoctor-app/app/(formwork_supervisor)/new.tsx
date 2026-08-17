import React, { useState, useEffect, useMemo } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput,
  ActivityIndicator, Alert, ScrollView,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { ProjectPickerDropdown } from '@/components/ProjectPickerDropdown';
import {
  createFormworkEntry,
  deleteFormworkEntry,
  createCost,
  useListCraftsmen,
  useListProjects,
  getGetSupervisorReportQueryKey,
  getListFormworkEntriesQueryKey,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';

/** Return today as YYYY-MM-DD without timezone shift */
function todayDateOnly(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

interface SelectedWorker {
  craftsmanId: number;
  dailyWage: string;
  extraAmount: string;
  notes: string;
}

export default function NewFormworkEntry() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: allCraftsmen } = useListCraftsmen();
  const { data: projects }     = useListProjects();

  const [projectId, setProjectId] = useState<number | null>(null);
  const [date, setDate]           = useState(todayDateOnly());
  const [error, setError]         = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // selected workers: craftsmanId → SelectedWorker
  const [selected, setSelected] = useState<Record<number, SelectedWorker>>({});

  // Supervisor expenses
  const [expenses, setExpenses]           = useState<{ amount: string; description: string }[]>([]);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDesc, setExpenseDesc]     = useState('');
  const [showExpenseInput, setShowExpenseInput] = useState(false);

  const craftsmen = useMemo(
    () => (allCraftsmen ?? []).filter(c => (c.category === 'طوبار' || c.category === 'عامل') && c.active !== false),
    [allCraftsmen],
  );

  const selectedIds = Object.keys(selected).map(Number);
  const totalAmount = Object.values(selected).reduce(
    (s, w) => s + parseFloat(w.dailyWage || '0') + parseFloat(w.extraAmount || '0'),
    0,
  );

  // Toggle a worker's selection
  const toggleWorker = (id: number) => {
    setSelected(prev => {
      if (prev[id]) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      // auto-fill default wage
      const craftsman = allCraftsmen?.find(c => c.id === id);
      return {
        ...prev,
        [id]: {
          craftsmanId: id,
          dailyWage: craftsman?.defaultDailyWage != null ? craftsman.defaultDailyWage.toString() : '',
          extraAmount: '',
          notes: '',
        },
      };
    });
  };

  const updateWorkerField = (id: number, field: keyof SelectedWorker, value: string) => {
    setSelected(prev => ({ ...prev, [id]: { ...prev[id]!, [field]: value } }));
  };

  const addExpense = () => {
    const amt = parseFloat(expenseAmount);
    if (!expenseAmount || isNaN(amt) || amt <= 0 || !expenseDesc.trim()) return;
    setExpenses(prev => [...prev, { amount: expenseAmount, description: expenseDesc.trim() }]);
    setExpenseAmount('');
    setExpenseDesc('');
    setShowExpenseInput(false);
  };

  const handleCreate = async () => {
    setError(null);
    if (!projectId)           { setError('الرجاء اختيار المشروع'); return; }
    if (selectedIds.length === 0) { setError('الرجاء اختيار عامل واحد على الأقل'); return; }

    // Validate wages
    for (const w of Object.values(selected)) {
      const wage = parseFloat(w.dailyWage);
      if (isNaN(wage) || wage <= 0) { setError(`يومية غير صحيحة لأحد العمال`); return; }
    }

    setSubmitting(true);
    const createdIds: number[] = [];
    try {
      for (const w of Object.values(selected)) {
        const entry = await createFormworkEntry({
          date,
          projectId: projectId!,
          craftsmanId: w.craftsmanId,
          days: 1,
          dailyWage: parseFloat(w.dailyWage),
          extraAmount: parseFloat(w.extraAmount || '0'),
          notes: w.notes.trim() || undefined,
          status: 'submitted',
        });
        createdIds.push(entry.id);
      }
      for (const exp of expenses) {
        await createCost({
          projectId: projectId!,
          date,
          amount: parseFloat(exp.amount),
          description: exp.description,
          category: 'materials',
        });
      }
      queryClient.invalidateQueries({ queryKey: getListFormworkEntriesQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
      Alert.alert('نجاح', 'تم حفظ اليومية بنجاح', [{ text: 'حسناً', onPress: () => router.back() }]);
    } catch (err: any) {
      if (createdIds.length > 0) await Promise.allSettled(createdIds.map(id => deleteFormworkEntry(id)));
      setError(err?.message || 'فشل حفظ اليومية — لم يُحفظ أي إدخال');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16 }}
      bottomOffset={20}
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>

        {/* Project */}
        <View style={styles.group}>
          <Text style={[styles.label, { color: colors.foreground }]}>المشروع *</Text>
          <ProjectPickerDropdown
            value={projectId}
            onSelect={setProjectId}
            projects={(projects ?? []).filter(p => p.status === 'active')}
            placeholder="اختر المشروع"
          />
        </View>

        {/* Date */}
        <View style={styles.group}>
          <Text style={[styles.label, { color: colors.foreground }]}>تاريخ العمل *</Text>
          <DayPickerDropdown value={date} onSelect={setDate} daysBack={60} placeholder="اختر تاريخ العمل" />
        </View>

        {/* Workers — inline selection */}
        <View style={styles.group}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            العمال * {selectedIds.length > 0 ? `(${selectedIds.length} محدد)` : ''}
          </Text>

          {craftsmen.length === 0 ? (
            <Text style={[styles.emptyWorkers, { color: colors.mutedForeground }]}>لا يوجد عمال مسجلون</Text>
          ) : (
            craftsmen.map(craftsman => {
              const isSelected = !!selected[craftsman.id];
              return (
                <View
                  key={craftsman.id}
                  style={[
                    styles.workerCard,
                    {
                      backgroundColor: isSelected ? colors.primary + '0C' : colors.background,
                      borderColor: isSelected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  {/* Row: name + checkbox */}
                  <Pressable style={styles.workerCardHeader} onPress={() => toggleWorker(craftsman.id)}>
                    <View style={[
                      styles.checkbox,
                      {
                        backgroundColor: isSelected ? colors.primary : 'transparent',
                        borderColor: isSelected ? colors.primary : colors.border,
                      },
                    ]}>
                      {isSelected && <Feather name="check" size={13} color={colors.primaryForeground} />}
                    </View>
                    <View style={styles.workerMeta}>
                      <Text style={[styles.workerName, { color: colors.foreground }]}>{craftsman.name}</Text>
                      <Text style={[styles.workerCategory, { color: colors.mutedForeground }]}>{craftsman.category}</Text>
                    </View>
                    {craftsman.defaultDailyWage != null && !isSelected && (
                      <Text style={[styles.defaultWage, { color: colors.mutedForeground }]}>
                        {craftsman.defaultDailyWage} د.أ
                      </Text>
                    )}
                  </Pressable>

                  {/* Expanded fields when selected */}
                  {isSelected && (
                    <View style={[styles.workerFields, { borderTopColor: colors.border }]}>
                      <View style={styles.fieldRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>اليومية (د.أ) *</Text>
                          <TextInput
                            style={[styles.fieldInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                            value={selected[craftsman.id]!.dailyWage}
                            onChangeText={v => updateWorkerField(craftsman.id, 'dailyWage', v)}
                            keyboardType="decimal-pad"
                            textAlign="right"
                            placeholder="0"
                            placeholderTextColor={colors.mutedForeground}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>مبلغ إضافي</Text>
                          <TextInput
                            style={[styles.fieldInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                            value={selected[craftsman.id]!.extraAmount}
                            onChangeText={v => updateWorkerField(craftsman.id, 'extraAmount', v)}
                            keyboardType="decimal-pad"
                            textAlign="right"
                            placeholder="0"
                            placeholderTextColor={colors.mutedForeground}
                          />
                        </View>
                      </View>
                      <TextInput
                        style={[styles.fieldInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, marginTop: 8 }]}
                        value={selected[craftsman.id]!.notes}
                        onChangeText={v => updateWorkerField(craftsman.id, 'notes', v)}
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

        {/* Summary */}
        {selectedIds.length > 0 && (
          <View style={[styles.summary, { backgroundColor: colors.muted, borderColor: colors.border }]}>
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>عدد العمال</Text>
              <Text style={[styles.summaryValue, { color: colors.foreground }]}>{selectedIds.length}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>الإجمالي</Text>
              <Text style={[styles.summaryValue, { color: colors.primary, fontSize: 18 }]}>
                {totalAmount.toFixed(2)} د.أ
              </Text>
            </View>
          </View>
        )}

        {/* Supervisor expenses */}
        <View style={styles.group}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={[styles.label, { color: colors.foreground, marginBottom: 0 }]}>مبالغ يدفعها المشرف</Text>
            <Pressable
              onPress={() => { setShowExpenseInput(v => !v); setExpenseAmount(''); setExpenseDesc(''); }}
              style={[styles.addExpBtn, { borderColor: colors.primary }]}
            >
              <Feather name={showExpenseInput ? 'x' : 'plus'} size={14} color={colors.primary} />
              <Text style={[styles.addExpText, { color: colors.primary }]}>{showExpenseInput ? 'إلغاء' : 'إضافة'}</Text>
            </Pressable>
          </View>

          {expenses.map((exp, i) => (
            <View key={i} style={[styles.expRow, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Feather name="dollar-sign" size={15} color={colors.accent} style={{ marginLeft: 8 }} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.workerName, { color: colors.foreground }]}>{exp.description}</Text>
                <Text style={[styles.workerCategory, { color: colors.mutedForeground }]}>{exp.amount} د.أ</Text>
              </View>
              <Pressable onPress={() => setExpenses(prev => prev.filter((_, j) => j !== i))} hitSlop={8}
                style={[styles.removeBtn, { backgroundColor: colors.destructive + '1A' }]}>
                <Feather name="x" size={14} color={colors.destructive} />
              </Pressable>
            </View>
          ))}

          {showExpenseInput && (
            <View style={[styles.expRow, { borderColor: colors.primary, backgroundColor: colors.background, flexDirection: 'column', alignItems: 'stretch', gap: 8, padding: 12 }]}>
              <TextInput
                style={[styles.fieldInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                value={expenseDesc} onChangeText={setExpenseDesc}
                placeholder="وصف المبلغ (مثال: وقود، أدوات...)" placeholderTextColor={colors.mutedForeground} textAlign="right"
              />
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput
                  style={[styles.fieldInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, flex: 1 }]}
                  value={expenseAmount} onChangeText={setExpenseAmount}
                  placeholder="المبلغ (د.أ)" placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad" textAlign="right"
                />
                <Pressable onPress={addExpense} style={[styles.btn, { backgroundColor: colors.primary, paddingHorizontal: 20, height: 44 }]}>
                  <Text style={[styles.btnText, { color: colors.primaryForeground, fontSize: 14 }]}>إضافة</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}

        <Pressable
          style={[styles.btn, { backgroundColor: submitting ? colors.muted : colors.primary, marginTop: 8 }]}
          onPress={handleCreate}
          disabled={submitting}
        >
          {submitting
            ? <ActivityIndicator color={colors.primaryForeground} />
            : <Text style={[styles.btnText, { color: colors.primaryForeground }]}>تقديم واعتماد</Text>}
        </Pressable>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  card:  { borderWidth: 1, borderRadius: 16, padding: 16 },
  group: { marginBottom: 20 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 10, textAlign: 'left' },

  emptyWorkers: { fontFamily: 'Cairo_400Regular', textAlign: 'center', paddingVertical: 16, fontSize: 14 },

  // Worker cards
  workerCard:       { borderWidth: 1.5, borderRadius: 12, marginBottom: 8, overflow: 'hidden' },
  workerCardHeader: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  checkbox:         { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  workerMeta:       { flex: 1 },
  workerName:       { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  workerCategory:   { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 1 },
  defaultWage:      { fontFamily: 'Cairo_400Regular', fontSize: 13 },

  workerFields: { borderTopWidth: 1, padding: 12, gap: 0 },
  fieldRow:     { flexDirection: 'row', gap: 8 },
  fieldLabel:   { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 5, textAlign: 'left' },
  fieldInput:   { fontFamily: 'Cairo_400Regular', height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },

  // Summary
  summary:      { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 8 },
  summaryRow:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  summaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },

  // Expenses
  addExpBtn:  { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  addExpText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  expRow:     { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 8 },
  removeBtn:  { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },

  btn:       { height: 52, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  btnText:   { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 12, textAlign: 'center' },
});
