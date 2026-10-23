import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

export default function TabOneScreen() {
  const colors = useColors();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.badge, { backgroundColor: colors.primary + '14' }]}>
        <Feather name="home" size={28} color={colors.primary} />
      </View>
      <Text style={[styles.title, { color: colors.foreground }]}>شركة الدكتور للإسكان</Text>
      <Text style={[styles.text, { color: colors.mutedForeground }]}>
        جارٍ تحويلك إلى الشاشة الخاصة بدورك...
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  badge: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 20, textAlign: 'center' },
  text: { fontFamily: 'Cairo_400Regular', fontSize: 15, textAlign: 'center' },
});
