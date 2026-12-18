import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useListSupplierOptions } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

type SupplierPickerProps = {
  value: number | null;
  onChange: (supplierId: number | null) => void;
  label?: string;
};

export function SupplierPicker({ value, onChange, label = 'المورد (اختياري)' }: SupplierPickerProps) {
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  const [search, setSearch] = useState('');
  const { data: suppliers, isLoading } = useListSupplierOptions();
  const activeSuppliers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (suppliers ?? []).filter((supplier) => supplier.active && (!query || supplier.name.toLocaleLowerCase().includes(query)));
  }, [suppliers, search]);
  const selected = (suppliers ?? []).find((supplier) => supplier.id === value);

  const choose = (supplier: NonNullable<typeof suppliers>[number] | null) => {
    onChange(supplier?.id ?? null);
    setVisible(false);
    setSearch('');
  };

  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <Pressable
        style={[styles.trigger, { backgroundColor: colors.background, borderColor: colors.border }]}
        onPress={() => setVisible(true)}
        accessibilityLabel={label}
      >
        <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
        <Text style={[styles.triggerText, { color: selected ? colors.foreground : colors.mutedForeground }]}>
          {selected?.name ?? 'اختر موردًا أو اتركه بدون مورد'}
        </Text>
      </Pressable>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card }]}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.foreground }]}>اختيار المورد</Text>
              <Pressable onPress={() => setVisible(false)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Feather name="search" size={17} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="ابحث باسم المورد"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                textAlign="right"
                autoFocus
              />
            </View>
            {isLoading ? (
              <ActivityIndicator color={colors.primary} style={{ paddingVertical: 24 }} />
            ) : (
              <ScrollView style={{ maxHeight: 320 }} keyboardShouldPersistTaps="handled">
                <Pressable style={[styles.option, { borderBottomColor: colors.border }]} onPress={() => choose(null)}>
                  <Text style={[styles.optionName, { color: colors.mutedForeground }]}>بدون مورد</Text>
                  {!value && <Feather name="check" size={18} color={colors.primary} />}
                </Pressable>
                {activeSuppliers.map((supplier) => (
                  <Pressable key={supplier.id} style={[styles.option, { borderBottomColor: colors.border }]} onPress={() => choose(supplier)}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionName, { color: colors.foreground }]}>{supplier.name}</Text>
                      {supplier.phone ? <Text style={[styles.optionMeta, { color: colors.mutedForeground }]}>{supplier.phone}</Text> : null}
                    </View>
                    {value === supplier.id && <Feather name="check" size={18} color={colors.primary} />}
                  </Pressable>
                ))}
                {activeSuppliers.length === 0 && (
                  <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                    {suppliers?.length ? 'لا يوجد مورد مطابق للبحث' : 'لا يوجد موردون بعد'}
                  </Text>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  trigger: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  triggerText: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'right' },
  overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'center', padding: 20 },
  modal: { borderRadius: 16, padding: 18, maxHeight: '75%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  searchBox: { borderWidth: 1, borderRadius: 8, minHeight: 46, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  option: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  optionName: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'right' },
  optionMeta: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right' },
  empty: { fontFamily: 'Cairo_400Regular', textAlign: 'center', paddingVertical: 24 },
});