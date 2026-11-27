import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { format } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListCostsQueryKey,
  getListProjectsQueryKey,
  getListSiteMeasurementsQueryKey,
  useCreateSiteMeasurement,
  useDeleteSiteMeasurement,
  useListProjects,
  useListSiteMeasurements,
  useUpdateSiteMeasurement,
  SiteMeasurement,
} from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useColors } from '@/hooks/useColors';

type Unit = 'm2' | 'linear_meter' | 'piece' | 'lump_sum';
type RoomDraft = { key: string; roomName: string; length: string; width: string; quantity: string };
type ExtraDraft = { key: string; description: string; amount: string };

const units: Array<{ value: Unit; label: string }> = [
  { value: 'm2', label: 'متر مربع' },
  { value: 'linear_meter', label: 'متر طولي' },
  { value: 'piece', label: 'قطعة' },
  { value: 'lump_sum', label: 'مقطوعية' },
];
const trades = ['تكسير', 'بلاط', 'دهان', 'جبس', 'أعمال أخرى'];
const numberFromText = (value: string): number | null => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};
const formatAmount = (value: number) => `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const emptyRoom = (): RoomDraft => ({ key: newKey(), roomName: '', length: '', width: '', quantity: '' });

export default function SiteMeasurementsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = Number(id);
  const colors = useColors();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const project = projects?.find((item) => item.id === projectId);
  const { data: measurements, isLoading } = useListSiteMeasurements(projectId);
  const createMeasurement = useCreateSiteMeasurement();
  const updateMeasurement = useUpdateSiteMeasurement();
  const deleteMeasurement = useDeleteSiteMeasurement();

  const [trade, setTrade] = useState('بلاط');
  const [customTrade, setCustomTrade] = useState('');
  const [title, setTitle] = useState('');
  const [unit, setUnit] = useState<Unit>('m2');
  const [unitPrice, setUnitPrice] = useState('');
  const [rooms, setRooms] = useState<RoomDraft[]>([emptyRoom()]);
  const [extras, setExtras] = useState<ExtraDraft[]>([]);
  const [notes, setNotes] = useState('');
  const [addToProjectCosts, setAddToProjectCosts] = useState(false);
  const [editing, setEditing] = useState<SiteMeasurement | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effectiveTrade = trade === 'أعمال أخرى' ? customTrade.trim() : trade;
  const computedRooms = useMemo(() => rooms.map((room) => {
    const length = numberFromText(room.length);
    const width = numberFromText(room.width);
    const manualQuantity = numberFromText(room.quantity);
    const quantity = unit === 'm2'
      ? length !== null && width !== null && length > 0 && width > 0 ? length * width : null
      : unit === 'linear_meter'
        ? length !== null && length > 0 ? length : null
        : manualQuantity !== null && manualQuantity > 0 ? manualQuantity : null;
    return { ...room, calculatedQuantity: quantity };
  }), [rooms, unit]);
  const totalQuantity = computedRooms.reduce((sum, room) => sum + (room.calculatedQuantity ?? 0), 0);
  const parsedUnitPriceValue = numberFromText(unitPrice);
  const parsedUnitPrice = parsedUnitPriceValue ?? 0;
  const extrasTotal = extras.reduce((sum, extra) => sum + (numberFromText(extra.amount) ?? 0), 0);
  const total = totalQuantity * parsedUnitPrice + extrasTotal;
  const pending = createMeasurement.isPending || updateMeasurement.isPending;

  const updateRoom = (key: string, field: keyof Omit<RoomDraft, 'key'>, value: string) => {
    setRooms((current) => current.map((room) => room.key === key ? { ...room, [field]: value } : room));
  };
  const updateExtra = (key: string, field: keyof Omit<ExtraDraft, 'key'>, value: string) => {
    setExtras((current) => current.map((extra) => extra.key === key ? { ...extra, [field]: value } : extra));
  };
  const resetForm = () => {
    setEditing(null);
    setTrade('بلاط');
    setCustomTrade('');
    setTitle('');
    setUnit('m2');
    setUnitPrice('');
    setRooms([emptyRoom()]);
    setExtras([]);
    setNotes('');
    setAddToProjectCosts(false);
    setError(null);
  };
  const editMeasurement = (measurement: SiteMeasurement) => {
    if (measurement.costId !== null) return;
    setEditing(measurement);
    const knownTrade = trades.includes(measurement.trade);
    setTrade(knownTrade ? measurement.trade : 'أعمال أخرى');
    setCustomTrade(knownTrade ? '' : measurement.trade);
    setTitle(measurement.title);
    setUnit(measurement.unit as Unit);
    setUnitPrice(String(measurement.unitPrice));
    setRooms(measurement.rooms.map((room) => ({
      key: newKey(),
      roomName: room.roomName,
      length: room.length == null ? '' : String(room.length),
      width: room.width == null ? '' : String(room.width),
      quantity: room.quantity == null ? '' : String(room.quantity),
    })));
    setExtras(measurement.extras.map((extra) => ({
      key: newKey(),
      description: extra.description,
      amount: String(extra.amount),
    })));
    setNotes(measurement.notes ?? '');
    setAddToProjectCosts(false);
    setError(null);
  };
  const refreshProjectData = () => {
    queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(projectId) });
    queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
  };

  const save = () => {
    setError(null);
    if (!effectiveTrade) return setError('اكتب نوع العمل.');
    if (!title.trim()) return setError('اكتب وصف العمل أو اسم البند.');
    if (computedRooms.some((room) => !room.roomName.trim() || room.calculatedQuantity === null)) {
      return setError(unit === 'm2'
        ? 'أدخل اسم كل غرفة وطولها وعرضها بقيم أكبر من صفر.'
        : unit === 'linear_meter'
          ? 'أدخل اسم البند وطوله بقيمة أكبر من صفر.'
          : 'أدخل اسم البند والكمية بقيم أكبر من صفر.');
    }
    if (parsedUnitPriceValue === null || parsedUnitPrice < 0 || !Number.isFinite(parsedUnitPrice)) return setError('أدخل سعرًا إفراديًا صحيحًا.');
    if (extras.some((extra) => !extra.description.trim() || numberFromText(extra.amount) === null || Number(extra.amount) < 0)) {
      return setError('أكمل وصف ومبلغ كل إضافة أو احذف السطر الفارغ.');
    }
    const data = {
      date: editing ? editing.date : format(new Date(), 'yyyy-MM-dd'),
      trade: effectiveTrade,
      title: title.trim(),
      unit,
      unitPrice: parsedUnitPrice,
      rooms: computedRooms.map((room) => ({
        roomName: room.roomName.trim(),
        length: numberFromText(room.length),
        width: numberFromText(room.width),
        quantity: numberFromText(room.quantity),
      })),
      extras: extras.map((extra) => ({ description: extra.description.trim(), amount: Number(extra.amount) })),
      notes: notes.trim() || null,
      addToProjectCosts,
    };
    const onSuccess = () => {
      refreshProjectData();
      resetForm();
    };
    const onError = (mutationError: Error) => setError(mutationError.message || 'تعذر حفظ القياس.');
    if (editing) {
      updateMeasurement.mutate({ id: editing.id, data }, { onSuccess, onError });
    } else {
      createMeasurement.mutate({ id: projectId, data }, { onSuccess, onError });
    }
  };

  const confirmDelete = (measurement: SiteMeasurement) => {
    Alert.alert('حذف القياس', `هل تريد حذف «${measurement.title}»؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => deleteMeasurement.mutate({ id: measurement.id }, {
          onSuccess: refreshProjectData,
          onError: (mutationError) => Alert.alert('تعذر الحذف', mutationError.message || 'لا يمكن حذف هذا القياس.'),
        }),
      },
    ]);
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      bottomOffset={28}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.projectBanner, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Feather name="home" size={18} color={colors.primary} />
        <Text style={[styles.projectName, { color: colors.foreground }]}>{project?.name ?? 'المشروع'}</Text>
      </View>
      <View style={[styles.intro, { backgroundColor: colors.primary + '10', borderColor: colors.primary + '35' }]}>
        <Text style={[styles.introTitle, { color: colors.primary }]}>قياس الأعمال حسب الغرف</Text>
        <Text style={[styles.introText, { color: colors.mutedForeground }]}>
          أدخل الأبعاد لتحسب المساحة تلقائيًا، ثم أضف السعر وأي مبالغ إضافية.
        </Text>
      </View>

      <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.cardHeading}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>{editing ? 'تعديل القياس' : 'قياس جديد'}</Text>
          {editing ? (
            <Pressable onPress={resetForm} accessibilityLabel="إلغاء التعديل">
              <Feather name="x-circle" size={21} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        <Text style={[styles.label, { color: colors.foreground }]}>نوع الصناعة</Text>
        <View style={styles.chips}>
          {trades.map((item) => (
            <Pressable key={item} onPress={() => setTrade(item)} style={[styles.chip, {
              backgroundColor: trade === item ? colors.primary : colors.background,
              borderColor: trade === item ? colors.primary : colors.border,
            }]}>
              <Text style={[styles.chipText, { color: trade === item ? colors.primaryForeground : colors.foreground }]}>{item}</Text>
            </Pressable>
          ))}
        </View>
        {trade === 'أعمال أخرى' ? (
          <TextInput
            value={customTrade}
            onChangeText={setCustomTrade}
            placeholder="مثال: تمديدات صحية"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
          />
        ) : null}

        <Text style={[styles.label, { color: colors.foreground }]}>وصف العمل / البند</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="مثال: بلاط أرضيات الدور الأول"
          placeholderTextColor={colors.mutedForeground}
          textAlign="right"
          style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
        />

        <Text style={[styles.label, { color: colors.foreground }]}>طريقة الحساب</Text>
        <View style={styles.chips}>
          {units.map((item) => (
            <Pressable key={item.value} onPress={() => {
              setUnit(item.value);
              setRooms((current) => current.map((room) => item.value === 'm2'
                ? { ...room, quantity: '' }
                : item.value === 'linear_meter'
                  ? { ...room, width: '', quantity: '' }
                  : { ...room, length: '', width: '' }));
            }} style={[styles.chip, {
              backgroundColor: unit === item.value ? colors.primary : colors.background,
              borderColor: unit === item.value ? colors.primary : colors.border,
            }]}>
              <Text style={[styles.chipText, { color: unit === item.value ? colors.primaryForeground : colors.foreground }]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>

        {computedRooms.map((room, index) => (
          <View key={room.key} style={[styles.roomCard, { borderColor: colors.border, backgroundColor: colors.background }]}>
            <View style={styles.roomHeader}>
              <Text style={[styles.roomNumber, { color: colors.primary }]}>{unit === 'm2' ? `الغرفة ${index + 1}` : `البند ${index + 1}`}</Text>
              {rooms.length > 1 ? (
                <Pressable onPress={() => setRooms((current) => current.filter((item) => item.key !== room.key))} accessibilityLabel="حذف الصف">
                  <Feather name="trash-2" size={16} color={colors.destructive} />
                </Pressable>
              ) : null}
            </View>
            <TextInput
              value={room.roomName}
              onChangeText={(value) => updateRoom(room.key, 'roomName', value)}
              placeholder={unit === 'm2' ? 'اسم الغرفة' : 'اسم البند أو المكان'}
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
              style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
            />
            <View style={styles.dimensionRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{unit === 'm2' ? 'الطول (م)' : unit === 'linear_meter' ? 'الطول (م)' : 'الكمية'}</Text>
                <TextInput
                  value={unit === 'piece' || unit === 'lump_sum' ? room.quantity : room.length}
                  onChangeText={(value) => updateRoom(room.key, unit === 'piece' || unit === 'lump_sum' ? 'quantity' : 'length', value)}
                  placeholder="0"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad"
                  textAlign="center"
                  style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                />
              </View>
              {unit === 'm2' ? (
                <View style={{ flex: 1 }}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>العرض (م)</Text>
                  <TextInput
                    value={room.width}
                    onChangeText={(value) => updateRoom(room.key, 'width', value)}
                    placeholder="0"
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="decimal-pad"
                    textAlign="center"
                    style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
                  />
                </View>
              ) : null}
            </View>
            <View style={[styles.quantityRow, { borderTopColor: colors.border }]}>
              <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>الكمية المحسوبة</Text>
              <Text style={[styles.quantityValue, { color: colors.primary }]}>
                {room.calculatedQuantity === null ? 'أدخل القيم لحسابها' : `${room.calculatedQuantity.toFixed(3)} ${units.find((item) => item.value === unit)?.label}`}
              </Text>
            </View>
          </View>
        ))}
        <Pressable onPress={() => setRooms((current) => [...current, emptyRoom()])} style={[styles.addRowButton, { borderColor: colors.primary }]}>
          <Feather name="plus" size={17} color={colors.primary} />
          <Text style={[styles.addRowText, { color: colors.primary }]}>{unit === 'm2' ? 'إضافة غرفة' : 'إضافة بند قياس'}</Text>
        </Pressable>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>السعر الإفرادي ({units.find((item) => item.value === unit)?.label}، د.أ)</Text>
          <TextInput
            value={unitPrice}
            onChangeText={setUnitPrice}
            placeholder="0.00"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="decimal-pad"
            textAlign="right"
            style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
          />
        </View>

        <View style={styles.extrasHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: colors.foreground }]}>مبالغ إضافية</Text>
            <Text style={[styles.helper, { color: colors.mutedForeground }]}>مثل النقل أو مواد مساعدة أو أجور إضافية.</Text>
          </View>
          <Pressable onPress={() => setExtras((current) => [...current, { key: newKey(), description: '', amount: '' }])} style={[styles.addExtra, { borderColor: colors.border }]}>
            <Feather name="plus" size={17} color={colors.primary} />
          </Pressable>
        </View>
        {extras.map((extra) => (
          <View key={extra.key} style={styles.extraRow}>
            <TextInput
              value={extra.description}
              onChangeText={(value) => updateExtra(extra.key, 'description', value)}
              placeholder="وصف الإضافة"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
              style={[styles.input, styles.extraDescription, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
            />
            <TextInput
              value={extra.amount}
              onChangeText={(value) => updateExtra(extra.key, 'amount', value)}
              placeholder="المبلغ"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="center"
              style={[styles.input, styles.extraAmount, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
            />
            <Pressable onPress={() => setExtras((current) => current.filter((item) => item.key !== extra.key))} accessibilityLabel="حذف المبلغ الإضافي">
              <Feather name="x" size={18} color={colors.destructive} />
            </Pressable>
          </View>
        ))}
        <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="اختياري"
          placeholderTextColor={colors.mutedForeground}
          textAlign="right"
          multiline
          style={[styles.input, styles.notes, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
        />
        <View style={[styles.totalBox, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}>
          <View style={styles.totalLine}>
            <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>المساحة / الكمية</Text>
            <Text style={[styles.totalValueSmall, { color: colors.foreground }]}>{totalQuantity.toFixed(3)}</Text>
          </View>
          <View style={styles.totalLine}>
            <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>قيمة العمل</Text>
            <Text style={[styles.totalValueSmall, { color: colors.foreground }]}>{formatAmount(totalQuantity * parsedUnitPrice)}</Text>
          </View>
          <View style={styles.totalLine}>
            <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>الإضافات</Text>
            <Text style={[styles.totalValueSmall, { color: colors.foreground }]}>{formatAmount(extrasTotal)}</Text>
          </View>
          <View style={[styles.totalLine, styles.finalTotal, { borderTopColor: colors.primary + '40' }]}>
            <Text style={[styles.totalLabel, { color: colors.foreground }]}>الإجمالي</Text>
            <Text style={[styles.totalValue, { color: colors.primary }]}>{formatAmount(total)}</Text>
          </View>
        </View>
        <View style={styles.costToggle}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: colors.foreground }]}>إضافة المجموع لمصاريف المشروع</Text>
            <Text style={[styles.helper, { color: colors.mutedForeground }]}>
              عند التفعيل يُسجل الإجمالي مرة واحدة ضمن مصاريف المشروع، ويُحفظ القياس معه.
            </Text>
          </View>
          <Switch
            value={addToProjectCosts}
            onValueChange={setAddToProjectCosts}
            trackColor={{ false: colors.border, true: colors.primary + '80' }}
            thumbColor={addToProjectCosts ? colors.primary : colors.mutedForeground}
          />
        </View>
        {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
        <Pressable onPress={save} disabled={pending} style={[styles.saveButton, { backgroundColor: pending ? colors.muted : colors.primary }]}>
          {pending
            ? <ActivityIndicator color={colors.primaryForeground} />
            : <><Feather name="save" size={18} color={colors.primaryForeground} /><Text style={[styles.saveText, { color: colors.primaryForeground }]}>{editing ? 'حفظ التعديل' : 'حفظ القياس'}</Text></>}
        </Pressable>
      </View>

      <View style={styles.savedHeader}>
        <Text style={[styles.cardTitle, { color: colors.foreground }]}>القياسات المحفوظة</Text>
        <Text style={[styles.savedCount, { color: colors.mutedForeground }]}>{measurements?.length ?? 0}</Text>
      </View>
      {isLoading ? <ActivityIndicator color={colors.primary} /> : null}
      {(measurements ?? []).map((measurement) => (
        <View key={measurement.id} style={[styles.measurementCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.savedCardHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.savedTitle, { color: colors.foreground }]}>{measurement.trade} · {measurement.title}</Text>
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>{measurement.date} · {measurement.rooms.length} بنود قياس</Text>
            </View>
            <Text style={[styles.savedTotal, { color: colors.primary }]}>{formatAmount(measurement.total)}</Text>
          </View>
          {measurement.rooms.map((room, index) => (
            <Text key={`${measurement.id}-${index}`} style={[styles.roomSummary, { color: colors.mutedForeground }]}>
              {room.roomName}: {room.length ?? '—'} × {room.width ?? '—'} = {room.calculatedQuantity.toFixed(3)} {measurement.unit === 'm2' ? 'م²' : measurement.unit === 'linear_meter' ? 'م' : 'وحدة'}
            </Text>
          ))}
          {measurement.costId !== null ? (
            <View style={[styles.linkedBadge, { backgroundColor: colors.accent + '15' }]}>
              <Feather name="check-circle" size={14} color={colors.accent} />
              <Text style={[styles.linkedText, { color: colors.accent }]}>أُضيف الإجمالي إلى مصاريف المشروع</Text>
            </View>
          ) : (
            <View style={styles.recordActions}>
              <Pressable onPress={() => editMeasurement(measurement)} style={[styles.smallAction, { borderColor: colors.border }]}>
                <Feather name="edit-2" size={14} color={colors.primary} />
                <Text style={[styles.smallActionText, { color: colors.foreground }]}>تعديل</Text>
              </Pressable>
              <Pressable onPress={() => confirmDelete(measurement)} style={[styles.smallAction, { borderColor: colors.border }]}>
                <Feather name="trash-2" size={14} color={colors.destructive} />
                <Text style={[styles.smallActionText, { color: colors.foreground }]}>حذف</Text>
              </Pressable>
            </View>
          )}
        </View>
      ))}
      {!isLoading && (measurements ?? []).length === 0 ? (
        <Text style={[styles.empty, { color: colors.mutedForeground }]}>لا توجد قياسات محفوظة لهذا المشروع.</Text>
      ) : null}
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 14, paddingBottom: 40, gap: 11 },
  projectBanner: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 13, padding: 12 },
  projectName: { flex: 1, fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  intro: { borderWidth: 1, borderRadius: 13, padding: 12 },
  introTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  introText: { fontFamily: 'Cairo_400Regular', fontSize: 11, lineHeight: 19, textAlign: 'right', marginTop: 3 },
  formCard: { borderWidth: 1, borderRadius: 16, padding: 13, gap: 9 },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, textAlign: 'right' },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right', marginTop: 3 },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 10, lineHeight: 17, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 17, paddingHorizontal: 9, paddingVertical: 6 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  input: { minHeight: 43, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, fontFamily: 'Cairo_400Regular', fontSize: 13 },
  roomCard: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 7 },
  roomHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roomNumber: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  dimensionRow: { flexDirection: 'row', gap: 8 },
  fieldLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', marginBottom: 3 },
  quantityRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7 },
  quantityValue: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right' },
  addRowButton: { minHeight: 40, borderWidth: 1, borderStyle: 'dashed', borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  addRowText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  inputGroup: { gap: 4 },
  extrasHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addExtra: { width: 34, height: 34, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  extraRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  extraDescription: { flex: 1 },
  extraAmount: { width: 90 },
  notes: { minHeight: 70, textAlignVertical: 'top', paddingTop: 10 },
  totalBox: { borderWidth: 1, borderRadius: 12, padding: 11, gap: 5 },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  totalValueSmall: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  finalTotal: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7, marginTop: 3 },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  costToggle: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 3 },
  error: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  saveButton: { minHeight: 47, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  saveText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  savedHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 7 },
  savedCount: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  measurementCard: { borderWidth: 1, borderRadius: 13, padding: 12, gap: 6 },
  savedCardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  savedTitle: { fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'right' },
  savedTotal: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  roomSummary: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  linkedBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5, marginTop: 3 },
  linkedText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  recordActions: { flexDirection: 'row', gap: 7, marginTop: 3 },
  smallAction: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 9, paddingHorizontal: 9, paddingVertical: 6 },
  smallActionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  empty: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center', padding: 16 },
});
