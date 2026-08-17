import React, { useState, useMemo } from 'react';
import { View, Text, Modal, FlatList, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

interface Project {
  id: number;
  name: string;
  createdAt?: string;
}

interface Props {
  value: number | null;
  onSelect: (id: number) => void;
  projects: Project[];
  placeholder?: string;
}

export function ProjectPickerDropdown({ value, onSelect, projects, placeholder = 'اختر المشروع' }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);

  // Sort newest first (descending by createdAt or id)
  const sorted = useMemo(
    () =>
      [...projects].sort((a, b) => {
        if (a.createdAt && b.createdAt) return b.createdAt.localeCompare(a.createdAt);
        return b.id - a.id;
      }),
    [projects],
  );

  const selected = sorted.find(p => p.id === value);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[s.trigger, { backgroundColor: colors.card, borderColor: selected ? colors.primary : colors.border }]}
      >
        <Text
          style={[s.triggerText, { color: selected ? colors.foreground : colors.mutedForeground }]}
          numberOfLines={1}
        >
          {selected ? selected.name : placeholder}
        </Text>
        <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <View style={[s.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[s.sheetHeader, { borderBottomColor: colors.border }]}>
              <Text style={[s.sheetTitle, { color: colors.foreground }]}>اختر المشروع</Text>
              <Pressable onPress={() => setOpen(false)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>

            {sorted.length === 0 ? (
              <Text style={[s.empty, { color: colors.mutedForeground }]}>لا توجد مشاريع متاحة</Text>
            ) : (
              <FlatList
                data={sorted}
                keyExtractor={p => String(p.id)}
                showsVerticalScrollIndicator={false}
                renderItem={({ item }) => {
                  const isSelected = item.id === value;
                  return (
                    <Pressable
                      style={[
                        s.row,
                        {
                          borderBottomColor: colors.border,
                          backgroundColor: isSelected ? colors.primary + '15' : 'transparent',
                        },
                      ]}
                      onPress={() => { onSelect(item.id); setOpen(false); }}
                    >
                      <Feather
                        name="folder"
                        size={18}
                        color={isSelected ? colors.primary : colors.mutedForeground}
                        style={{ marginLeft: 10 }}
                      />
                      <Text style={[s.rowText, { color: isSelected ? colors.primary : colors.foreground }]}>
                        {item.name}
                      </Text>
                      {isSelected && <Feather name="check" size={16} color={colors.primary} />}
                    </Pressable>
                  );
                }}
              />
            )}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 52,
    borderWidth: 1.5,
    borderRadius: 10,
    paddingHorizontal: 14,
  },
  triggerText: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, flex: 1, textAlign: 'right', marginLeft: 8 },
  overlay: { flex: 1, backgroundColor: '#00000055', justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    maxHeight: '60%',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  sheetTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  rowText: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, flex: 1, textAlign: 'right' },
  empty: { fontFamily: 'Cairo_400Regular', textAlign: 'center', padding: 32, fontSize: 15 },
});
