import React, { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Craftsman } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

type Props = {
  craftsmen: Craftsman[];
  selectedId: number | null;
  onSelect: (craftsmanId: number | null) => void;
  disabled?: boolean;
};

/** Searchable picker for the craftsmen already defined in the app. */
export function CraftsmanPicker({ craftsmen, selectedId, onSelect, disabled }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = craftsmen.find((item) => item.id === selectedId) ?? null;
  const filtered = useMemo(() => {
    const term = search.trim();
    if (!term) return craftsmen;
    return craftsmen.filter((item) => item.name.includes(term) || item.category.includes(term) || (item.phone ?? '').includes(term));
  }, [craftsmen, search]);

  return (
    <>
      <Pressable
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={[styles.trigger, { borderColor: selected ? colors.primary : colors.border, backgroundColor: colors.background, opacity: disabled ? 0.6 : 1 }]}
        accessibilityRole="button"
        accessibilityLabel="اختيار الصنايعي"
      >
        <View style={[styles.avatar, { backgroundColor: (selected ? colors.primary : colors.mutedForeground) + '18' }]}>
          <Feather name="user" size={17} color={selected ? colors.primary : colors.mutedForeground} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.triggerTitle, { color: colors.foreground }]} numberOfLines={1}>
            {selected ? selected.name : 'بدون صنايعي'}
          </Text>
          <Text style={[styles.triggerHint, { color: colors.mutedForeground }]} numberOfLines={1}>
            {selected ? `التصنيف: ${selected.category}` : 'اختر صنايعيًا لإضافة المبلغ إلى حسابه'}
          </Text>
        </View>
        {selected && !disabled ? (
          <Pressable onPress={() => onSelect(null)} hitSlop={10} accessibilityLabel="إزالة الصنايعي">
            <Feather name="x" size={18} color={colors.mutedForeground} />
          </Pressable>
        ) : (
          <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
        )}
      </Pressable>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.sheet, { backgroundColor: colors.card, paddingBottom: insets.bottom + 12 }]}>
            <View style={styles.sheetHeader}>
              <Text style={[styles.sheetTitle, { color: colors.foreground }]}>اختر الصنايعي</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityLabel="إغلاق">
                <Feather name="x" size={22} color={colors.mutedForeground} />
              </Pressable>
            </View>
            <View style={[styles.searchBox, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <Feather name="search" size={16} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="ابحث بالاسم أو التصنيف"
                placeholderTextColor={colors.mutedForeground}
                textAlign="right"
                style={[styles.searchInput, { color: colors.foreground }]}
              />
            </View>
            <FlatList
              data={filtered}
              keyExtractor={(item) => String(item.id)}
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 420 }}
              ListEmptyComponent={
                <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                  لا يوجد صنايعية مطابقون. يضيف المدير الصنايعية من شاشة الصنايعية.
                </Text>
              }
              renderItem={({ item }) => {
                const active = item.id === selectedId;
                return (
                  <Pressable
                    onPress={() => { onSelect(item.id); setOpen(false); setSearch(''); }}
                    style={[styles.row, { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '10' : 'transparent' }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowName, { color: colors.foreground }]}>{item.name}</Text>
                      <Text style={[styles.rowHint, { color: colors.mutedForeground }]}>
                        {item.category}{item.phone ? ` · ${item.phone}` : ''}
                      </Text>
                    </View>
                    {active ? <Feather name="check-circle" size={18} color={colors.primary} /> : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, padding: 10 },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  triggerTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  triggerHint: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 10 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 11, paddingHorizontal: 10 },
  searchInput: { flex: 1, minHeight: 42, fontFamily: 'Cairo_400Regular', fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 11, padding: 11, marginBottom: 7 },
  rowName: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  rowHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  empty: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center', padding: 18, lineHeight: 20 },
});
