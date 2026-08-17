import React, { useState, useMemo } from 'react';
import { View, Text, Modal, FlatList, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

function getLastNDays(n: number) {
  const arabicDays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const result: Array<{ label: string; value: string; dateStr: string }> = [];
  for (let i = 0; i < n; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dayName = arabicDays[d.getDay()];
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    const value = `${year}-${month}-${day}`;
    const dateStr = `${day}/${month}/${year}`;
    const label = i === 0 ? 'اليوم' : i === 1 ? 'أمس' : dayName;
    result.push({ label, value, dateStr });
  }
  return result;
}

interface Props {
  value: string;          // YYYY-MM-DD or ''
  onSelect: (iso: string) => void;
  placeholder?: string;
  onClear?: () => void;
  /** Number of past days to show (default: 60 = ~2 months) */
  daysBack?: number;
}

export function DayPickerDropdown({ value, onSelect, placeholder = 'اختر تاريخ', onClear, daysBack = 60 }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const days = useMemo(() => getLastNDays(daysBack), [daysBack]);

  const selected = days.find(d => d.value === value);
  const displayText = selected ? `${selected.label}  ${selected.dateStr}` : placeholder;

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[s.trigger, { backgroundColor: colors.card, borderColor: colors.border }]}
      >
        <Text style={[s.triggerText, { color: selected ? colors.foreground : colors.mutedForeground }]} numberOfLines={1}>
          {displayText}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {value && onClear && (
            <Pressable hitSlop={6} onPress={(e) => { e.stopPropagation(); onClear(); }}>
              <Feather name="x" size={14} color={colors.mutedForeground} />
            </Pressable>
          )}
          <Feather name="calendar" size={16} color={colors.mutedForeground} />
        </View>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.overlay} onPress={() => setOpen(false)}>
          <View style={[s.sheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[s.sheetHeader, { borderBottomColor: colors.border }]}>
              <Text style={[s.sheetTitle, { color: colors.foreground }]}>اختر التاريخ</Text>
              <Pressable onPress={() => setOpen(false)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            <FlatList
              data={days}
              keyExtractor={d => d.value}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => {
                const isSelected = item.value === value;
                return (
                  <Pressable
                    style={[s.dayRow, { borderBottomColor: colors.border, backgroundColor: isSelected ? colors.primary + '15' : 'transparent' }]}
                    onPress={() => { onSelect(item.value); setOpen(false); }}
                  >
                    <Text style={[s.dayLabel, { color: isSelected ? colors.primary : colors.foreground }]}>{item.label}</Text>
                    <Text style={[s.dayDate, { color: isSelected ? colors.primary : colors.mutedForeground }]}>{item.dateStr}</Text>
                    {isSelected && <Feather name="check" size={16} color={colors.primary} style={{ marginRight: 4 }} />}
                  </Pressable>
                );
              }}
            />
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
    height: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
  },
  triggerText: { fontFamily: 'Cairo_400Regular', fontSize: 14, flex: 1, textAlign: 'right' },
  overlay: { flex: 1, backgroundColor: '#00000050', justifyContent: 'flex-end' },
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
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  dayLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, width: 80, textAlign: 'right' },
  dayDate: { fontFamily: 'Cairo_400Regular', fontSize: 14, flex: 1, textAlign: 'right' },
});
