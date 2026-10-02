import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { getGetSupervisorReportQueryKey, useGetSupervisorReport } from '@workspace/api-client-react';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { useColors } from '@/hooks/useColors';
import { format, parseISO } from 'date-fns';
import { ar } from 'date-fns/locale';

interface PourEntryItem {
  date: string;
  numDays: number;
  status: string;
  workers?: Array<{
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

export default function PourWorkerWagesScreen() {
  const colors = useColors();
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [appliedRange, setAppliedRange] = useState<{ from: string; to: string } | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);

  const queryParams = appliedRange ? { from: appliedRange.from, to: appliedRange.to } : undefined;
  const { data: report, isFetching, error } = useGetSupervisorReport(
    queryParams,
    {
      query: {
        enabled: appliedRange !== null,
        queryKey: getGetSupervisorReportQueryKey(queryParams),
      },
    },
  );

  const workerSummary = useMemo(() => {
    const entries = (report?.pourEntries ?? []) as PourEntryItem[];
    const totals = new Map<number, WorkerWageSummary>();

    for (const entry of entries) {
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
  }, [report?.pourEntries]);

  const totalWages = workerSummary.reduce((sum, worker) => sum + worker.totalWage, 0);

  const handleApplyFilters = () => {
    if (!draftFrom || !draftTo) {
      setFilterError('اختر تاريخ البداية وتاريخ النهاية');
      return;
    }
    if (draftFrom > draftTo) {
      setFilterError('تاريخ البداية يجب أن يكون قبل تاريخ النهاية أو مساويًا له');
      return;
    }

    setFilterError(null);
    setAppliedRange({ from: draftFrom, to: draftTo });
  };

  const formatJOD = (amount: number) =>
    `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <View style={[styles.filterCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.filterHeader}>
          <View style={[styles.filterIcon, { backgroundColor: colors.primary + '15' }]}>
            <Feather name="calendar" size={18} color={colors.primary} />
          </View>
          <View style={styles.filterTitleGroup}>
            <Text style={[styles.filterTitle, { color: colors.foreground }]}>الفترة الزمنية</Text>
            <Text style={[styles.filterCaption, { color: colors.mutedForeground }]}>
              اختر الفترة لحساب أجور الصب المعتمدة
            </Text>
          </View>
        </View>

        <View style={styles.dateRangeRow}>
          <View style={styles.dateField}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>من تاريخ</Text>
            <DayPickerDropdown
              value={draftFrom}
              onSelect={setDraftFrom}
              onClear={() => setDraftFrom('')}
              placeholder="اختر تاريخ البداية"
              daysBack={3650}
            />
          </View>
          <View style={styles.dateField}>
            <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
            <DayPickerDropdown
              value={draftTo}
              onSelect={setDraftTo}
              onClear={() => setDraftTo('')}
              placeholder="اختر تاريخ النهاية"
              daysBack={3650}
            />
          </View>
        </View>

        {filterError && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{filterError}</Text>
        )}

        <Pressable
          testID="apply-worker-wage-filters"
          style={[styles.applyButton, { backgroundColor: isFetching ? colors.muted : colors.primary }]}
          onPress={handleApplyFilters}
          disabled={isFetching}
        >
          {isFetching ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Feather name="filter" size={16} color={colors.primaryForeground} />
          )}
          <Text style={[styles.applyText, { color: colors.primaryForeground }]}>فلترة</Text>
        </Pressable>
      </View>

      {appliedRange && (
        <View style={[styles.rangeCaption, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="calendar" size={14} color={colors.mutedForeground} />
          <Text style={[styles.rangeText, { color: colors.mutedForeground }]}>
            {format(parseISO(appliedRange.from), 'dd MMM yyyy', { locale: ar })}
            {' — '}
            {format(parseISO(appliedRange.to), 'dd MMM yyyy', { locale: ar })}
          </Text>
        </View>
      )}

      {isFetching && !report ? (
        <View style={styles.stateCard}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.stateText, { color: colors.mutedForeground }]}>جارٍ حساب المستحقات</Text>
        </View>
      ) : error ? (
        <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="alert-circle" size={24} color={colors.destructive} />
          <Text style={[styles.stateText, { color: colors.destructive }]}>
            {error instanceof Error ? error.message : 'تعذر تحميل مستحقات العمال'}
          </Text>
        </View>
      ) : !appliedRange ? (
        <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="calendar" size={24} color={colors.mutedForeground} />
          <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
            اختر تاريخ البداية والنهاية ثم اضغط «فلترة»
          </Text>
        </View>
      ) : (
        <>
          <View style={[styles.totalCard, { backgroundColor: colors.primary }]}>
            <View style={styles.totalLabelRow}>
              <Feather name="users" size={18} color={colors.primaryForeground} />
              <Text style={[styles.totalLabel, { color: colors.primaryForeground }]}>إجمالي أجور العمال</Text>
            </View>
            <Text style={[styles.totalValue, { color: colors.primaryForeground }]}>{formatJOD(totalWages)}</Text>
            <Text style={[styles.totalHint, { color: colors.primaryForeground }]}>
              أجور الصبات المعتمدة خلال الفترة، دون خصم الدفعات
            </Text>
          </View>

          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>تفصيل الأجور حسب العامل</Text>
            <Text style={[styles.workerCount, { color: colors.mutedForeground }]}>
              {workerSummary.length} عامل
            </Text>
          </View>

          {workerSummary.length > 0 ? (
            workerSummary.map((worker) => (
              <View
                key={worker.craftsmanId}
                style={[styles.workerCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.workerHeader}>
                  <View style={[styles.workerIcon, { backgroundColor: colors.primary + '15' }]}>
                    <Feather name="user" size={17} color={colors.primary} />
                  </View>
                  <Text style={[styles.workerName, { color: colors.foreground }]}>{worker.craftsmanName}</Text>
                  <Text style={[styles.workerAmount, { color: colors.primary }]}>{formatJOD(worker.totalWage)}</Text>
                </View>
                <View style={[styles.workerMeta, { borderTopColor: colors.border }]}>
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    {worker.totalDays.toLocaleString('en-US', { maximumFractionDigits: 2 })} يوم
                  </Text>
                  <Text style={[styles.metaText, { color: colors.mutedForeground }]}>
                    {worker.pourCount} صبة
                  </Text>
                </View>
              </View>
            ))
          ) : (
            <View style={[styles.stateCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="users" size={24} color={colors.mutedForeground} />
              <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                لا توجد أجور عمال مسجلة في الصبات المعتمدة خلال هذه الفترة
              </Text>
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  filterCard: { borderWidth: 1, borderRadius: 16, padding: 14 },
  filterHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  filterIcon: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  filterTitleGroup: { flex: 1 },
  filterTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'left' },
  filterCaption: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2, textAlign: 'left' },
  dateRangeRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  dateField: { flex: 1 },
  fieldLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 5, textAlign: 'left' },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginTop: 10, textAlign: 'left' },
  applyButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 46, borderRadius: 10, marginTop: 14 },
  applyText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  rangeCaption: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, marginTop: 14, paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderRadius: 18 },
  rangeText: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  totalCard: { borderRadius: 16, padding: 18, marginTop: 14 },
  totalLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  totalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 28, marginTop: 8, textAlign: 'left' },
  totalHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 4, opacity: 0.88, textAlign: 'left' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 22, marginBottom: 10 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, textAlign: 'left' },
  workerCount: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  workerCard: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 9 },
  workerHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  workerIcon: { width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  workerName: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'left' },
  workerAmount: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  workerMeta: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, marginTop: 10, paddingTop: 8 },
  metaText: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  stateCard: { minHeight: 136, borderWidth: 1, borderRadius: 14, padding: 20, marginTop: 14, justifyContent: 'center', alignItems: 'center', gap: 8 },
  stateText: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center' },
});