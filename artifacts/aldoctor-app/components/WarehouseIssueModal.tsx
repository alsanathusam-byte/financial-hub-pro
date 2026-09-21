import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import {
  WarehouseMaterial,
  useCreateWarehouseIssue,
  useGetWarehouseSummary,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

type Props = {
  visible: boolean;
  projectId: number;
  onClose: () => void;
  onSuccess: () => void;
};

type Line = { materialId: number; quantity: string };

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');

export function WarehouseIssueModal({ visible, projectId, onClose, onSuccess }: Props) {
  const colors = useColors();
  const { data: summary } = useGetWarehouseSummary();
  const mutation = useCreateWarehouseIssue();
  const materials = summary?.materials ?? [];
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return materials.filter((material) => !query || material.name.toLocaleLowerCase().includes(query));
  }, [materials, search]);

  const total = lines.reduce((amount, line) => {
    const material = materials.find((item) => item.id === line.materialId);
    const quantity = Number(line.quantity);
    return material && Number.isFinite(quantity) && quantity > 0 ? amount + quantity * material.unitPrice : amount;
  }, 0);

  const add = (material: WarehouseMaterial) => {
    if (material.available <= 0 || lines.some((line) => line.materialId === material.id)) return;
    setLines((current) => [...current, { materialId: material.id, quantity: '' }]);
    setSearch('');
  };

  const submit = () => {
    setError(null);
    const items = lines
      .map((line) => ({ materialId: line.materialId, quantity: Number(line.quantity) }))
      .filter((item) => Number.isFinite(item.quantity) && item.quantity > 0);
    if (items.length === 0) {
      setError('أدخل كمية مادة واحدة على الأقل.');
      return;
    }
    const over = items.find((item) => item.quantity > (materials.find((material) => material.id === item.materialId)?.available ?? 0));
    if (over) {
      setError('الكمية المطلوبة تتجاوز الرصيد المتاح.');
      return;
    }
    mutation.mutate(
      { data: { projectId, date: todayDateOnly(), notes: notes.trim() || null, items } },
      {
        onSuccess: () => {
          setLines([]);
          setNotes('');
          setSearch('');
          onSuccess();
        },
        onError: (err: any) => setError(err.message || 'فشل تسجيل التوريد من المستودع.'),
      },
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="formSheet" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.foreground }]}>توريد من المستودع</Text>
          <Pressable onPress={onClose} style={styles.iconButton}>
            <Feather name="x" size={23} color={colors.foreground} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>اختر المواد والكميات، وسيُحسب السعر من رصيد المستودع.</Text>
          <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="search" size={17} color={colors.mutedForeground} />
            <TextInput value={search} onChangeText={setSearch} placeholder="ابحث باسم المادة" placeholderTextColor={colors.mutedForeground} style={[styles.searchInput, { color: colors.foreground }]} textAlign="right" />
          </View>
          {filtered.slice(0, 8).map((material) => (
            <Pressable key={material.id} style={[styles.result, { borderBottomColor: colors.border, opacity: material.available <= 0 ? 0.5 : 1 }]} onPress={() => add(material)} disabled={material.available <= 0 || lines.some((line) => line.materialId === material.id)}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: colors.foreground }]}>{material.name}</Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>متاح {material.available} • {material.unitPrice.toFixed(3)} د.أ للوحدة</Text>
              </View>
              <Feather name={lines.some((line) => line.materialId === material.id) ? 'check' : 'plus'} size={18} color={colors.primary} />
            </Pressable>
          ))}
          {lines.map((line) => {
            const material = materials.find((item) => item.id === line.materialId);
            if (!material) return null;
            return (
              <View key={line.materialId} style={[styles.line, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.name, { color: colors.foreground }]}>{material.name}</Text>
                  <Text style={[styles.meta, { color: colors.mutedForeground }]}>السعر {material.unitPrice.toFixed(3)} د.أ • المتاح {material.available}</Text>
                </View>
                <TextInput value={line.quantity} onChangeText={(value) => setLines((current) => current.map((item) => item.materialId === line.materialId ? { ...item, quantity: value } : item))} placeholder="الكمية" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" style={[styles.quantity, { color: colors.foreground, borderColor: colors.border }]} textAlign="center" />
                <Pressable onPress={() => setLines((current) => current.filter((item) => item.materialId !== line.materialId))} style={styles.iconButton}>
                  <Feather name="trash-2" size={17} color={colors.destructive} />
                </Pressable>
              </View>
            );
          })}
          <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
          <TextInput value={notes} onChangeText={setNotes} placeholder="ملاحظات اختيارية" placeholderTextColor={colors.mutedForeground} multiline style={[styles.notes, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]} textAlign="right" />
          <Text style={[styles.total, { color: colors.primary }]}>الإجمالي المحسوب: {total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ</Text>
          {error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
          <Pressable style={[styles.submit, { backgroundColor: mutation.isPending ? colors.muted : colors.primary }]} onPress={submit} disabled={mutation.isPending}>
            {mutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.submitText, { color: colors.primaryForeground }]}>حفظ وتسجيل حركة الصرف</Text>}
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 28 },
  header: { minHeight: 64, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 19 },
  iconButton: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right', marginBottom: 12 },
  searchBox: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  result: { minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  meta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  line: { borderWidth: 1, borderRadius: 11, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  quantity: { width: 78, minHeight: 42, borderWidth: 1, borderRadius: 8, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right', marginTop: 16, marginBottom: 6 },
  notes: { minHeight: 70, borderWidth: 1, borderRadius: 9, padding: 10, fontFamily: 'Cairo_400Regular', textAlignVertical: 'top' },
  total: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right', marginTop: 14 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right', marginTop: 8 },
  submit: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  submitText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
});