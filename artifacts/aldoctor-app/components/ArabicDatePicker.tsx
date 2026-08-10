import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useColors } from '@/hooks/useColors';

const DAY_NAMES = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];

// JS getDay(): 0=Sun,1=Mon,...,6=Sat
// Arabic map: السبت->6, الأحد->0, الاثنين->1,..., الجمعة->5
const JS_DAY_MAP: Record<string, number> = {
  'السبت': 6,
  'الأحد': 0,
  'الاثنين': 1,
  'الثلاثاء': 2,
  'الأربعاء': 3,
  'الخميس': 4,
  'الجمعة': 5,
};
const JS_DAY_TO_ARABIC = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** Produce a date-only string YYYY-MM-DD. Avoids timezone shift issues from toISOString(). */
function toDateOnly(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Validate that d/m/y is a real calendar date (catches 31/02, 29/02 on non-leap years, etc.) */
function isValidDate(y: number, m: number, d: number): boolean {
  if (isNaN(d) || isNaN(m) || isNaN(y)) return false;
  if (m < 1 || m > 12) return false;
  if (d < 1) return false;
  if (y < 2000 || y > 2100) return false;
  // Build date and confirm it didn't overflow into the next month
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Parse a YYYY-MM-DD string safely without timezone shift. */
function parseDateOnly(iso: string): { y: number; m: number; d: number } | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return { y: parseInt(match[1], 10), m: parseInt(match[2], 10), d: parseInt(match[3], 10) };
}

interface Props {
  value: string; // YYYY-MM-DD or ISO date string
  onChange: (dateOnly: string) => void; // emits YYYY-MM-DD
  label?: string;
}

export function ArabicDatePicker({ value, onChange, label }: Props) {
  const colors = useColors();

  const initParsed = parseDateOnly(value) ?? { y: new Date().getFullYear(), m: new Date().getMonth() + 1, d: new Date().getDate() };

  const [day, setDay] = useState(String(initParsed.d));
  const [month, setMonth] = useState(String(initParsed.m));
  const [year, setYear] = useState(String(initParsed.y));
  const [dayName, setDayName] = useState(() => {
    const date = new Date(initParsed.y, initParsed.m - 1, initParsed.d);
    return JS_DAY_TO_ARABIC[date.getDay()];
  });
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    const d = parseInt(day, 10);
    const m = parseInt(month, 10);
    const y = parseInt(year, 10);
    if (isValidDate(y, m, d)) {
      setValidationError(null);
      const date = new Date(y, m - 1, d);
      setDayName(JS_DAY_TO_ARABIC[date.getDay()]);
      onChange(toDateOnly(y, m, d));
    } else if (day && month && year) {
      // Only show error if all fields have input
      setValidationError('التاريخ غير صحيح');
    }
  }, [day, month, year]);

  const handleDayNamePress = (name: string) => {
    const targetJsDay = JS_DAY_MAP[name];
    const d = parseInt(day, 10);
    const m = parseInt(month, 10);
    const y = parseInt(year, 10);
    const current = new Date(
      isNaN(y) ? new Date().getFullYear() : y,
      isNaN(m) ? new Date().getMonth() : m - 1,
      isNaN(d) ? new Date().getDate() : d
    );
    const currentJsDay = current.getDay();
    let diff = targetJsDay - currentJsDay;
    if (diff < 0) diff += 7;
    const target = new Date(current);
    target.setDate(current.getDate() + diff);
    setDay(String(target.getDate()));
    setMonth(String(target.getMonth() + 1));
    setYear(String(target.getFullYear()));
    setDayName(name);
  };

  return (
    <View>
      {label && (
        <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      )}

      {/* Day name chips (scrollable) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipRow}
      >
        {DAY_NAMES.map(name => (
          <Pressable
            key={name}
            style={[
              styles.chip,
              {
                backgroundColor: dayName === name ? colors.primary : colors.background,
                borderColor: dayName === name ? colors.primary : colors.border,
              },
            ]}
            onPress={() => handleDayNamePress(name)}
          >
            <Text
              style={[
                styles.chipText,
                { color: dayName === name ? colors.primaryForeground : colors.foreground },
              ]}
            >
              {name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Day / Month / Year inputs */}
      <View style={styles.dateRow}>
        <View style={styles.dateField}>
          <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>يوم</Text>
          <TextInput
            style={[
              styles.dateInput,
              {
                backgroundColor: colors.background,
                color: colors.foreground,
                borderColor: validationError ? colors.destructive : colors.input,
              },
            ]}
            value={day}
            onChangeText={setDay}
            keyboardType="number-pad"
            placeholder="1"
            placeholderTextColor={colors.mutedForeground}
            textAlign="center"
            maxLength={2}
          />
        </View>
        <Text style={[styles.separator, { color: colors.mutedForeground }]}>/</Text>
        <View style={styles.dateField}>
          <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>شهر</Text>
          <TextInput
            style={[
              styles.dateInput,
              {
                backgroundColor: colors.background,
                color: colors.foreground,
                borderColor: validationError ? colors.destructive : colors.input,
              },
            ]}
            value={month}
            onChangeText={setMonth}
            keyboardType="number-pad"
            placeholder="1"
            placeholderTextColor={colors.mutedForeground}
            textAlign="center"
            maxLength={2}
          />
        </View>
        <Text style={[styles.separator, { color: colors.mutedForeground }]}>/</Text>
        <View style={[styles.dateField, { flex: 2 }]}>
          <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>سنة</Text>
          <TextInput
            style={[
              styles.dateInput,
              {
                backgroundColor: colors.background,
                color: colors.foreground,
                borderColor: validationError ? colors.destructive : colors.input,
              },
            ]}
            value={year}
            onChangeText={setYear}
            keyboardType="number-pad"
            placeholder="2025"
            placeholderTextColor={colors.mutedForeground}
            textAlign="center"
            maxLength={4}
          />
        </View>
      </View>

      {validationError && (
        <Text style={[styles.errorText, { color: colors.destructive }]}>{validationError}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  chipRow: { flexDirection: 'row', gap: 8, paddingBottom: 12 },
  chip: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  dateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  dateField: { flex: 1, alignItems: 'center' },
  smallLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 4 },
  dateInput: { width: '100%', height: 48, borderWidth: 1, borderRadius: 8, fontSize: 15, fontFamily: 'Cairo_400Regular' },
  separator: { fontSize: 20, fontFamily: 'Cairo_700Bold', paddingBottom: 12 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 6 },
});
