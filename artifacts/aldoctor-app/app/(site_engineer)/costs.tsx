import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import { useCreateCost, useDeleteCost, useListCosts, useListProjects, getListCostsQueryKey, getListProjectsQueryKey } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useColors } from '@/hooks/useColors';
import { SupplierPicker } from '@/components/SupplierPicker';

const categories = [
  { value: 'materials', label: 'مواد' },
  { value: 'equipment', label: 'معدات' },
  { value: 'transport', label: 'نقل' },
  { value: 'other', label: 'أخرى' },
];

const formatJOD = (amount: number) => `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;

export default function SiteEngineerCostsScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const { data: costs, isLoading, isRefetching, refetch } = useListCosts();
  const createCost = useCreateCost();
  const deleteCost = useDeleteCost();
  const activeProjects = (projects ?? []).filter((project) => project.status === 'active');
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('materials');
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [hasQuantity, setHasQuantity] = useState(false);
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const projectId = selectedProjectId ?? activeProjects[0]?.id ?? null;
  const parsedQuantity = Number(quantity);
  const parsedUnitPrice = Number(unitPrice);
  const computedTotal = Number.isFinite(parsedQuantity) && parsedQuantity > 0
    && Number.isFinite(parsedUnitPrice) && parsedUnitPrice > 0
    ? Math.round((parsedQuantity * parsedUnitPrice + Number.EPSILON) * 100) / 100
    : null;
  const projectCosts = useMemo(
    () => (costs ?? []).filter((cost) => activeProjects.some((project) => project.id === cost.projectId)),
    [activeProjects, costs],
  );

  const save = () => {
    setError(null);
    if (!projectId) return setError('لا يوجد مشروع نشط مخصص لحسابك.');
    if (!description.trim()) return setError('أدخل وصف المصروف.');
    let numericAmount: number;
    if (hasQuantity) {
      if (computedTotal === null || computedTotal <= 0) return setError('أدخل كمية وسعرًا إفراديًا صحيحين أكبر من صفر.');
      numericAmount = computedTotal;
    } else {
      numericAmount = Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) return setError('أدخل مبلغًا صحيحًا أكبر من صفر.');
    }

    createCost.mutate({
      data: {
        date: format(new Date(), 'yyyy-MM-dd'),
        projectId,
        amount: numericAmount,
        description: description.trim(),
        category,
        supplierId: supplierId ?? undefined,
        ...(hasQuantity ? {
          items: [{
            itemName: description.trim(),
            quantity: parsedQuantity,
            unitPrice: parsedUnitPrice,
            totalPrice: computedTotal,
          }],
        } : {}),
      },
    }, {
      onSuccess: () => {
        setAmount('');
        setDescription('');
        setSupplierId(null);
        setHasQuantity(false);
        setQuantity('');
        setUnitPrice('');
        queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
      },
      onError: (mutationError) => setError(mutationError.message || 'تعذر تسجيل المصروف.'),
    });
  };

  const confirmDelete = (costId: number, costDescription: string) => {
    Alert.alert('حذف المصروف', `هل تريد حذف «${costDescription}»؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => deleteCost.mutate({ id: costId }, {
          onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
            queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          },
          onError: () => Alert.alert('تعذر الحذف', 'لم نتمكن من حذف المصروف.'),
        }),
      },
    ]);
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.listContent}
      bottomOffset={24}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />}
    >
      <View style={styles.form}>
            <View style={[styles.note, { backgroundColor: colors.accent + '12', borderColor: colors.accent + '40' }]}>
              <Feather name="info" size={17} color={colors.accent} />
              <Text style={[styles.noteText, { color: colors.foreground }]}>
                تُسجل هذه المصاريف على المشروع ولا تُخصم من رصيد المحاسب.
              </Text>
            </View>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>مصروف جديد</Text>
            <Text style={[styles.label, { color: colors.foreground }]}>المشروع</Text>
            <View style={styles.chips}>
              {activeProjects.map((project) => (
                <Pressable
                  key={project.id}
                  onPress={() => setSelectedProjectId(project.id)}
                  style={[styles.chip, {
                    backgroundColor: projectId === project.id ? colors.primary : colors.card,
                    borderColor: projectId === project.id ? colors.primary : colors.border,
                  }]}
                >
                  <Text style={[styles.chipText, { color: projectId === project.id ? colors.primaryForeground : colors.foreground }]}>
                    {project.name}
                  </Text>
                </Pressable>
              ))}
            </View>
            <SupplierPicker value={supplierId} onChange={setSupplierId} label="المورد (اختياري)" />
            <Text style={[styles.label, { color: colors.foreground }]}>وصف المصروف</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="مثال: شراء لوازم للموقع"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
              style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
            />
            <View style={styles.quantityToggle}>
              <Text style={[styles.label, styles.quantityLabel, { color: colors.foreground }]}>إدخال الكمية والسعر الإفرادي</Text>
              <Switch
                value={hasQuantity}
                onValueChange={(value) => {
                  setHasQuantity(value);
                  setAmount('');
                  setQuantity('');
                  setUnitPrice('');
                }}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.primaryForeground}
              />
            </View>
            {hasQuantity ? (
              <>
                <Text style={[styles.label, { color: colors.foreground }]}>الكمية</Text>
                <TextInput
                  value={quantity}
                  onChangeText={setQuantity}
                  placeholder="مثال: 5"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  textAlign="right"
                  style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                />
                <Text style={[styles.label, { color: colors.foreground }]}>السعر الإفرادي (د.أ)</Text>
                <TextInput
                  value={unitPrice}
                  onChangeText={setUnitPrice}
                  placeholder="مثال: 12.50"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  textAlign="right"
                  style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                />
                <View style={[styles.totalCard, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}>
                  <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>الإجمالي المحسوب</Text>
                  <Text style={[styles.totalAmount, { color: colors.primary }]}>{computedTotal === null ? '—' : formatJOD(computedTotal)}</Text>
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
                <TextInput
                  value={amount}
                  onChangeText={setAmount}
                  placeholder="0.00"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  textAlign="right"
                  style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                />
              </>
            )}
            <Text style={[styles.label, { color: colors.foreground }]}>التصنيف</Text>
            <View style={styles.chips}>
              {categories.map((item) => (
                <Pressable
                  key={item.value}
                  onPress={() => setCategory(item.value)}
                  style={[styles.chip, {
                    backgroundColor: category === item.value ? colors.primary : colors.card,
                    borderColor: category === item.value ? colors.primary : colors.border,
                  }]}
                >
                  <Text style={[styles.chipText, { color: category === item.value ? colors.primaryForeground : colors.foreground }]}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
            {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
            <Pressable
              onPress={save}
              disabled={createCost.isPending}
              style={[styles.saveButton, { backgroundColor: createCost.isPending ? colors.muted : colors.primary }]}
            >
              {createCost.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <><Feather name="check" size={18} color={colors.primaryForeground} /><Text style={[styles.saveText, { color: colors.primaryForeground }]}>تسجيل المصروف</Text></>}
            </Pressable>
            <View style={styles.listHeading}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>مصاريفي المسجلة</Text>
              <Text style={[styles.count, { color: colors.mutedForeground }]}>{projectCosts.length}</Text>
            </View>
      </View>
      {projectCosts.map((item) => (
          <View style={[styles.costCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.costTitle, { color: colors.foreground }]}>{item.description}</Text>
              <Text style={[styles.costMeta, { color: colors.mutedForeground }]}>
                {item.projectName} · {item.date}{item.supplierName ? ` · ${item.supplierName}` : ''}
              </Text>
            </View>
            <Text style={[styles.costAmount, { color: colors.primary }]}>{formatJOD(item.amount)}</Text>
            <Pressable
              onPress={() => confirmDelete(item.id, item.description)}
              disabled={item.transferSourceType !== null}
              accessibilityLabel="حذف المصروف"
              style={{ padding: 6 }}
            >
              <Feather name="trash-2" size={17} color={item.transferSourceType !== null ? colors.mutedForeground : colors.destructive} />
            </Pressable>
          </View>
      ))}
      {isLoading ? <ActivityIndicator color={colors.primary} /> : projectCosts.length === 0 ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>لم تسجل مصاريف بعد.</Text>
      ) : null}
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { padding: 14, paddingBottom: 32 },
  form: { gap: 9, paddingBottom: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 11, marginBottom: 4 },
  noteText: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 12, lineHeight: 19, textAlign: 'right' },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17, textAlign: 'right', marginTop: 5 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right', marginTop: 5 },
  quantityToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5 },
  quantityLabel: { marginTop: 0, flex: 1 },
  totalCard: { borderWidth: 1, borderRadius: 11, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  totalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  totalAmount: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderWidth: 1, borderRadius: 18, paddingVertical: 7, paddingHorizontal: 11 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 11, paddingHorizontal: 12, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  error: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  saveButton: { minHeight: 48, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 3 },
  saveText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  listHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#80808055' },
  count: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  costCard: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 13, padding: 12, marginTop: 9 },
  costTitle: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right' },
  costMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 3 },
  costAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  empty: { textAlign: 'center', fontFamily: 'Cairo_400Regular', fontSize: 13, marginTop: 18 },
});
