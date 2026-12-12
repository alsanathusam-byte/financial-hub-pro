import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListCostsQueryKey,
  getListProjectsQueryKey,
  getListSiteMeasurementsQueryKey,
  useCreateSiteMeasurement,
  useListCraftsmen,
  useListProjects,
  useListSiteMeasurements,
  useUpdateSiteMeasurement,
  type SiteMeasurementInput,
  type SiteMeasurementMethod,
} from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { CraftsmanPicker } from '@/components/CraftsmanPicker';
import { useColors } from '@/hooks/useColors';
import {
  DEFAULT_TRADES,
  DIMENSION_LABELS,
  METHODS,
  calculateQuantity,
  formatQty,
  methodInfo,
  numberFromText,
  unitLabel,
  type Dimension,
} from '@/lib/siteMeasurements';

type ItemDraft = {
  key: string;
  name: string;
  method: SiteMeasurementMethod;
  length: string;
  width: string;
  height: string;
  quantity: string;
  repeat: string;
  deduction: string;
  showOptions: boolean;
};

const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const toText = (value: number | null | undefined) => (value == null ? '' : String(value));
const emptyItem = (method: SiteMeasurementMethod = 'area'): ItemDraft => ({
  key: newKey(), name: '', method, length: '', width: '', height: '', quantity: '', repeat: '', deduction: '', showOptions: false,
});
const dateOnly = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const parseDate = (value: string) => {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return year && month && day ? new Date(year, month - 1, day) : new Date();
};
const dateLabel = (value: string) => {
  const date = parseDate(value);
  const weekday = new Intl.DateTimeFormat('ar-JO', { weekday: 'long' }).format(date);
  return `${weekday}، ${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
};

function methodsForTrade(trade: string): SiteMeasurementMethod[] {
  // Measurement types stay open-ended; the engineer can select the suitable formula per row.
  return METHODS.map((option) => option.value);
}

function initialItemsForTrade(trade: string): ItemDraft[] {
  if (trade === 'عظم') {
    return [
      { ...emptyItem('area'), name: 'مساحة البناء' },
      { ...emptyItem('area'), name: 'مساحة بيت الدرج المكررة' },
      { ...emptyItem('bone_terrace'), name: 'الترس المكشوف' },
    ];
  }
  return [emptyItem(DEFAULT_TRADES.find((option) => option.name === trade)?.method ?? 'area')];
}

export default function MeasurementEditorScreen() {
  const params = useLocalSearchParams<{ projectId: string; measurementId?: string }>();
  const projectId = Number(params.projectId);
  const measurementId = params.measurementId ? Number(params.measurementId) : null;
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const project = projects?.find((item) => item.id === projectId);
  const { data: measurements, isLoading: loadingMeasurements, isError: measurementsError, refetch } = useListSiteMeasurements(projectId);
  const { data: craftsmen = [] } = useListCraftsmen();
  const createMeasurement = useCreateSiteMeasurement();
  const updateMeasurement = useUpdateSiteMeasurement();
  const editing = measurementId ? measurements?.find((item) => item.id === measurementId) ?? null : null;

  const [trade, setTrade] = useState(DEFAULT_TRADES[0]?.name ?? 'عظم');
  const [customTrade, setCustomTrade] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(dateOnly(new Date()));
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [tradeMenuOpen, setTradeMenuOpen] = useState(false);
  const [items, setItems] = useState<ItemDraft[]>(() => initialItemsForTrade(DEFAULT_TRADES[0]?.name ?? 'عظم'));
  const [notes, setNotes] = useState('');
  const [craftsmanId, setCraftsmanId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hydratedId, setHydratedId] = useState<number | null>(null);

  useEffect(() => {
    if (!editing || hydratedId === editing.id) return;
    setHydratedId(editing.id);
    setTrade(editing.trade);
    setCustomTrade(!DEFAULT_TRADES.some((option) => option.name === editing.trade));
    setTitle(editing.title);
    setDate(editing.date.slice(0, 10));
    setItems(editing.items.map((item) => ({
      key: newKey(),
      name: item.name,
      method: item.method,
      length: toText(item.length),
      width: toText(item.width),
      height: toText(item.height),
      quantity: toText(item.quantity),
      repeat: item.repeat === 1 ? '' : String(item.repeat),
      deduction: item.deduction ? String(item.deduction) : '',
      showOptions: item.repeat !== 1 || item.deduction > 0,
    })));
    setNotes(editing.notes ?? '');
    setCraftsmanId(editing.craftsmanId);
  }, [editing, hydratedId]);

  const computed = useMemo(() => items.map((item) => {
    const calculated = calculateQuantity({
      method: item.method,
      length: numberFromText(item.length),
      width: numberFromText(item.width),
      height: numberFromText(item.height),
      quantity: numberFromText(item.quantity),
      repeat: numberFromText(item.repeat),
      deduction: numberFromText(item.deduction),
    });
    return { ...item, calculated };
  }), [items]);
  const quantityByUnit = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of computed) {
      if (item.calculated === null) continue;
      const unit = methodInfo(item.method).unit;
      totals.set(unit, (totals.get(unit) ?? 0) + item.calculated);
    }
    return [...totals.entries()];
  }, [computed]);
  const pending = createMeasurement.isPending || updateMeasurement.isPending;
  const selectedTrade = customTrade ? trade : trade;
  const tradeMethods = methodsForTrade(selectedTrade);

  const updateItem = (key: string, patch: Partial<ItemDraft>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const chooseTrade = (name: string, isCustom = false) => {
    setTrade(name);
    setCustomTrade(isCustom);
    const suggested = DEFAULT_TRADES.find((option) => option.name === name)?.method ?? (name === 'كسارة' ? 'room_walls' : 'area');
    if (name === 'عظم' && !isCustom) {
      setItems([
        { ...emptyItem('area'), name: 'مساحة البناء' },
        { ...emptyItem('area'), name: 'مساحة بيت الدرج المكررة' },
        { ...emptyItem('bone_terrace'), name: 'الترس المكشوف' },
      ]);
      return;
    }
    setItems((current) => current.map((item) => ({
      ...item,
      method: suggested,
      repeat: '',
      deduction: '',
      showOptions: false,
    })));
  };

  const availableDates = useMemo(() => {
    const today = new Date();
    const list: string[] = [];
    for (let offset = -45; offset <= 3; offset += 1) {
      const day = new Date(today);
      day.setDate(today.getDate() + offset);
      list.push(dateOnly(day));
    }
    if (!list.includes(date)) list.push(date);
    return [...new Set(list)].sort((a, b) => b.localeCompare(a));
  }, [date]);

  const save = () => {
    setError(null);
    const finalTrade = trade.trim();
    if (!finalTrade) return setError('أدخل اسم نوع القياس.');
    if (!title.trim()) return setError('أدخل عنوانًا لهذا الكيل.');
    if (!date) return setError('اختر تاريخ الكيل.');
    for (const [index, item] of computed.entries()) {
      if (!item.name.trim()) return setError(`أدخل اسم البند في القياس ${index + 1}.`);
      if (item.calculated === null) return setError(`أكمل أبعاد «${item.name.trim()}» بأرقام أكبر من صفر.`);
    }

    const data: SiteMeasurementInput = {
      date,
      trade: finalTrade,
      title: title.trim(),
      items: computed.map((item) => {
        const info = methodInfo(item.method);
        const dimension = (dim: Dimension, value: string) => (info.dims.includes(dim) ? numberFromText(value) : null);
        return {
          name: item.name.trim(),
          method: item.method,
          length: dimension('length', item.length),
          width: dimension('width', item.width),
          height: dimension('height', item.height),
          quantity: dimension('quantity', item.quantity),
          repeat: info.repeat ? numberFromText(item.repeat) ?? 1 : 1,
          deduction: info.deduction ? numberFromText(item.deduction) ?? 0 : 0,
          unitPrice: 0,
        };
      }),
      extras: [],
      notes: notes.trim() || null,
      craftsmanId,
      addToProjectCosts: false,
    };
    const onSuccess = () => {
      queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(projectId) });
      queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
      router.back();
    };
    const onError = (mutationError: Error) => setError(mutationError.message || 'تعذر حفظ الكيل. حاول مرة أخرى.');
    if (editing) updateMeasurement.mutate({ id: editing.id, data }, { onSuccess, onError });
    else createMeasurement.mutate({ id: projectId, data }, { onSuccess, onError });
  };

  if (measurementId && loadingMeasurements) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator color={colors.primary} /></View>;
  }
  if (measurementId && measurementsError) {
    return (
      <View style={[styles.center, styles.loadError, { backgroundColor: colors.background }]}>
        <Feather name="alert-circle" size={26} color={colors.destructive} />
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>تعذر تحميل بيانات الكيل.</Text>
        <Pressable onPress={() => refetch()} accessibilityRole="button" accessibilityLabel="إعادة تحميل الكيل" testID="measurement-retry">
          <Text style={[styles.retryText, { color: colors.primary }]}>إعادة المحاولة</Text>
        </Pressable>
      </View>
    );
  }
  if (editing && editing.costId !== null) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background, padding: 24 }]}>
        <Feather name="lock" size={28} color={colors.mutedForeground} />
        <Text style={[styles.helper, { color: colors.mutedForeground, textAlign: 'center', marginTop: 8 }]}>
          هذا الكيل مرحّل إلى المصاريف ولا يمكن تعديله حفاظًا على الحسابات.
        </Text>
      </View>
    );
  }

  const inputStyle = [styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }];
  const allMethodOptions = METHODS.filter((option) => tradeMethods.includes(option.value));

  return (
    <>
      <Stack.Screen options={{ title: editing ? 'تعديل الكيل' : 'كيل جديد' }} />
      <KeyboardAwareScrollViewCompat
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.content}
        bottomOffset={30}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.projectBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.projectMark, { backgroundColor: colors.primary + '18' }]}>
            <Feather name="map-pin" size={15} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>موقع العمل</Text>
            <Text style={[styles.projectName, { color: colors.foreground }]} numberOfLines={1}>{project?.name ?? 'المشروع'}</Text>
          </View>
          <Text style={[styles.fieldTag, { color: colors.primary, backgroundColor: colors.primary + '12' }]}>دفتر ميداني</Text>
        </View>

        <View style={[styles.intro, { borderBottomColor: colors.border }]}>
          <Text style={[styles.kicker, { color: colors.primary }]}>تسجيل كميات</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>{editing ? 'تعديل القياس' : 'كيل جديد'}</Text>
          <Text style={[styles.introHint, { color: colors.mutedForeground }]}>أدخل الأبعاد كما قِيست في الموقع. التسعير لدى المدير.</Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="١" title="بيانات الكيل" hint="التاريخ ونوع الأعمال" colors={colors} />
          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>تاريخ القياس</Text>
          <Pressable
            onPress={() => setDateMenuOpen(true)}
            style={[styles.dateTrigger, { backgroundColor: colors.background, borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel="اختيار تاريخ القياس"
            testID="measurement-date-dropdown"
          >
            <Feather name="calendar" size={17} color={colors.primary} />
            <Text style={[styles.dateText, { color: colors.foreground }]}>{dateLabel(date)}</Text>
            <Feather name="chevron-down" size={17} color={colors.mutedForeground} />
          </Pressable>

          <Text style={[styles.fieldLabel, { color: colors.mutedForeground, marginTop: 3 }]}>طبيعة الكيل</Text>
          <Pressable
            onPress={() => setTradeMenuOpen(true)}
            style={[styles.dateTrigger, { backgroundColor: colors.background, borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel="اختيار طبيعة الكيل"
            testID="measurement-trade-dropdown"
          >
            <Feather name="layers" size={17} color={colors.primary} />
            <Text style={[styles.dateText, { color: colors.foreground }]}>{trade || 'اختر نوع القياس'}</Text>
            <Feather name="chevron-down" size={17} color={colors.mutedForeground} />
          </Pressable>
          {customTrade ? (
            <TextInput
              value={trade}
              onChangeText={setTrade}
              placeholder="اكتب اسم نوع الأعمال"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
              style={inputStyle}
              accessibilityLabel="اسم نوع الأعمال الجديد"
              testID="custom-trade-name"
            />
          ) : null}
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="عنوان الكيل"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
            style={inputStyle}
            accessibilityLabel="عنوان الكيل"
            testID="measurement-title"
          />
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="٢" title="جدول البنود" hint="أضف صفًا لكل غرفة أو مساحة أو واجهة" colors={colors} />
          <View style={[styles.tableHint, { backgroundColor: colors.primary + '10', borderColor: colors.primary + '30' }]}>
            <Text style={[styles.tableHintText, { color: colors.mutedForeground }]}>اسم البند · الأبعاد بالمتر · الكمية تحسب تلقائيًا</Text>
          </View>
          {computed.map((item, index) => {
            const info = methodInfo(item.method);
            return (
              <View key={item.key} style={[styles.itemCard, { borderColor: colors.border, backgroundColor: colors.background }]}>
                <View style={styles.itemHeader}>
                  <View style={[styles.itemBadge, { backgroundColor: colors.primary + '18' }]}>
                    <Text style={[styles.itemBadgeText, { color: colors.primary }]}>{String(index + 1).padStart(2, '0')}</Text>
                  </View>
                  <Text style={[styles.measurementHeader, { color: colors.foreground }]}>البند {index + 1}</Text>
                  {items.length > 1 ? (
                    <Pressable
                      onPress={() => setItems((current) => current.filter((entry) => entry.key !== item.key))}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`حذف البند ${index + 1}`}
                      testID={`measurement-remove-${index + 1}`}
                    >
                      <Feather name="trash-2" size={17} color={colors.destructive} />
                    </Pressable>
                  ) : null}
                </View>
                <TextInput
                  value={item.name}
                  onChangeText={(value) => updateItem(item.key, { name: value })}
                  placeholder="اسم البند، مثل: صالة الدور الأرضي"
                  placeholderTextColor={colors.mutedForeground}
                  textAlign="right"
                  style={inputStyle}
                  accessibilityLabel={`اسم البند ${index + 1}`}
                  testID={`measurement-name-${index + 1}`}
                />

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.methodRow}>
                  {allMethodOptions.map((method) => {
                    const active = method.value === item.method;
                    return (
                      <Pressable
                        key={method.value}
                        onPress={() => updateItem(item.key, { method: method.value, repeat: '', deduction: '', showOptions: false })}
                        style={[styles.methodChip, { backgroundColor: active ? colors.primary + '15' : colors.card, borderColor: active ? colors.primary : colors.border }]}
                        accessibilityRole="button"
                        accessibilityLabel={`طريقة القياس: ${method.short}`}
                        testID={`method-${index + 1}-${method.value}`}
                      >
                        <Feather name={method.icon} size={13} color={active ? colors.primary : colors.mutedForeground} />
                        <Text style={[styles.methodText, { color: active ? colors.primary : colors.foreground }]}>{method.short}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <View style={[styles.formulaNote, { backgroundColor: colors.card }]}>
                  <Feather name="info" size={13} color={colors.primary} />
                  <Text style={[styles.formula, { color: colors.mutedForeground }]}>{info.formula} · {info.unitLabel}</Text>
                </View>

                <View style={styles.dimsRow}>
                  {info.dims.map((dim) => (
                    <View key={dim} style={{ flex: 1, minWidth: 72 }}>
                      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                          {dim === 'quantity' ? (item.method === 'stair_steps' ? 'عدد الدرجات' : 'العدد') : DIMENSION_LABELS[dim]}
                      </Text>
                      <TextInput
                        value={item[dim]}
                        onChangeText={(value) => updateItem(item.key, { [dim]: value })}
                        placeholder="0"
                        placeholderTextColor={colors.mutedForeground}
                        keyboardType="decimal-pad"
                        textAlign="center"
                        style={[...inputStyle, styles.dimensionInput]}
                        accessibilityLabel={`${dim === 'quantity' && item.method === 'stair_steps' ? 'عدد الدرجات' : DIMENSION_LABELS[dim]} للبند ${index + 1}`}
                        testID={`measurement-${index + 1}-${dim}`}
                      />
                    </View>
                  ))}
                </View>

                {info.repeat || info.deduction ? (
                  item.showOptions ? (
                    <View style={styles.dimsRow}>
                      {info.repeat ? (
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>عدد التكرار</Text>
                          <TextInput
                            value={item.repeat}
                            onChangeText={(value) => updateItem(item.key, { repeat: value })}
                            placeholder="١"
                            placeholderTextColor={colors.mutedForeground}
                            keyboardType="decimal-pad"
                            textAlign="center"
                            style={inputStyle}
                            accessibilityLabel={`عدد التكرار للبند ${index + 1}`}
                            testID={`measurement-repeat-${index + 1}`}
                          />
                        </View>
                      ) : null}
                      {info.deduction ? (
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>خصم فتحات (م²)</Text>
                          <TextInput
                            value={item.deduction}
                            onChangeText={(value) => updateItem(item.key, { deduction: value })}
                            placeholder="٠"
                            placeholderTextColor={colors.mutedForeground}
                            keyboardType="decimal-pad"
                            textAlign="center"
                            style={inputStyle}
                            accessibilityLabel={`خصم الفتحات للبند ${index + 1}`}
                            testID={`measurement-deduction-${index + 1}`}
                          />
                        </View>
                      ) : null}
                      <Pressable
                        onPress={() => updateItem(item.key, { showOptions: false })}
                        style={styles.collapseOptions}
                        accessibilityRole="button"
                        accessibilityLabel="إخفاء الخيارات الإضافية"
                        testID={`measurement-options-close-${index + 1}`}
                      >
                        <Feather name="minus-circle" size={18} color={colors.mutedForeground} />
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      onPress={() => updateItem(item.key, { showOptions: true })}
                      style={styles.optionsLink}
                      accessibilityRole="button"
                      accessibilityLabel={`خيارات التكرار والخصم للبند ${index + 1}`}
                      testID={`measurement-options-${index + 1}`}
                    >
                      <Feather name="sliders" size={13} color={colors.primary} />
                      <Text style={[styles.optionsText, { color: colors.primary }]}>تكرار البند أو خصم الفتحات</Text>
                    </Pressable>
                  )
                ) : null}

                <View style={[styles.resultRow, { borderTopColor: colors.border }]}>
                  <View>
                    <Text style={[styles.resultCaption, { color: colors.mutedForeground }]}>الكمية المحسوبة</Text>
                    <Text style={[styles.resultQty, { color: colors.foreground }]}>
                      {item.calculated === null ? 'أكمل الأبعاد' : `${formatQty(item.calculated)} ${info.unitLabel}`}
                    </Text>
                  </View>
                  <Feather name="check-circle" size={19} color={item.calculated === null ? colors.border : colors.primary} />
                </View>
              </View>
            );
          })}
          <Pressable
            onPress={() => setItems((current) => [...current, emptyItem(DEFAULT_TRADES.find((option) => option.name === selectedTrade)?.method ?? 'area')])}
            style={[styles.addRowButton, { borderColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel="إضافة بند قياس"
            testID="measurement-add-row"
          >
            <Feather name="plus" size={17} color={colors.primary} />
            <Text style={[styles.addRowText, { color: colors.primary }]}>إضافة بند قياس</Text>
          </Pressable>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="٣" title="ملاحظات" hint="تفاصيل تساعد على مراجعة القياس" colors={colors} />
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="أضف ملاحظة للموقع (اختياري)"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
            multiline
            style={[...inputStyle, styles.notes]}
            accessibilityLabel="ملاحظات الكيل"
            testID="measurement-notes"
          />
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="٤" title="الصنايعي" hint="اختياري، لأغراض تنظيم القياس فقط" colors={colors} />
          <CraftsmanPicker craftsmen={craftsmen} selectedId={craftsmanId} onSelect={setCraftsmanId} />
        </View>

        <View style={[styles.summary, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.summaryHeader}>
            <View>
              <Text style={[styles.summaryTitle, { color: colors.foreground }]}>ملخص الكميات</Text>
              <Text style={[styles.summaryHint, { color: colors.mutedForeground }]}>مراجعة قبل الحفظ · بلا تسعير</Text>
            </View>
            <Feather name="clipboard" size={18} color={colors.primary} />
          </View>
          {computed.map((item, index) => (
            <View key={item.key} style={[styles.tableRow, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.tableName, { color: colors.foreground }]} numberOfLines={1}>{item.name.trim() || `بند ${index + 1}`}</Text>
                <Text style={[styles.tableMethod, { color: colors.mutedForeground }]}>{methodInfo(item.method).short}</Text>
              </View>
              <Text style={[styles.tableQuantity, { color: item.calculated === null ? colors.mutedForeground : colors.primary }]}>
                {item.calculated === null ? '—' : `${formatQty(item.calculated)} ${methodInfo(item.method).unitLabel}`}
              </Text>
            </View>
          ))}
          {quantityByUnit.map(([unit, quantity]) => (
            <View key={unit} style={[styles.totalLine, { borderTopColor: colors.border }]}>
              <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>المجموع · {unitLabel(unit)}</Text>
              <Text style={[styles.totalValue, { color: colors.foreground }]}>{formatQty(quantity)} {unitLabel(unit)}</Text>
            </View>
          ))}
          {quantityByUnit.length === 0 ? (
            <Text style={[styles.emptySummary, { color: colors.mutedForeground }]}>ستظهر الكميات هنا بعد إدخال الأبعاد.</Text>
          ) : null}
        </View>

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: colors.destructive + '12', borderColor: colors.destructive + '55' }]}>
            <Feather name="alert-triangle" size={16} color={colors.destructive} />
            <Text style={[styles.error, { color: colors.destructive }]} accessibilityRole="alert">{error}</Text>
          </View>
        ) : null}
        <Pressable
          onPress={save}
          disabled={pending}
          style={[styles.saveButton, { backgroundColor: pending ? colors.muted : colors.primary }]}
          accessibilityRole="button"
          accessibilityLabel={editing ? 'حفظ تعديل الكيل' : 'حفظ الكيل'}
          testID="measurement-save"
        >
          {pending
            ? <ActivityIndicator color={colors.primaryForeground} />
            : <>
                <Feather name="save" size={18} color={colors.primaryForeground} />
                <Text style={[styles.saveText, { color: colors.primaryForeground }]}>{editing ? 'حفظ التعديل' : 'حفظ الكميات'}</Text>
              </>}
        </Pressable>
        <Text style={[styles.footerNote, { color: colors.mutedForeground }]}>تُحفظ الكميات للمراجعة والتسعير لاحقًا من المدير.</Text>
      </KeyboardAwareScrollViewCompat>

      <Modal
        visible={dateMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDateMenuOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dateSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.dateSheetHeader}>
              <View>
                <Text style={[styles.dateSheetTitle, { color: colors.foreground }]}>تاريخ القياس</Text>
                <Text style={[styles.helper, { color: colors.mutedForeground }]}>اختر يوم العمل</Text>
              </View>
              <Pressable
                onPress={() => setDateMenuOpen(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="إغلاق قائمة التواريخ"
                testID="measurement-date-close"
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView style={styles.dateList} keyboardShouldPersistTaps="handled">
              {availableDates.map((option) => {
                const active = option === date;
                return (
                  <Pressable
                    key={option}
                    onPress={() => { setDate(option); setDateMenuOpen(false); }}
                    style={[styles.dateOption, { borderBottomColor: colors.border, backgroundColor: active ? colors.primary + '12' : 'transparent' }]}
                    accessibilityRole="button"
                    accessibilityLabel={`اختيار ${dateLabel(option)}`}
                    testID={`measurement-date-${option}`}
                  >
                    <Text style={[styles.dateOptionText, { color: active ? colors.primary : colors.foreground }]}>{dateLabel(option)}</Text>
                    {active ? <Feather name="check" size={17} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
      <Modal
        visible={tradeMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setTradeMenuOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.dateSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.dateSheetHeader}>
              <View>
                <Text style={[styles.dateSheetTitle, { color: colors.foreground }]}>طبيعة الكيل</Text>
                <Text style={[styles.helper, { color: colors.mutedForeground }]}>اختر نوع الأعمال أو أضف نوعًا جديدًا</Text>
              </View>
              <Pressable
                onPress={() => setTradeMenuOpen(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="إغلاق قائمة أنواع الكيل"
                testID="measurement-trade-close"
              >
                <Feather name="x" size={21} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <ScrollView style={styles.dateList} keyboardShouldPersistTaps="handled">
              {DEFAULT_TRADES.map((option) => {
                const active = !customTrade && trade === option.name;
                return (
                  <Pressable
                    key={option.name}
                    onPress={() => { chooseTrade(option.name); setTradeMenuOpen(false); }}
                    style={[styles.dateOption, { borderBottomColor: colors.border, backgroundColor: active ? colors.primary + '12' : 'transparent' }]}
                    accessibilityRole="button"
                    accessibilityLabel={`اختيار ${option.name}`}
                    testID={`trade-option-${option.name}`}
                  >
                    <Text style={[styles.dateOptionText, { color: active ? colors.primary : colors.foreground }]}>{option.name}</Text>
                    {active ? <Feather name="check" size={17} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => { chooseTrade('', true); setTradeMenuOpen(false); }}
                style={[styles.dateOption, { borderBottomColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel="إضافة نوع قياس جديد"
                testID="trade-option-add-new"
              >
                <Text style={[styles.dateOptionText, { color: colors.primary }]}>إضافة نوع قياس جديد</Text>
                <Feather name="plus" size={17} color={colors.primary} />
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function SectionTitle({ number, title, hint, colors }: { number: string; title: string; hint?: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={[styles.stepBadge, { backgroundColor: colors.primary }]}>
        <Text style={[styles.stepText, { color: colors.primaryForeground }]}>{number}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
        {hint ? <Text style={[styles.helper, { color: colors.mutedForeground }]}>{hint}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadError: { gap: 9, padding: 24 },
  content: { padding: 14, paddingBottom: 48, gap: 12 },
  projectBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10 },
  projectMark: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  projectName: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  fieldTag: { fontFamily: 'Cairo_600SemiBold', fontSize: 10, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 7 },
  intro: { paddingHorizontal: 3, paddingTop: 4, paddingBottom: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  kicker: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right' },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 24, textAlign: 'right', marginTop: 1 },
  introHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  card: { borderWidth: 1, borderRadius: 15, padding: 13, gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 1 },
  stepBadge: { width: 27, height: 27, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right' },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 10.5, lineHeight: 17, textAlign: 'right' },
  fieldLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 10.5, textAlign: 'right' },
  tableHint: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7 },
  tableHintText: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 11, fontFamily: 'Cairo_400Regular', fontSize: 13 },
  dateTrigger: { minHeight: 47, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 9 },
  dateText: { flex: 1, textAlign: 'right', fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  tradeRow: { flexDirection: 'row', gap: 6, paddingVertical: 1 },
  tradeChip: { minHeight: 35, borderWidth: 1, borderRadius: 18, paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center' },
  newTradeChip: { flexDirection: 'row', gap: 4 },
  tradeText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  itemCard: { borderWidth: 1, borderRadius: 13, padding: 10, gap: 9 },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemBadge: { minWidth: 27, height: 27, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  itemBadgeText: { fontFamily: 'Cairo_700Bold', fontSize: 10 },
  measurementHeader: { flex: 1, fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  methodRow: { gap: 6, paddingVertical: 1 },
  methodChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 16, paddingHorizontal: 9, paddingVertical: 6 },
  methodText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10.5 },
  formulaNote: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6 },
  formula: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  dimsRow: { flexDirection: 'row', gap: 7, alignItems: 'flex-end' },
  dimensionInput: { minHeight: 43, paddingHorizontal: 5, fontFamily: 'Cairo_600SemiBold' },
  optionsLink: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingVertical: 2 },
  optionsText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10.5 },
  collapseOptions: { paddingHorizontal: 5, paddingBottom: 12 },
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  resultCaption: { fontFamily: 'Cairo_400Regular', fontSize: 9.5, textAlign: 'right' },
  resultQty: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  addRowButton: { minHeight: 45, borderWidth: 1, borderStyle: 'dashed', borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  addRowText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  notes: { minHeight: 76, textAlignVertical: 'top', paddingTop: 11 },
  summary: { borderWidth: 1, borderRadius: 15, padding: 13, gap: 8 },
  summaryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 },
  summaryTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right' },
  summaryHint: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  tableName: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  tableMethod: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  tableQuantity: { fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'left' },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 8, marginTop: 1 },
  totalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  emptySummary: { fontFamily: 'Cairo_400Regular', textAlign: 'center', fontSize: 11, paddingVertical: 8 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 11, padding: 11 },
  error: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 11, textAlign: 'right' },
  saveButton: { minHeight: 51, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  saveText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  footerNote: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'center', marginTop: -4 },
  retryText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(18, 25, 27, 0.44)', justifyContent: 'center', padding: 20 },
  dateSheet: { maxHeight: '78%', borderWidth: 1, borderRadius: 17, padding: 15 },
  dateSheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10 },
  dateSheetTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, textAlign: 'right' },
  dateList: { flexGrow: 0 },
  dateOption: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 9 },
  dateOptionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
});
