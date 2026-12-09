import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetProjectSummaryQueryKey,
  getListProjectsQueryKey,
  getListSiteMeasurementsQueryKey,
  usePriceSiteMeasurement,
  type SiteMeasurement,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { formatQty, formatAmount, unitLabel, dimensionSummary, numberFromText } from '@/lib/siteMeasurements';

type Props = {
  measurement: SiteMeasurement;
};

export function SiteMeasurementPricingPanel({ measurement }: Props) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const pricingMutation = usePriceSiteMeasurement();
  const [unitPrices, setUnitPrices] = useState<string[]>(() =>
    measurement.items.map((item) => item.unitPrice > 0 ? String(item.unitPrice) : ''),
  );
  const [error, setError] = useState<string | null>(null);

  const computed = useMemo(() => measurement.items.map((item, index) => {
    const unitPrice = numberFromText(unitPrices[index] ?? '');
    const amount = unitPrice !== null ? Math.round((item.calculatedQuantity * unitPrice + Number.EPSILON) * 1000) / 1000 : null;
    return { item, unitPrice, amount };
  }), [measurement.items, unitPrices]);
  const total = computed.reduce((sum, row) => sum + (row.amount ?? 0), 0) + measurement.extrasTotal;
  const canSubmit = computed.length > 0 && computed.every((row) =>
    row.unitPrice !== null && row.unitPrice > 0 && Number.isFinite(row.unitPrice),
  ) && total > 0 && total <= 999_999_999;

  const submitPricing = () => {
    setError(null);
    if (!canSubmit) {
      setError('أدخل سعرًا أكبر من صفر لكل بند.');
      return;
    }
    Alert.alert(
      'تأكيد تسعير الكيل',
      `سيُسجل إجمالي ${formatAmount(total)} تلقائيًا ضمن مصاريف المشروع${measurement.craftsmanName ? ` ومستحقات ${measurement.craftsmanName}` : ''}.`,
      [
        { text: 'مراجعة الأسعار', style: 'cancel' },
        {
          text: 'تسعير وترحيل',
          onPress: () => pricingMutation.mutate(
            {
              id: measurement.id,
              data: { unitPrices: computed.map((row) => row.unitPrice!) },
            },
            {
              onSuccess: async () => {
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(measurement.projectId) }),
                  queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(measurement.projectId) }),
                  queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() }),
                ]);
              },
              onError: (mutationError: Error) => setError(mutationError.message || 'تعذر حفظ الأسعار وترحيل الكيل.'),
            },
          ),
        },
      ],
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background, borderColor: colors.border }]}>
      {measurement.costId !== null ? (
        <View style={styles.postedRow}>
          <View style={styles.status}>
            <Feather name="check-circle" size={16} color={colors.accent} />
            <Text style={[styles.statusText, { color: colors.accent }]}>
              {measurement.craftsmanName ? `رُحّل للمشروع وحساب ${measurement.craftsmanName}` : 'رُحّل إلى مصاريف المشروع'}
            </Text>
          </View>
          <Text style={[styles.total, { color: colors.primary }]}>{formatAmount(measurement.total)}</Text>
        </View>
      ) : (
        <>
          <View style={[styles.pendingNotice, { backgroundColor: colors.accent + '12', borderColor: colors.accent + '35' }]}>
            <Feather name="clock" size={15} color={colors.accent} />
            <Text style={[styles.noticeText, { color: colors.foreground }]}>بانتظار تسعير المدير</Text>
          </View>
          {computed.map(({ item, unitPrice, amount }, index) => (
            <View key={`${measurement.id}-${index}`} style={[styles.item, { borderBottomColor: colors.border }]}>
              <View style={styles.itemHeader}>
                <Text style={[styles.itemName, { color: colors.foreground }]}>{item.name}</Text>
                <Text style={[styles.quantity, { color: colors.mutedForeground }]}>
                  {formatQty(item.calculatedQuantity)} {unitLabel(item.unit)}
                </Text>
              </View>
              <Text style={[styles.formula, { color: colors.mutedForeground }]}>{dimensionSummary(item)}</Text>
              <View style={styles.priceRow}>
                <Text style={[styles.unit, { color: colors.mutedForeground }]}>سعر الوحدة ({unitLabel(item.unit)})</Text>
                <TextInput
                  testID={`site-measurement-price-${measurement.id}-${index}`}
                  accessibilityLabel={`سعر ${item.name} لكل ${unitLabel(item.unit)}`}
                  value={unitPrices[index] ?? ''}
                  onChangeText={(value) => setUnitPrices((current) =>
                    current.map((price, priceIndex) => priceIndex === index ? value : price),
                  )}
                  keyboardType="decimal-pad"
                  textAlign="center"
                  placeholder="0.00"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.priceInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
                />
                <Text style={[styles.amount, { color: colors.primary }]}>
                  {amount === null ? '—' : formatAmount(amount)}
                </Text>
              </View>
            </View>
          ))}
          {measurement.extrasTotal > 0 && (
            <View style={styles.extraRow}>
              <Text style={[styles.unit, { color: colors.mutedForeground }]}>إضافات سابقة</Text>
              <Text style={[styles.amount, { color: colors.foreground }]}>{formatAmount(measurement.extrasTotal)}</Text>
            </View>
          )}
          <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.totalLabel, { color: colors.foreground }]}>الإجمالي بعد التسعير</Text>
            <Text style={[styles.total, { color: colors.primary }]}>{formatAmount(total)}</Text>
          </View>
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
          <Pressable
            testID={`site-measurement-price-submit-${measurement.id}`}
            accessibilityRole="button"
            accessibilityLabel="اعتماد الأسعار وترحيل الكيل"
            disabled={pricingMutation.isPending}
            onPress={submitPricing}
            style={[
              styles.submitButton,
              { backgroundColor: pricingMutation.isPending || !canSubmit ? colors.muted : colors.primary },
            ]}
          >
            {pricingMutation.isPending
              ? <ActivityIndicator color={colors.primaryForeground} />
              : <>
                  <Feather name="check" size={17} color={canSubmit ? colors.primaryForeground : colors.mutedForeground} />
                  <Text style={[styles.submitText, { color: canSubmit ? colors.primaryForeground : colors.mutedForeground }]}>
                    اعتماد الأسعار وترحيل المصروف
                  </Text>
                </>}
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 12, marginTop: 10, padding: 10 },
  pendingNotice: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderWidth: 1, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 6 },
  noticeText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  item: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 9, gap: 4 },
  itemHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  itemName: { flex: 1, fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  quantity: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  formula: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 4 },
  unit: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  priceInput: { width: 86, height: 38, borderWidth: 1, borderRadius: 8, fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  amount: { minWidth: 78, fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'left' },
  extraRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 9 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 8 },
  totalLabel: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  total: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 6 },
  submitButton: { minHeight: 42, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 10, paddingHorizontal: 8 },
  submitText: { fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'center' },
  postedRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  statusText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11, textAlign: 'right' },
});
