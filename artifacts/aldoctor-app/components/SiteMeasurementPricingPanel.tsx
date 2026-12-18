import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetProjectSummaryQueryKey,
  getGetCraftsmanReportQueryKey,
  getListCostsQueryKey,
  getListProjectsQueryKey,
  getListSiteMeasurementsQueryKey,
  useManagerUpdateSiteMeasurement,
  usePriceSiteMeasurement,
  type Craftsman,
  type SiteMeasurement,
  type SiteMeasurementInput,
  type SiteMeasurementItem,
  type SiteMeasurementMethod,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { CraftsmanPicker } from '@/components/CraftsmanPicker';
import {
  DIMENSION_LABELS,
  METHODS,
  calculateQuantity,
  formatQty,
  formatAmount,
  methodInfo,
  numberFromText,
  unitLabel,
  type Dimension,
} from '@/lib/siteMeasurements';

type Props = { measurement: SiteMeasurement; craftsmen: Craftsman[] };
type MeasurementDraft = {
  key: string;
  name: string;
  method: SiteMeasurementMethod;
  length: string;
  width: string;
  height: string;
  quantity: string;
  repeat: string;
  deduction: string;
  unitPrice: string;
};

const numberText = (value: number | null | undefined) => value == null ? '' : String(value);
const rowFromItem = (item: SiteMeasurementItem, index: number): MeasurementDraft => ({
  key: `${index}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  name: item.name,
  method: item.method,
  length: numberText(item.length),
  width: numberText(item.width),
  height: numberText(item.height),
  quantity: numberText(item.quantity),
  repeat: item.repeat === 1 ? '' : String(item.repeat),
  deduction: item.deduction ? String(item.deduction) : '',
  unitPrice: item.unitPrice > 0 ? String(item.unitPrice) : '',
});

export function SiteMeasurementPricingPanel({ measurement, craftsmen }: Props) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const pricingMutation = usePriceSiteMeasurement();
  const managerUpdate = useManagerUpdateSiteMeasurement();
  const [unitPrices, setUnitPrices] = useState<string[]>(() =>
    measurement.items.map((item) => item.unitPrice > 0 ? String(item.unitPrice) : ''),
  );
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<MeasurementDraft[]>([]);
  const [craftsmanId, setCraftsmanId] = useState<number | null>(measurement.craftsmanId);
  const [error, setError] = useState<string | null>(null);

  const computed = useMemo(() => measurement.items.map((item, index) => {
    const unitPrice = numberFromText(unitPrices[index] ?? '');
    const amount = unitPrice !== null
      ? Math.round((item.calculatedQuantity * unitPrice + Number.EPSILON) * 1000) / 1000
      : null;
    return { item, unitPrice, amount };
  }), [measurement.items, unitPrices]);
  const total = computed.reduce((sum, row) => sum + (row.amount ?? 0), 0) + measurement.extrasTotal;
  const canSubmit = computed.length > 0 && computed.every((row) =>
    row.unitPrice !== null && row.unitPrice > 0 && Number.isFinite(row.unitPrice),
  ) && total > 0 && total <= 999_999_999;

  const draftRows = useMemo(() => rows.map((row) => {
    const calculatedQuantity = calculateQuantity({
      method: row.method,
      length: numberFromText(row.length),
      width: numberFromText(row.width),
      height: numberFromText(row.height),
      quantity: numberFromText(row.quantity),
      repeat: numberFromText(row.repeat),
      deduction: numberFromText(row.deduction),
    });
    const unitPrice = numberFromText(row.unitPrice);
    const amount = calculatedQuantity !== null && unitPrice !== null ? calculatedQuantity * unitPrice : null;
    return { ...row, calculatedQuantity, unitPriceInput: row.unitPrice, unitPrice, amount };
  }), [rows]);
  const editTotal = draftRows.reduce((sum, row) => sum + (row.amount ?? 0), 0) + measurement.extrasTotal;

  const invalidate = async (additionalCraftsmanId?: number | null) => {
    const craftsmanIds = [...new Set([measurement.craftsmanId, additionalCraftsmanId]
      .filter((id): id is number => id !== null && id !== undefined))];
    return Promise.all([
      queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(measurement.projectId) }),
      queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(measurement.projectId) }),
      queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() }),
      ...craftsmanIds.map((id) =>
        queryClient.invalidateQueries({ queryKey: getGetCraftsmanReportQueryKey(id) }),
      ),
    ]);
  };

  const startEditing = () => {
    setRows(measurement.items.map(rowFromItem));
    setCraftsmanId(measurement.craftsmanId);
    setError(null);
    setEditing(true);
  };
  const updateRow = (key: string, patch: Partial<MeasurementDraft>) => {
    setRows((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
  };
  const addRow = () => {
    const method: SiteMeasurementMethod = 'area';
    setRows((current) => [...current, {
      key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: '',
      method,
      length: '',
      width: '',
      height: '',
      quantity: '',
      repeat: '',
      deduction: '',
      unitPrice: '',
    }]);
  };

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
            { id: measurement.id, data: { unitPrices: computed.map((row) => row.unitPrice!) } },
            {
              onSuccess: async (saved) => {
                setUnitPrices(saved.items.map((item) => item.unitPrice > 0 ? String(item.unitPrice) : ''));
                  await invalidate(saved.craftsmanId);
              },
              onError: (mutationError: Error) => setError(mutationError.message || 'تعذر حفظ الأسعار وترحيل الكيل.'),
            },
          ),
        },
      ],
    );
  };

  const buildInput = (): SiteMeasurementInput | null => {
    if (!measurement.title.trim() || !measurement.trade.trim() || draftRows.length === 0) return null;
    const items: SiteMeasurementInput['items'] = [];
    for (const row of draftRows) {
      if (!row.name.trim() || row.calculatedQuantity === null) return null;
      const info = methodInfo(row.method);
      const dimension = (dim: Dimension, value: string) => info.dims.includes(dim) ? numberFromText(value) : null;
      items.push({
        name: row.name.trim(),
        method: row.method,
        length: dimension('length', row.length),
        width: dimension('width', row.width),
        height: dimension('height', row.height),
        quantity: dimension('quantity', row.quantity),
        repeat: info.repeat ? numberFromText(row.repeat) ?? 1 : 1,
        deduction: info.deduction ? numberFromText(row.deduction) ?? 0 : 0,
        unitPrice: row.unitPriceInput.trim() ? numberFromText(row.unitPriceInput) ?? 0 : 0,
      });
    }
    return {
      date: measurement.date.slice(0, 10),
      trade: measurement.trade,
      title: measurement.title,
      items,
      extras: measurement.extras,
      notes: measurement.notes,
      craftsmanId,
      addToProjectCosts: false,
    };
  };

  const saveMeasurement = () => {
    setError(null);
    const data = buildInput();
    if (!data) {
      setError('أكمل اسم كل بند وأدخل جميع الأبعاد المطلوبة بقيم أكبر من صفر.');
      return;
    }
    if (measurement.costId !== null && draftRows.some((row) => row.unitPrice === null || row.unitPrice <= 0)) {
      setError('أدخل سعر الوحدة لكل بند جديد في الكيل المرحّل.');
      return;
    }
    const resultTotal = measurement.costId !== null ? editTotal : 0;
    const confirmText = measurement.costId !== null
      ? `سيصبح إجمالي الكيل ${formatAmount(resultTotal)}. سيُحدّث مصروف المشروع وحساب الصنايعي المرتبطان معًا.`
      : 'سيتم حفظ الكميات الجديدة دون ترحيلها إلى المصروفات. هل تريد المتابعة؟';
    Alert.alert('تأكيد تعديل الكيل', confirmText, [
      { text: 'مراجعة', style: 'cancel' },
      {
        text: 'تأكيد الحفظ',
        onPress: () => managerUpdate.mutate(
          { id: measurement.id, data },
          {
            onSuccess: async (saved) => {
              setRows(saved.items.map(rowFromItem));
              setUnitPrices(saved.items.map((item) => item.unitPrice > 0 ? String(item.unitPrice) : ''));
              setEditing(false);
               setCraftsmanId(saved.craftsmanId);
               await invalidate(saved.craftsmanId);
            },
            onError: (mutationError: Error) => setError(mutationError.message || 'تعذر تعديل الكيل. لم يتم حفظ التعديل.'),
          },
        ),
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background, borderColor: colors.border }]}>
      {editing ? (
        <>
          <View style={styles.editHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>تعديل جدول الكيل</Text>
              <Text style={[styles.formula, { color: colors.mutedForeground }]}>
                {measurement.costId !== null ? 'الأسعار الحالية محفوظة، والأسعار الجديدة لا تُحدد تلقائيًا.' : 'تعديل المدير لا يرحّل الكميات قبل التسعير.'}
              </Text>
            </View>
            <Pressable onPress={() => { setEditing(false); setError(null); }} testID={`site-measurement-edit-cancel-${measurement.id}`} accessibilityRole="button" accessibilityLabel="إلغاء تعديل الكيل">
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={[styles.dimensionLabel, { color: colors.mutedForeground }]}>الصنايعي المستحق لقيمة هذه الكيالة</Text>
            <CraftsmanPicker
              craftsmen={craftsmen}
              selectedId={craftsmanId}
              onSelect={setCraftsmanId}
              disabled={managerUpdate.isPending}
            />
          </View>
          <View style={[styles.tableHeader, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Text style={[styles.tableHeaderText, { flex: 1.4, color: colors.mutedForeground }]}>البند</Text>
            <Text style={[styles.tableHeaderText, { flex: 2, color: colors.mutedForeground }]}>الأبعاد / طريقة القياس</Text>
            <Text style={[styles.tableHeaderText, { flex: 0.8, color: colors.mutedForeground }]}>الكمية</Text>
          </View>
          {draftRows.map((row, index) => {
            const info = methodInfo(row.method);
            return (
              <View key={row.key} style={[styles.editRow, { borderColor: colors.border, backgroundColor: colors.card }]}>
                <View style={styles.editRowTop}>
                  <Text style={[styles.rowNumber, { color: colors.primary }]}>{index + 1}</Text>
                  {draftRows.length > 1 ? (
                    <Pressable onPress={() => setRows((current) => current.filter((item) => item.key !== row.key))}
                      accessibilityRole="button" accessibilityLabel={`حذف البند ${index + 1}`} testID={`site-measurement-remove-${measurement.id}-${index}`}>
                      <Feather name="trash-2" size={16} color={colors.destructive} />
                    </Pressable>
                  ) : null}
                </View>
                <TextInput
                  value={row.name}
                  onChangeText={(value) => updateRow(row.key, { name: value })}
                  placeholder="اسم البند أو الغرفة"
                  placeholderTextColor={colors.mutedForeground}
                  textAlign="right"
                  style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
                  accessibilityLabel={`اسم بند القياس ${index + 1}`}
                />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.methodList}>
                  {METHODS.map((method) => {
                    const active = method.value === row.method;
                    return (
                      <Pressable key={method.value} onPress={() => updateRow(row.key, { method: method.value })}
                        style={[styles.methodChip, { backgroundColor: active ? colors.primary + '16' : colors.background, borderColor: active ? colors.primary : colors.border }]}
                        accessibilityRole="button" accessibilityLabel={`طريقة القياس: ${method.short}`}>
                        <Text style={[styles.methodText, { color: active ? colors.primary : colors.foreground }]}>{method.short}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <Text style={[styles.formula, { color: colors.mutedForeground }]}>{info.formula} · {info.unitLabel}</Text>
                <View style={styles.dimensionGrid}>
                  {info.dims.map((dim) => (
                    <View key={dim} style={styles.dimensionCell}>
                      <Text style={[styles.dimensionLabel, { color: colors.mutedForeground }]}>{dim === 'quantity' ? (row.method === 'stair_steps' ? 'عدد الدرجات' : 'العدد') : DIMENSION_LABELS[dim]}</Text>
                      <TextInput
                        value={row[dim]}
                        onChangeText={(value) => updateRow(row.key, { [dim]: value })}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={colors.mutedForeground}
                        textAlign="center"
                        style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]}
                        accessibilityLabel={`${DIMENSION_LABELS[dim]} للبند ${index + 1}`}
                      />
                    </View>
                  ))}
                </View>
                {info.repeat ? (
                  <View style={styles.dimensionCell}>
                    <Text style={[styles.dimensionLabel, { color: colors.mutedForeground }]}>عدد التكرار (اختياري)</Text>
                    <TextInput value={row.repeat} onChangeText={(value) => updateRow(row.key, { repeat: value })}
                      keyboardType="decimal-pad" placeholder="١" placeholderTextColor={colors.mutedForeground} textAlign="center"
                      style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
                  </View>
                ) : null}
                {info.deduction ? (
                  <View style={styles.dimensionCell}>
                    <Text style={[styles.dimensionLabel, { color: colors.mutedForeground }]}>خصم الفتحات (م²)</Text>
                    <TextInput value={row.deduction} onChangeText={(value) => updateRow(row.key, { deduction: value })}
                      keyboardType="decimal-pad" placeholder="٠" placeholderTextColor={colors.mutedForeground} textAlign="center"
                      style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
                  </View>
                ) : null}
                {measurement.costId !== null ? (
                  <View style={styles.priceLine}>
                    <Text style={[styles.dimensionLabel, { color: colors.mutedForeground }]}>سعر الوحدة</Text>
                    <TextInput value={row.unitPriceInput} onChangeText={(value) => updateRow(row.key, { unitPrice: value })}
                      keyboardType="decimal-pad" placeholder="أدخل السعر" placeholderTextColor={colors.mutedForeground} textAlign="center"
                      style={[styles.priceInput, { backgroundColor: colors.background, borderColor: colors.border, color: colors.foreground }]} />
                  </View>
                ) : null}
                <View style={[styles.rowTotal, { borderTopColor: colors.border }]}>
                  <Text style={[styles.rowTotalLabel, { color: colors.mutedForeground }]}>الناتج</Text>
                  <Text style={[styles.rowTotalValue, { color: row.quantity === null ? colors.mutedForeground : colors.primary }]}>
                    {row.calculatedQuantity === null ? 'أكمل الأبعاد' : `${formatQty(row.calculatedQuantity)} ${info.unitLabel}`}
                  </Text>
                  {measurement.costId !== null ? (
                    <Text style={[styles.amount, { color: colors.foreground }]}>{row.amount === null ? '—' : formatAmount(row.amount)}</Text>
                  ) : null}
                </View>
              </View>
            );
          })}
          <Pressable onPress={addRow} style={[styles.addButton, { borderColor: colors.primary }]} accessibilityRole="button" testID={`site-measurement-add-row-${measurement.id}`}>
            <Feather name="plus" size={16} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>إضافة بند</Text>
          </Pressable>
          <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.totalLabel, { color: colors.foreground }]}>الإجمالي بعد التعديل</Text>
            <Text style={[styles.total, { color: colors.primary }]}>{measurement.costId !== null ? formatAmount(editTotal) : 'بانتظار التسعير'}</Text>
          </View>
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
          <Pressable onPress={saveMeasurement} disabled={managerUpdate.isPending}
            style={[styles.submitButton, { backgroundColor: managerUpdate.isPending ? colors.muted : colors.primary }]}
            accessibilityRole="button" accessibilityLabel="تأكيد تعديل الكيل" testID={`site-measurement-save-edit-${measurement.id}`}>
            {managerUpdate.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Feather name="check" size={16} color={colors.primaryForeground} />}
            <Text style={[styles.submitText, { color: colors.primaryForeground }]}>تأكيد التعديل</Text>
          </Pressable>
        </>
      ) : (
        <>
          <View style={styles.actionHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>جدول الكميات والأسعار</Text>
              <Text style={[styles.formula, { color: colors.mutedForeground }]}>
                {measurement.costId !== null ? 'يمكن تعديل الكيل والأسعار حتى بعد الترحيل.' : 'الكميات غير المرحلة لا تدخل في مصاريف المشروع.'}
              </Text>
            </View>
            <Pressable onPress={startEditing} style={[styles.editButton, { borderColor: colors.border, backgroundColor: colors.card }]}
              accessibilityRole="button" accessibilityLabel="تعديل جدول الكيل" testID={`site-measurement-edit-${measurement.id}`}>
              <Feather name="edit-2" size={14} color={colors.primary} />
              <Text style={[styles.editButtonText, { color: colors.primary }]}>تعديل</Text>
            </Pressable>
          </View>
          <View style={[styles.tableHeader, { borderColor: colors.border, backgroundColor: colors.card }]}>
            <Text style={[styles.tableHeaderText, { flex: 1.3, color: colors.mutedForeground }]}>البند</Text>
            <Text style={[styles.tableHeaderText, { flex: 1, color: colors.mutedForeground }]}>الكمية</Text>
            <Text style={[styles.tableHeaderText, { flex: 1, color: colors.mutedForeground }]}>السعر / الوحدة</Text>
            <Text style={[styles.tableHeaderText, { flex: 1, color: colors.mutedForeground }]}>الإجمالي</Text>
          </View>
          {measurement.items.map((item, index) => (
            <View key={`${measurement.id}-${index}`} style={[styles.priceItem, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1.3, gap: 2 }}>
                <Text style={[styles.itemName, { color: colors.foreground }]} numberOfLines={2}>{item.name}</Text>
                <Text style={[styles.formula, { color: colors.mutedForeground }]}>{methodInfo(item.method).short} · {item.length ?? '—'} × {item.width ?? '—'} × {item.height ?? '—'}</Text>
              </View>
              <Text style={[styles.quantity, { flex: 1, color: colors.foreground }]}>{formatQty(item.calculatedQuantity)} {unitLabel(item.unit)}</Text>
              {measurement.costId === null ? (
                <TextInput
                  testID={`site-measurement-price-${measurement.id}-${index}`}
                  accessibilityLabel={`سعر ${item.name} لكل ${unitLabel(item.unit)}`}
                  value={unitPrices[index] ?? ''}
                  onChangeText={(value) => setUnitPrices((current) => current.map((price, priceIndex) => priceIndex === index ? value : price))}
                  keyboardType="decimal-pad" textAlign="center" placeholder="0.00" placeholderTextColor={colors.mutedForeground}
                  style={[styles.priceInput, { flex: 1, backgroundColor: colors.card, borderColor: colors.border, color: colors.foreground }]}
                />
              ) : (
                <Text style={[styles.amount, { flex: 1, color: colors.mutedForeground }]}>{formatAmount(item.unitPrice)}</Text>
              )}
              <Text style={[styles.amount, { flex: 1, color: colors.primary }]}>
                {measurement.costId !== null ? formatAmount(item.amount) : computed[index]?.amount === null ? '—' : formatAmount(computed[index]?.amount ?? 0)}
              </Text>
            </View>
          ))}
          {measurement.extrasTotal > 0 ? (
            <View style={styles.extraRow}>
              <Text style={[styles.formula, { color: colors.mutedForeground }]}>مبالغ إضافية محفوظة</Text>
              <Text style={[styles.amount, { color: colors.foreground }]}>{formatAmount(measurement.extrasTotal)}</Text>
            </View>
          ) : null}
          <View style={[styles.totalRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.totalLabel, { color: colors.foreground }]}>{measurement.costId !== null ? 'الإجمالي المرحّل' : 'الإجمالي بعد التسعير'}</Text>
            <Text style={[styles.total, { color: colors.primary }]}>{formatAmount(measurement.costId !== null ? measurement.total : total)}</Text>
          </View>
          {measurement.costId === null ? (
            <View style={[styles.pendingNotice, { backgroundColor: colors.accent + '12', borderColor: colors.accent + '35' }]}>
              <Feather name="clock" size={14} color={colors.accent} />
              <Text style={[styles.noticeText, { color: colors.foreground }]}>بانتظار تسعير المدير</Text>
            </View>
          ) : (
            <View style={[styles.pendingNotice, { backgroundColor: colors.accent + '12', borderColor: colors.accent + '35' }]}>
              <Feather name="check-circle" size={14} color={colors.accent} />
              <Text style={[styles.noticeText, { color: colors.foreground }]}>
                {measurement.craftsmanName ? `المصروف مرتبط بحساب ${measurement.craftsmanName}` : 'المصروف مسجل في المشروع'}
              </Text>
            </View>
          )}
          {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
          {measurement.costId === null ? (
            <Pressable
              testID={`site-measurement-price-submit-${measurement.id}`}
              accessibilityRole="button" accessibilityLabel="اعتماد الأسعار وترحيل الكيل"
              disabled={pricingMutation.isPending || !canSubmit}
              onPress={submitPricing}
              style={[styles.submitButton, { backgroundColor: pricingMutation.isPending || !canSubmit ? colors.muted : colors.primary }]}
            >
              {pricingMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Feather name="check" size={16} color={canSubmit ? colors.primaryForeground : colors.mutedForeground} />}
              <Text style={[styles.submitText, { color: canSubmit ? colors.primaryForeground : colors.mutedForeground }]}>اعتماد الأسعار وترحيل المصروف</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 12, marginTop: 10, padding: 10, gap: 8 },
  actionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  formula: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', lineHeight: 15 },
  editButton: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 4 },
  editButtonText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  tableHeader: { flexDirection: 'row', gap: 5, borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 6 },
  tableHeaderText: { fontFamily: 'Cairo_600SemiBold', fontSize: 9, textAlign: 'center' },
  priceItem: { flexDirection: 'row', alignItems: 'center', gap: 5, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  itemName: { fontFamily: 'Cairo_700Bold', fontSize: 10, textAlign: 'right' },
  quantity: { fontFamily: 'Cairo_600SemiBold', fontSize: 9, textAlign: 'center' },
  amount: { fontFamily: 'Cairo_700Bold', fontSize: 9, textAlign: 'center' },
  extraRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  totalLabel: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  total: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  pendingNotice: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, borderWidth: 1, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 5 },
  noticeText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  submitButton: { minHeight: 42, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 8 },
  submitText: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'center' },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  editRow: { borderWidth: 1, borderRadius: 10, padding: 8, gap: 7 },
  editRowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowNumber: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  input: { minHeight: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, fontFamily: 'Cairo_400Regular', fontSize: 12 },
  methodList: { gap: 5 },
  methodChip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 8, paddingVertical: 5 },
  methodText: { fontFamily: 'Cairo_600SemiBold', fontSize: 9 },
  dimensionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dimensionCell: { flex: 1, minWidth: 78, gap: 3 },
  dimensionLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 9, textAlign: 'right' },
  priceLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  priceInput: { minWidth: 76, minHeight: 36, borderWidth: 1, borderRadius: 8, paddingHorizontal: 6, fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  rowTotal: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTotalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10 },
  rowTotalValue: { flex: 1, fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right' },
  addButton: { minHeight: 38, borderWidth: 1, borderStyle: 'dashed', borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5 },
  actionText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
});
