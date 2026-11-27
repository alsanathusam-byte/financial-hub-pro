import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { format } from 'date-fns';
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
import { ArabicDatePicker } from '@/components/ArabicDatePicker';
import { CraftsmanPicker } from '@/components/CraftsmanPicker';
import { useColors } from '@/hooks/useColors';
import {
  DEFAULT_TRADES,
  DIMENSION_LABELS,
  METHODS,
  TRADE_SUGGESTIONS,
  calculateQuantity,
  formatAmount,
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
  unitPrice: string;
  showOptions: boolean;
};
type ExtraDraft = { key: string; description: string; amount: string };

const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const toText = (value: number | null | undefined) => (value == null ? '' : String(value));
const defaultMethodFor = (trade: string): SiteMeasurementMethod =>
  [...DEFAULT_TRADES, ...TRADE_SUGGESTIONS].find((item) => item.name === trade)?.method ?? 'area';
const emptyItem = (method: SiteMeasurementMethod, unitPrice = '', height = ''): ItemDraft => ({
  key: newKey(), name: '', method, length: '', width: '', height, quantity: '', repeat: '', deduction: '', unitPrice, showOptions: false,
});

export default function MeasurementEditorScreen() {
  const params = useLocalSearchParams<{ projectId: string; measurementId?: string; trade?: string }>();
  const projectId = Number(params.projectId);
  const measurementId = params.measurementId ? Number(params.measurementId) : null;
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const project = projects?.find((item) => item.id === projectId);
  const { data: measurements, isLoading: loadingMeasurements } = useListSiteMeasurements(projectId);
  const { data: craftsmen = [] } = useListCraftsmen();
  const createMeasurement = useCreateSiteMeasurement();
  const updateMeasurement = useUpdateSiteMeasurement();
  const editing = measurementId ? measurements?.find((item) => item.id === measurementId) ?? null : null;

  const initialTrade = params.trade || DEFAULT_TRADES[0]!.name;
  const [trade, setTrade] = useState(initialTrade);
  const [customTrades, setCustomTrades] = useState<string[]>([]);
  const [addingTrade, setAddingTrade] = useState(false);
  const [newTrade, setNewTrade] = useState('');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [items, setItems] = useState<ItemDraft[]>([emptyItem(defaultMethodFor(initialTrade))]);
  const [extras, setExtras] = useState<ExtraDraft[]>([]);
  const [notes, setNotes] = useState('');
  const [craftsmanId, setCraftsmanId] = useState<number | null>(null);
  const [postNow, setPostNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hydratedId, setHydratedId] = useState<number | null>(null);

  useEffect(() => {
    if (!editing || hydratedId === editing.id) return;
    setHydratedId(editing.id);
    setTrade(editing.trade);
    setTitle(editing.title);
    setDate(editing.date);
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
      unitPrice: String(item.unitPrice),
      showOptions: item.repeat !== 1 || item.deduction > 0,
    })));
    setExtras(editing.extras.map((extra) => ({ key: newKey(), description: extra.description, amount: String(extra.amount) })));
    setNotes(editing.notes ?? '');
    setCraftsmanId(editing.craftsmanId);
  }, [editing, hydratedId]);

  const tradeOptions = useMemo(() => {
    const names = [
      ...DEFAULT_TRADES.map((item) => item.name),
      ...(measurements ?? []).map((item) => item.trade),
      ...customTrades,
      trade,
    ];
    return [...new Set(names.filter(Boolean))];
  }, [measurements, customTrades, trade]);

  const computed = useMemo(() => items.map((item) => {
    const quantity = calculateQuantity({
      method: item.method,
      length: numberFromText(item.length),
      width: numberFromText(item.width),
      height: numberFromText(item.height),
      quantity: numberFromText(item.quantity),
      repeat: numberFromText(item.repeat),
      deduction: numberFromText(item.deduction),
    });
    const price = numberFromText(item.unitPrice);
    return { ...item, calculated: quantity, price, amount: quantity !== null && price !== null ? quantity * price : null };
  }), [items]);

  const itemsTotal = computed.reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const extrasTotal = extras.reduce((sum, extra) => sum + (numberFromText(extra.amount) ?? 0), 0);
  const total = itemsTotal + extrasTotal;
  const quantityByUnit = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of computed) {
      if (item.calculated === null) continue;
      const unit = methodInfo(item.method).unit;
      totals.set(unit, (totals.get(unit) ?? 0) + item.calculated);
    }
    return [...totals.entries()];
  }, [computed]);
  const selectedCraftsman = craftsmen.find((item) => item.id === craftsmanId) ?? null;
  const pending = createMeasurement.isPending || updateMeasurement.isPending;

  const updateItem = (key: string, patch: Partial<ItemDraft>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  const updateExtra = (key: string, patch: Partial<ExtraDraft>) =>
    setExtras((current) => current.map((extra) => (extra.key === key ? { ...extra, ...patch } : extra)));

  const selectTrade = (name: string) => {
    setTrade(name);
    const method = defaultMethodFor(name);
    // Only switch the method of rows that are still untouched.
    setItems((current) => current.map((item) => (
      !item.name && !item.length && !item.width && !item.height && !item.quantity ? { ...item, method } : item
    )));
  };
  const confirmNewTrade = (name = newTrade) => {
    const value = name.trim();
    if (!value) return;
    setCustomTrades((current) => (current.includes(value) ? current : [...current, value]));
    selectTrade(value);
    setNewTrade('');
    setAddingTrade(false);
  };
  const addItem = () => {
    const last = items[items.length - 1];
    setItems((current) => [...current, emptyItem(last?.method ?? defaultMethodFor(trade), last?.unitPrice ?? '', last?.height ?? '')]);
  };
  const duplicateItem = (item: ItemDraft) => {
    setItems((current) => {
      const index = current.findIndex((entry) => entry.key === item.key);
      const copy = { ...item, key: newKey(), name: item.name ? `${item.name} (نسخة)` : '' };
      return [...current.slice(0, index + 1), copy, ...current.slice(index + 1)];
    });
  };

  const save = () => {
    setError(null);
    if (!trade.trim()) return setError('اختر نوع الكيل أو أضف نوعًا جديدًا.');
    for (const [index, item] of computed.entries()) {
      const label = item.name.trim() || `البند ${index + 1}`;
      if (!item.name.trim()) return setError(`اكتب اسم الغرفة أو البند رقم ${index + 1}.`);
      if (item.calculated === null) return setError(`أكمل أبعاد «${label}» بقيم أكبر من صفر، وتأكد أن الخصم أقل من الكمية.`);
      if (item.price === null || item.price < 0) return setError(`أدخل السعر الإفرادي لـ «${label}».`);
    }
    if (extras.some((extra) => !extra.description.trim() || numberFromText(extra.amount) === null || (numberFromText(extra.amount) ?? 0) < 0)) {
      return setError('أكمل وصف ومبلغ كل إضافة أو احذف السطر الفارغ.');
    }
    const data: SiteMeasurementInput = {
      date,
      trade: trade.trim(),
      title: title.trim() || `كيل ${trade.trim()}`,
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
          unitPrice: item.price ?? 0,
        };
      }),
      extras: extras.map((extra) => ({ description: extra.description.trim(), amount: numberFromText(extra.amount) ?? 0 })),
      notes: notes.trim() || null,
      craftsmanId,
      addToProjectCosts: postNow,
    };
    const onSuccess = () => {
      queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(projectId) });
      queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
      router.back();
    };
    const onError = (mutationError: Error) => setError(mutationError.message || 'تعذر حفظ الكيل.');
    if (editing) updateMeasurement.mutate({ id: editing.id, data }, { onSuccess, onError });
    else createMeasurement.mutate({ id: projectId, data }, { onSuccess, onError });
  };

  if (measurementId && loadingMeasurements) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator color={colors.primary} /></View>;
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

  return (
    <>
      <Stack.Screen options={{ title: editing ? 'تعديل الكيل' : 'كيل جديد' }} />
      <KeyboardAwareScrollViewCompat
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.content}
        bottomOffset={28}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.projectBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="home" size={17} color={colors.primary} />
          <Text style={[styles.projectName, { color: colors.foreground }]} numberOfLines={1}>{project?.name ?? 'المشروع'}</Text>
        </View>

        {/* 1. Trade */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="1" title="نوع الكيل" colors={colors} />
          <View style={styles.chips}>
            {tradeOptions.map((name) => {
              const active = name === trade;
              return (
                <Pressable key={name} onPress={() => selectTrade(name)} style={[styles.chip, {
                  backgroundColor: active ? colors.primary : colors.background,
                  borderColor: active ? colors.primary : colors.border,
                }]}>
                  <Text style={[styles.chipText, { color: active ? colors.primaryForeground : colors.foreground }]}>{name}</Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => setAddingTrade((value) => !value)} style={[styles.chip, styles.addChip, { borderColor: colors.primary }]}>
              <Feather name={addingTrade ? 'x' : 'plus'} size={13} color={colors.primary} />
              <Text style={[styles.chipText, { color: colors.primary }]}>نوع جديد</Text>
            </Pressable>
          </View>
          {addingTrade ? (
            <View style={[styles.newTradeBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <View style={styles.row}>
                <TextInput
                  value={newTrade}
                  onChangeText={setNewTrade}
                  placeholder="اسم نوع الكيل، مثل: دهان"
                  placeholderTextColor={colors.mutedForeground}
                  textAlign="right"
                  autoFocus
                  onSubmitEditing={() => confirmNewTrade()}
                  style={[...inputStyle, { flex: 1, backgroundColor: colors.card }]}
                />
                <Pressable onPress={() => confirmNewTrade()} style={[styles.iconButton, { backgroundColor: colors.primary }]} accessibilityLabel="إضافة النوع">
                  <Feather name="check" size={18} color={colors.primaryForeground} />
                </Pressable>
              </View>
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>اقتراحات:</Text>
              <View style={styles.chips}>
                {TRADE_SUGGESTIONS.filter((item) => !tradeOptions.includes(item.name)).map((item) => (
                  <Pressable key={item.name} onPress={() => confirmNewTrade(item.name)} style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.card }]}>
                    <Text style={[styles.chipText, { color: colors.foreground }]}>{item.name}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          <Text style={[styles.label, { color: colors.foreground }]}>وصف الكيل (اختياري)</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder={`مثال: ${trade || 'بلاط'} الطابق الأول`} placeholderTextColor={colors.mutedForeground} textAlign="right" style={inputStyle} />
          <ArabicDatePicker key={hydratedId ?? 'new'} value={date} onChange={setDate} label="تاريخ الكيل" />
        </View>

        {/* 2. Items */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="2" title="الغرف والبنود" hint="لكل بند طريقة كيل وسعر خاص به" colors={colors} />
          {computed.map((item, index) => {
            const info = methodInfo(item.method);
            return (
              <View key={item.key} style={[styles.itemCard, { borderColor: colors.border, backgroundColor: colors.background }]}>
                <View style={styles.itemHeader}>
                  <View style={[styles.itemBadge, { backgroundColor: colors.primary + '18' }]}>
                    <Text style={[styles.itemBadgeText, { color: colors.primary }]}>{index + 1}</Text>
                  </View>
                  <TextInput
                    value={item.name}
                    onChangeText={(value) => updateItem(item.key, { name: value })}
                    placeholder="اسم الغرفة / البند (مثل: غرفة نوم 1)"
                    placeholderTextColor={colors.mutedForeground}
                    textAlign="right"
                    style={[...inputStyle, { flex: 1, backgroundColor: colors.card }]}
                  />
                  <Pressable onPress={() => duplicateItem(items[index]!)} hitSlop={8} accessibilityLabel="نسخ البند">
                    <Feather name="copy" size={17} color={colors.mutedForeground} />
                  </Pressable>
                  {items.length > 1 ? (
                    <Pressable onPress={() => setItems((current) => current.filter((entry) => entry.key !== item.key))} hitSlop={8} accessibilityLabel="حذف البند">
                      <Feather name="trash-2" size={17} color={colors.destructive} />
                    </Pressable>
                  ) : null}
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.methodRow}>
                  {METHODS.map((method) => {
                    const active = method.value === item.method;
                    return (
                      <Pressable key={method.value} onPress={() => updateItem(item.key, { method: method.value })} style={[styles.methodChip, {
                        backgroundColor: active ? colors.primary + '18' : colors.card,
                        borderColor: active ? colors.primary : colors.border,
                      }]}>
                        <Feather name={method.icon} size={13} color={active ? colors.primary : colors.mutedForeground} />
                        <Text style={[styles.methodText, { color: active ? colors.primary : colors.foreground }]}>{method.short}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <Text style={[styles.formula, { color: colors.mutedForeground }]}>
                  <Feather name="info" size={11} color={colors.mutedForeground} /> {info.formula} = {info.unitLabel}
                </Text>

                <View style={styles.dimsRow}>
                  {info.dims.map((dim) => (
                    <View key={dim} style={{ flex: 1 }}>
                      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
                        {dim === 'height' && item.method === 'volume' ? 'الارتفاع / العمق (م)' : dim === 'quantity' && item.method === 'count' ? 'العدد' : DIMENSION_LABELS[dim]}
                      </Text>
                      <TextInput
                        value={item[dim]}
                        onChangeText={(value) => updateItem(item.key, { [dim]: value })}
                        placeholder="0"
                        placeholderTextColor={colors.mutedForeground}
                        keyboardType="decimal-pad"
                        textAlign="center"
                        style={[...inputStyle, { backgroundColor: colors.card }]}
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
                          <TextInput value={item.repeat} onChangeText={(value) => updateItem(item.key, { repeat: value })} placeholder="1" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" textAlign="center" style={[...inputStyle, { backgroundColor: colors.card }]} />
                        </View>
                      ) : null}
                      {info.deduction ? (
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>خصم فتحات (م²)</Text>
                          <TextInput value={item.deduction} onChangeText={(value) => updateItem(item.key, { deduction: value })} placeholder="0" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" textAlign="center" style={[...inputStyle, { backgroundColor: colors.card }]} />
                        </View>
                      ) : null}
                    </View>
                  ) : (
                    <Pressable onPress={() => updateItem(item.key, { showOptions: true })} style={styles.optionsLink}>
                      <Feather name="sliders" size={12} color={colors.primary} />
                      <Text style={[styles.optionsText, { color: colors.primary }]}>
                        {info.deduction ? 'تكرار البند أو خصم أبواب وشبابيك' : 'تكرار البند (مثل عدد قواعد بنفس المقاس)'}
                      </Text>
                    </Pressable>
                  )
                ) : null}

                <View style={[styles.priceRow, { borderTopColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>السعر الإفرادي (د.أ / {info.unitLabel})</Text>
                    <TextInput value={item.unitPrice} onChangeText={(value) => updateItem(item.key, { unitPrice: value })} placeholder="0.00" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" textAlign="center" style={[...inputStyle, { backgroundColor: colors.card }]} />
                  </View>
                  <View style={styles.resultBox}>
                    <Text style={[styles.resultQty, { color: colors.foreground }]}>
                      {item.calculated === null ? '—' : `${formatQty(item.calculated)} ${info.unitLabel}`}
                    </Text>
                    <Text style={[styles.resultAmount, { color: colors.primary }]}>
                      {item.amount === null ? 'أكمل القيم' : formatAmount(item.amount)}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
          <Pressable onPress={addItem} style={[styles.addRowButton, { borderColor: colors.primary }]}>
            <Feather name="plus" size={17} color={colors.primary} />
            <Text style={[styles.addRowText, { color: colors.primary }]}>إضافة غرفة / بند</Text>
          </Pressable>
        </View>

        {/* 3. Extras */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <SectionTitle number="3" title="مبالغ إضافية" hint="مثل نقل، مواد مساعدة، أو أجور إضافية" colors={colors} />
            </View>
            <Pressable onPress={() => setExtras((current) => [...current, { key: newKey(), description: '', amount: '' }])} style={[styles.iconButton, { borderWidth: 1, borderColor: colors.border }]} accessibilityLabel="إضافة مبلغ">
              <Feather name="plus" size={18} color={colors.primary} />
            </Pressable>
          </View>
          {extras.map((extra) => (
            <View key={extra.key} style={styles.row}>
              <TextInput value={extra.description} onChangeText={(value) => updateExtra(extra.key, { description: value })} placeholder="وصف الإضافة" placeholderTextColor={colors.mutedForeground} textAlign="right" style={[...inputStyle, { flex: 1 }]} />
              <TextInput value={extra.amount} onChangeText={(value) => updateExtra(extra.key, { amount: value })} placeholder="المبلغ" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" textAlign="center" style={[...inputStyle, { width: 92 }]} />
              <Pressable onPress={() => setExtras((current) => current.filter((entry) => entry.key !== extra.key))} hitSlop={8} accessibilityLabel="حذف المبلغ">
                <Feather name="x" size={18} color={colors.destructive} />
              </Pressable>
            </View>
          ))}
          <TextInput value={notes} onChangeText={setNotes} placeholder="ملاحظات (اختياري)" placeholderTextColor={colors.mutedForeground} textAlign="right" multiline style={[...inputStyle, styles.notes]} />
        </View>

        {/* 4. Craftsman & posting */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <SectionTitle number="4" title="حساب الصنايعي" hint="اختياري: يُضاف مبلغ الكيل إلى كشف حساب الصنايعي عند الترحيل" colors={colors} />
          <CraftsmanPicker craftsmen={craftsmen} selectedId={craftsmanId} onSelect={setCraftsmanId} />
        </View>

        <View style={[styles.summary, { backgroundColor: colors.primary + '10', borderColor: colors.primary + '40' }]}>
          {quantityByUnit.map(([unit, quantity]) => (
            <View key={unit} style={styles.summaryLine}>
              <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>مجموع الكميات ({unitLabel(unit)})</Text>
              <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatQty(quantity)}</Text>
            </View>
          ))}
          <View style={styles.summaryLine}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>قيمة الأعمال</Text>
            <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatAmount(itemsTotal)}</Text>
          </View>
          <View style={styles.summaryLine}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>الإضافات</Text>
            <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatAmount(extrasTotal)}</Text>
          </View>
          <View style={[styles.summaryLine, styles.summaryTotal, { borderTopColor: colors.primary + '40' }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الإجمالي</Text>
            <Text style={[styles.grandTotal, { color: colors.primary }]}>{formatAmount(total)}</Text>
          </View>
          <View style={[styles.postRow, { borderTopColor: colors.primary + '30' }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.foreground, marginTop: 0 }]}>
                {selectedCraftsman ? `ترحيل إلى حساب ${selectedCraftsman.name}` : 'ترحيل إلى مصاريف المشروع'}
              </Text>
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                {selectedCraftsman
                  ? 'يُسجل الإجمالي مرة واحدة كمستحق للصنايعي ضمن مصاريف المشروع، ثم يُقفل الكيل.'
                  : 'يُسجل الإجمالي مرة واحدة ضمن مصاريف المشروع، ثم يُقفل الكيل. يمكنك الترحيل لاحقًا.'}
              </Text>
            </View>
            <Switch
              value={postNow}
              onValueChange={setPostNow}
              trackColor={{ false: colors.border, true: colors.primary + '80' }}
              thumbColor={postNow ? colors.primary : colors.mutedForeground}
            />
          </View>
        </View>

        {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
        <Pressable onPress={save} disabled={pending} style={[styles.saveButton, { backgroundColor: pending ? colors.muted : colors.primary }]}>
          {pending
            ? <ActivityIndicator color={colors.primaryForeground} />
            : <>
                <Feather name="save" size={18} color={colors.primaryForeground} />
                <Text style={[styles.saveText, { color: colors.primaryForeground }]}>
                  {postNow ? 'حفظ وترحيل' : editing ? 'حفظ التعديل' : 'حفظ الكيل'}
                </Text>
              </>}
        </Pressable>
      </KeyboardAwareScrollViewCompat>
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
  content: { padding: 14, paddingBottom: 48, gap: 12 },
  projectBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 10 },
  projectName: { flex: 1, fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  card: { borderWidth: 1, borderRadius: 16, padding: 13, gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  stepBadge: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right' },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right', marginTop: 2 },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 10.5, lineHeight: 17, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 6 },
  addChip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderStyle: 'dashed' },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  newTradeBox: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconButton: { width: 40, height: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, fontFamily: 'Cairo_400Regular', fontSize: 13 },
  itemCard: { borderWidth: 1, borderRadius: 13, padding: 10, gap: 8 },
  itemHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemBadge: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  itemBadgeText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  methodRow: { gap: 6, paddingVertical: 2 },
  methodChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
  methodText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  formula: { fontFamily: 'Cairo_400Regular', fontSize: 10.5, textAlign: 'right' },
  dimsRow: { flexDirection: 'row', gap: 7 },
  fieldLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'center', marginBottom: 3 },
  optionsLink: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  optionsText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10.5 },
  priceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  resultBox: { flex: 1, alignItems: 'flex-start', justifyContent: 'center', minHeight: 44 },
  resultQty: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  resultAmount: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  addRowButton: { minHeight: 44, borderWidth: 1, borderStyle: 'dashed', borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  addRowText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  notes: { minHeight: 64, textAlignVertical: 'top', paddingTop: 10 },
  summary: { borderWidth: 1, borderRadius: 16, padding: 13, gap: 6 },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  summaryValue: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  summaryTotal: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 2 },
  grandTotal: { fontFamily: 'Cairo_700Bold', fontSize: 19 },
  postRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9, marginTop: 4 },
  error: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  saveButton: { minHeight: 50, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  saveText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
});
