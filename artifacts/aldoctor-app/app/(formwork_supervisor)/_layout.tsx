import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';

export default function FormworkSupervisorLayout() {
  const colors = useColors();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
        headerShadowVisible: false,
        headerTitleAlign: 'center',
      }}
    >
      <Stack.Screen name="index" options={{ title: 'يوميات الطوبار' }} />
      <Stack.Screen name="new" options={{ title: 'إضافة يومية طوبار' }} />
      <Stack.Screen name="reports" options={{ title: 'التقارير والكشوفات' }} />
    </Stack>
  );
}
