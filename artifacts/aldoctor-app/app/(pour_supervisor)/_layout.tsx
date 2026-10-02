import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';

export default function PourSupervisorLayout() {
  const colors = useColors();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
        headerShadowVisible: false,
        headerTitleAlign: 'center',
        headerRight: () => <HeaderLogoutButton />,
      }}
    >
      <Stack.Screen name="index" options={{ title: 'يوميات الصب' }} />
      <Stack.Screen name="new" options={{ title: 'إضافة يومية صب' }} />
      <Stack.Screen name="workers" options={{ title: 'عمال الصب' }} />
      <Stack.Screen name="reports" options={{ title: 'التقارير والكشوفات' }} />
      <Stack.Screen name="wages" options={{ title: 'مستحقات العمال' }} />
    </Stack>
  );
}
