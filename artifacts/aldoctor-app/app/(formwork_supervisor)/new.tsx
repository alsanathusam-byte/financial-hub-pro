import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert, Modal } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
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

interface WorkerEntry {
  craftsmanId: number;
  craftsmanName: string;
  dailyWage: string;
  extraAmount: string;
  notes: string;
}

/** Return today as YYYY-MM-DD without timezone shift */
function todayDateOnly(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function NewFormworkEntry() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();

  const { data: allCraftsmen } = useListCraftsmen();
  const { data: projects } = useListProjects();

  const [projectId, setProjectId] = useState<number | null>(null);
  const [date, setDate] = useState(todayDateOnly());
  const [workers, setWorkers] = useState<WorkerEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Supervisor extra expenses
  const [expenses, setExpenses] = useState<{ amount: string; description: string }[]>([]);
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expenseDesc, setExpenseDesc] = useState('');
  const [showExpenseInput, setShowExpenseInput] = useState(false);

  // Add worker modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [modalCraftsmanId, setModalCraftsmanId] = useState<number | null>(null);
  const [modalDailyWage, setModalDailyWage] = useState('');
  const [modalExtraAmount, setModalExtraAmount] = useState('');
  const [modalNotes, setModalNotes] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);

  const filteredCraftsmen = (allCraftsmen || []).filter(
    c => c.category === 'طوبار' || c.category === 'عامل'
  );

  // Auto-fill wage when craftsman selected in modal
  useEffect(() => {
    if (modalCraftsmanId) {
      const selected = allCraftsmen?.find(c => c.id === modalCraftsmanId);
      if (selected && selected.defaultDailyWage != null) {
        setModalDailyWage(selected.defaultDailyWage.toString());
      }
    }
  }, [modalCraftsmanId, allCraftsmen]);

  const openAddWorkerModal = () => {
    setModalCraftsmanId(null);
    setModalDailyWage('');
    setModalExtraAmount('');
    setModalNotes('');
    setModalError(null);
    setModalVisible(true);
  };

  const handleAddWorker = () => {
    setModalError(null);
    if (!modalCraftsmanId) {
      setModalError('الرجاء اختيار العامل');
      return;
    }
    if (!modalDailyWage || isNaN(parseFloat(modalDailyWage))) {
      setModalError('الرجاء إدخال يومية صحيحة');
      return;
    }
    if (modalExtraAmount && isNaN(parseFloat(modalExtraAmount))) {
      setModalError('المبلغ الإضافي يجب أن يكون رقماً صحيحاً');
      return;
    }
    const craftsman = allCraftsmen?.find(c => c.id === modalCraftsmanId);
    setWorkers(prev => [
      ...prev,
      {
        craftsmanId: modalCraftsmanId,
        craftsmanName: craftsman?.name || '',
        dailyWage: modalDailyWage,
        extraAmount: modalExtraAmount,
        notes: modalNotes,
      },
    ]);
    setModalVisible(false);
  };

  const removeWorker = (index: number) => {
    setWorkers(prev => prev.filter((_, i) => i !== index));
  };

  const addExpense = () => {
    const amt = parseFloat(expenseAmount);
    if (!expenseAmount || isNaN(amt) || amt <= 0) return;
    if (!expenseDesc.trim()) return;
    setExpenses(prev => [...prev, { amount: expenseAmount, description: expenseDesc.trim() }]);
    setExpenseAmount('');
    setExpenseDesc('');
    setShowExpenseInput(false);
  };

  const removeExpense = (index: number) => {
    setExpenses(prev => prev.filter((_, i) => i !== index));
  };

  const totalAmount = workers.reduce(
    (sum, w) => sum + parseFloat(w.dailyWage || '0') + parseFloat(w.extraAmount || '0'),
    0
  );

  const handleCreate = async () => {
    setError(null);

    if (!projectId) {
      setError('الرجاء اختيار المشروع');
      return;
    }
    if (workers.length === 0) {
      setError('الرجاء إضافة عامل واحد على الأقل');
      return;
    }

    setSubmitting(true);
    const createdIds: number[] = [];

    try {
      // Submit workers sequentially; roll back on failure
      for (const worker of workers) {
        const entry = await createFormworkEntry({
          date,
          projectId: projectId!,
          craftsmanId: worker.craftsmanId,
          days: 1,
          dailyWage: parseFloat(worker.dailyWage),
          extraAmount: parseFloat(worker.extraAmount || '0'),
          notes: worker.notes.trim() || undefined,
          status: 'submitted',
        });
        createdIds.push(entry.id);
      }

      // Submit supervisor expenses as project cost entries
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
      Alert.alert('نجاح', 'تم حفظ اليومية بنجاح', [
        { text: 'حسناً', onPress: () => router.back() },
      ]);
    } catch (err: any) {
      // Roll back any entries already created
      if (createdIds.length > 0) {
        await Promise.allSettled(createdIds.map(id => deleteFormworkEntry(id)));
      }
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

        {/* Project picker */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>المشروع *</Text>
          <View style={styles.chipContainer}>
            {projects?.filter(p => p.status === 'active').map(project => (
              <Pressable
                key={project.id}
                style={[
                  styles.chip,
                  {
                    backgroundColor: projectId === project.id ? colors.primary : colors.background,
                    borderColor: projectId === project.id ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setProjectId(project.id)}
              >
                <Text style={[
                  styles.chipText,
                  { color: projectId === project.id ? colors.primaryForeground : colors.foreground },
                ]}>
                  {project.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Date picker */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>تاريخ العمل *</Text>
          <DayPickerDropdown
            value={date}
            onSelect={setDate}
            placeholder="اختر تاريخ العمل"
          />
        </View>

        {/* Workers section */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>العمال *</Text>

          {workers.length > 0 && (
            <View style={{ marginBottom: 12 }}>
              {workers.map((w, i) => (
                <View
                  key={i}
                  style={[styles.workerRow, { backgroundColor: colors.background, borderColor: colors.border }]}
                >
                  <Feather name="user" size={16} color={colors.primary} style={{ marginLeft: 8 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.workerName, { color: colors.foreground }]}>{w.craftsmanName}</Text>
                    <Text style={[styles.workerWage, { color: colors.mutedForeground }]}>
                      اليومية: {w.dailyWage} د.أ
                      {parseFloat(w.extraAmount || '0') > 0 ? `  •  إضافي: ${w.extraAmount} د.أ` : ''}
                      {w.notes ? `  •  ${w.notes}` : ''}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => removeWorker(i)}
                    hitSlop={8}
                    style={[styles.removeBtn, { backgroundColor: colors.destructive + '1A' }]}
                  >
                    <Feather name="x" size={14} color={colors.destructive} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}

          <Pressable
            style={[styles.addWorkerBtn, { borderColor: colors.primary, backgroundColor: colors.primary + '10' }]}
            onPress={openAddWorkerModal}
          >
            <Feather name="plus" size={16} color={colors.primary} />
            <Text style={[styles.addWorkerText, { color: colors.primary }]}>إضافة عامل</Text>
          </Pressable>
        </View>

        {/* Summary */}
        {workers.length > 0 && (
          <View style={[styles.summaryBox, { backgroundColor: colors.muted, borderColor: colors.border }]}>
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>عدد العمال</Text>
              <Text style={[styles.summaryValue, { color: colors.foreground }]}>{workers.length}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>الإجمالي</Text>
              <Text style={[styles.summaryValue, { color: colors.primary, fontSize: 18 }]}>
                {totalAmount.toFixed(2)} د.أ
              </Text>
            </View>
          </View>
        )}

        {/* ── Supervisor Expenses ── */}
        <View style={styles.inputGroup}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <Text style={[styles.label, { color: colors.foreground, marginBottom: 0 }]}>مبالغ يدفعها المشرف</Text>
            <Pressable
              onPress={() => { setShowExpenseInput(v => !v); setExpenseAmount(''); setExpenseDesc(''); }}
              style={[styles.addWorkerBtn, { paddingHorizontal: 14, paddingVertical: 6, borderStyle: 'solid', borderRadius: 20 }]}
            >
              <Feather name={showExpenseInput ? 'x' : 'plus'} size={14} color={colors.primary} />
              <Text style={[styles.addWorkerText, { color: colors.primary, fontSize: 13 }]}>
                {showExpenseInput ? 'إلغاء' : 'إضافة'}
              </Text>
            </Pressable>
          </View>

          {/* Existing expenses */}
          {expenses.map((exp, i) => (
            <View key={i} style={[styles.workerRow, { backgroundColor: colors.background, borderColor: colors.border, marginBottom: 8 }]}>
              <Feather name="dollar-sign" size={16} color={colors.accent} style={{ marginLeft: 8 }} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.workerName, { color: colors.foreground }]}>{exp.description}</Text>
                <Text style={[styles.workerWage, { color: colors.mutedForeground }]}>{exp.amount} د.أ</Text>
              </View>
              <Pressable onPress={() => removeExpense(i)} hitSlop={8}
                style={[styles.removeBtn, { backgroundColor: colors.destructive + '1A' }]}>
                <Feather name="x" size={14} color={colors.destructive} />
              </Pressable>
            </View>
          ))}

          {/* New expense input */}
          {showExpenseInput && (
            <View style={[styles.workerRow, { backgroundColor: colors.background, borderColor: colors.primary, flexDirection: 'column', alignItems: 'stretch', gap: 10, padding: 12 }]}>
              <TextInput
                style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                value={expenseDesc}
                onChangeText={setExpenseDesc}
                placeholder="وصف المبلغ (مثال: وقود، أدوات...)"
                placeholderTextColor={colors.mutedForeground}
                textAlign="right"
              />
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, flex: 1 }]}
                  value={expenseAmount}
                  onChangeText={setExpenseAmount}
                  placeholder="المبلغ (د.أ)"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  textAlign="right"
                />
                <Pressable
                  onPress={addExpense}
                  style={[styles.button, { backgroundColor: colors.primary, paddingHorizontal: 20, height: 44 }]}
                >
                  <Text style={[styles.buttonText, { color: colors.primaryForeground, fontSize: 14 }]}>إضافة</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        {error && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        )}

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <Pressable
            style={[styles.button, { backgroundColor: submitting ? colors.muted : colors.primary, flex: 1 }]}
            onPress={handleCreate}
            disabled={submitting}
          >
            {submitting ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تقديم واعتماد</Text>
            )}
          </Pressable>
        </View>
      </View>

      {/* Add Worker Modal */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: 16 }}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>إضافة عامل</Text>
            <Pressable onPress={() => setModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اختر العامل *</Text>
            <View style={styles.chipContainer}>
              {filteredCraftsmen.filter(c => c.active !== false).map(craftsman => (
                <Pressable
                  key={craftsman.id}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: modalCraftsmanId === craftsman.id ? colors.primary : colors.background,
                      borderColor: modalCraftsmanId === craftsman.id ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => setModalCraftsmanId(craftsman.id)}
                >
                  <Text style={[
                    styles.chipText,
                    { color: modalCraftsmanId === craftsman.id ? colors.primaryForeground : colors.foreground },
                  ]}>
                    {craftsman.name}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اليومية (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={modalDailyWage}
              onChangeText={setModalDailyWage}
              placeholder="مثال: 25"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>مبلغ إضافي (د.أ)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={modalExtraAmount}
              onChangeText={setModalExtraAmount}
              placeholder="0 (اختياري)"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={modalNotes}
              onChangeText={setModalNotes}
              placeholder="ملاحظات اختيارية..."
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          {modalError && (
            <Text style={[styles.errorText, { color: colors.destructive }]}>{modalError}</Text>
          )}

          <Pressable
            style={[styles.button, { backgroundColor: colors.primary, marginTop: 16 }]}
            onPress={handleAddWorker}
          >
            <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>إضافة</Text>
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  inputGroup: { marginBottom: 20 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, fontSize: 16 },
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button: { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center' },
  workerRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 8 },
  workerName: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  workerWage: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 },
  removeBtn: { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  addWorkerBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderRadius: 8, paddingVertical: 12, borderStyle: 'dashed' },
  addWorkerText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  summaryBox: { borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 8 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  summaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
});
