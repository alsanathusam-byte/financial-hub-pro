import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

export default function ChooseSupervisorWorkScreen() {
  const colors = useColors();
  const router = useRouter();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.title, { color: colors.foreground }]}>اختر نوع الأعمال</Text>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        يمكنك التبديل بين بوابتي الطوبار والصب في أي وقت.
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="فتح أعمال الطوبار"
        testID="choose-formwork-work"
        onPress={() => router.replace('/(formwork_supervisor)/index?openWorkPortal=1' as any)}
        style={[styles.option, { backgroundColor: colors.card, borderColor: colors.primary }]}
      >
        <Feather name="layers" size={24} color={colors.primary} />
        <Text style={[styles.optionText, { color: colors.primary }]}>أعمال طوبار</Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="فتح أعمال الصب"
        testID="choose-pour-work"
        onPress={() => router.replace('/(pour_supervisor)')}
        style={[styles.option, { backgroundColor: colors.card, borderColor: colors.accent }]}
      >
        <Feather name="droplet" size={24} color={colors.accent} />
        <Text style={[styles.optionText, { color: colors.accent }]}>أعمال صب</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 20, gap: 14 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 24, textAlign: 'center' },
  subtitle: { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', marginBottom: 8 },
  option: {
    minHeight: 82,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  optionText: { fontFamily: 'Cairo_700Bold', fontSize: 19 },
});
