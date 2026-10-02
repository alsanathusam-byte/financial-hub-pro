import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { ProjectPickerDropdown } from '@/components/ProjectPickerDropdown';
import { useCreatePourEntry, useListCraftsmen, useListProjects } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetSupervisorReportQueryKey, getListPourEntriesQueryKey } from '@workspace/api-client-react';

const POUR_WORKER_CATEGORY = 'صب';

interface SelectedWorker {
  craftsmanId: number;
  dailyWage: string;
}

export default function NewPourEntry() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();

  const createMutation = useCreatePourEntry();
  const { data: projects } = useListProjects();
  const { data: allCraftsmen } = useListCraftsmen();
  const workers = useMemo(
    () => (allCraftsmen ?? []).filter((craftsman) => craftsman.category === POUR_WORKER_CATEGORY && craftsman.active),
    [allCraftsmen],
  );

  const [projectId, setProjectId] = useState<number | null>(null);
  const [date, setDate] = useState(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
  const [selectedWorkers, setSelectedWorkers] = useState<Record<number, SelectedWorker>>({});
  const [description, setDescription] = useState('');
  const [extraCost, setExtraCost] = useState('');
  const [extraDescription, setExtraDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const selectedWorkerList = Object.values(selectedWorkers);
  const workerCost = Number(
    selectedWorkerList.reduce((sum, worker) => sum + (Number(worker.dailyWage) || 0), 0).toFixed(3),
  );
  const parsedExtraCost = extraCost.trim() ? Number(extraCost) : 0;
  const extraCostValue = Number.isFinite(parsedExtraCost) && parsedExtraCost >= 0 ? parsedExtraCost : 0;
  const totalCost = Number((workerCost + extraCostValue).toFixed(3));

  const toggleWorker = (craftsmanId: number) => {
    setSelectedWorkers((current) => {
      if (current[craftsmanId]) {
        const next = { ...current };
        delete next[craftsmanId];
        return next;
      }
      const craftsman = workers.find((candidate) => candidate.id === craftsmanId);
      return {
        ...current,
        [craftsmanId]: {
          craftsmanId,
          dailyWage: craftsman?.defaultDailyWage != null ? String(craftsman.defaultDailyWage) : '',
        },
      };
    });
  };

  const handleCreate = () => {
    setError(null);

    if (!projectId) {
      setError('الرجاء اختيار المشروع');
      return;
    }

    if (selectedWorkerList.length === 0) {
      setError('الرجاء اختيار عامل واحد على الأقل');
      return;
    }

    const extraExpenseAmount = extraCost.trim() ? Number(extraCost) : 0;
    if (!Number.isFinite(extraExpenseAmount) || extraExpenseAmount < 0) {
      setError('أدخل مبلغ المصروف الإضافي بصورة صحيحة');
      return;
    }

    for (const worker of selectedWorkerList) {
      const wage = Number(worker.dailyWage);
      if (!Number.isFinite(wage) || wage <= 0) {
        setError('الرجاء إدخال يومية صحيحة لكل عامل');
        return;
      }
    }

    if (!description.trim()) {
      setError('الرجاء إدخال وصف الصبة');
      return;
    }

    createMutation.mutate(
      {
        data: {
          date,
          projectId,
          numDays: 1,
          numWorkers: selectedWorkerList.length,
          cost: totalCost,
          extraCost: extraExpenseAmount,
          extraDescription: extraDescription.trim() || undefined,
          workers: selectedWorkerList.map((worker) => ({
            craftsmanId: worker.craftsmanId,
            dailyWage: Number(worker.dailyWage),
          })),
          description: description.trim(),
          status: 'submitted',
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListPourEntriesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
          Alert.alert('نجاح', 'تم حفظ يومية الصب بنجاح', [
            { text: 'حسناً', onPress: () => router.back() },
          ]);
        },
        onError: (err) => setError(err.message || 'فشل حفظ اليومية'),
      }
    );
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
          <ProjectPickerDropdown
            value={projectId}
            onSelect={setProjectId}
            projects={(projects ?? []).filter(p => p.status === 'active')}
            placeholder="اختر المشروع"
          />
        </View>

        {/* Date picker */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>تاريخ الصبة *</Text>
          <DayPickerDropdown
            value={date}
            onSelect={setDate}
            placeholder="اختر تاريخ الصبة"
          />
        </View>

        {/* Description */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>وصف الصبة *</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={description}
            onChangeText={setDescription}
            placeholder="مثال: صبة عقدة الطابق الأول"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
          />
        </View>

        {/* Workers and daily wages */}
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>
            عمال الصب * {selectedWorkerList.length > 0 ? `(${selectedWorkerList.length} محدد)` : ''}
          </Text>
          {workers.length === 0 ? (
            <View style={[styles.emptyWorkers, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Cairo_400Regular', textAlign: 'center' }}>
                لا يوجد عمال صب مسجلون
              </Text>
              <Pressable onPress={() => router.push('/(pour_supervisor)/workers')} style={styles.manageWorkersButton}>
                <Feather name="user-plus" size={16} color={colors.primary} />
                <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold' }}>إضافة عمال</Text>
              </Pressable>
            </View>
          ) : (
            workers.map((worker) => {
              const selected = selectedWorkers[worker.id];
              return (
                <View
                  key={worker.id}
                  style={[
                    styles.workerCard,
                    {
                      backgroundColor: selected ? colors.primary + '0C' : colors.background,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Pressable
                    testID={`pour-worker-${worker.id}`}
                    style={styles.workerHeader}
                    onPress={() => toggleWorker(worker.id)}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        { backgroundColor: selected ? colors.primary : 'transparent', borderColor: selected ? colors.primary : colors.border },
                      ]}
                    >
                      {selected && <Feather name="check" size={13} color={colors.primaryForeground} />}
                    </View>
                    <Text style={[styles.workerName, { color: colors.foreground }]}>{worker.name}</Text>
                    {worker.defaultDailyWage != null && !selected && (
                      <Text style={[styles.defaultWage, { color: colors.mutedForeground }]}>
                        {worker.defaultDailyWage} د.أ
                      </Text>
                    )}
                  </Pressable>
                  {selected && (
                    <View style={[styles.wageField, { borderTopColor: colors.border }]}>
                      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>الأجرة اليومية (د.أ) *</Text>
                      <TextInput
                        testID={`pour-worker-wage-${worker.id}`}
                        style={[styles.workerInput, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                        value={selected.dailyWage}
                        onChangeText={(value) =>
                          setSelectedWorkers((current) => ({
                            ...current,
                            [worker.id]: { ...current[worker.id]!, dailyWage: value },
                          }))
                        }
                        keyboardType="decimal-pad"
                        textAlign="right"
                        placeholder="0"
                        placeholderTextColor={colors.mutedForeground}
                      />
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>مصروف إضافي (د.أ) — اختياري</Text>
          <TextInput
            testID="pour-extra-cost"
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={extraCost}
            onChangeText={setExtraCost}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>وصف المصروف — اختياري</Text>
          <TextInput
            testID="pour-extra-description"
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={extraDescription}
            onChangeText={setExtraDescription}
            placeholder="مثال: نقل أو مياه"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
          />
        </View>

        <View style={[styles.totalCard, { backgroundColor: colors.muted, borderColor: colors.border }]}>
          <Text style={[styles.totalBreakdown, { color: colors.mutedForeground }]}>
            أجور العمال: {workerCost.toFixed(2)} د.أ
          </Text>
          {extraCostValue > 0 && (
            <Text style={[styles.totalBreakdown, { color: colors.mutedForeground }]}>
              مصروف إضافي: {extraCostValue.toFixed(2)} د.أ
            </Text>
          )}
          <Text style={[styles.totalLabel, { color: colors.mutedForeground, marginTop: 4 }]}>إجمالي تكلفة الصبة</Text>
          <Text style={[styles.totalValue, { color: colors.primary }]}>{totalCost.toFixed(2)} د.أ</Text>
          <Text style={[styles.totalHint, { color: colors.mutedForeground }]}>أجور العمال + المصروف الإضافي</Text>
        </View>

        {error && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        )}

        <View style={{ marginTop: 16 }}>
          <Pressable
            style={[styles.button, { backgroundColor: createMutation.isPending ? colors.muted : colors.primary }]}
            onPress={handleCreate}
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل الصبة</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  inputGroup: { marginBottom: 20 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, fontSize: 16 },
  workerCard: { borderWidth: 1.5, borderRadius: 12, marginBottom: 8, overflow: 'hidden' },
  workerHeader: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 10 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, justifyContent: 'center', alignItems: 'center' },
  workerName: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'left' },
  defaultWage: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  wageField: { borderTopWidth: 1, padding: 12 },
  fieldLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 5, textAlign: 'left' },
  workerInput: { fontFamily: 'Cairo_400Regular', height: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  emptyWorkers: { borderWidth: 1, borderRadius: 12, padding: 16, gap: 10 },
  manageWorkersButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
  totalCard: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 8, alignItems: 'center' },
  totalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  totalBreakdown: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 22, marginTop: 4 },
  totalHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 4 },
  button: { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center' },
});
