import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';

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
        headerRight: () => <HeaderLogoutButton />,
      }}
    >
      <Stack.Screen name="index" options={{ title: 'يوميات الطوبار' }} />
      <Stack.Screen name="new" options={{ title: 'إضافة يومية طوبار' }} />
      <Stack.Screen name="workers" options={{ title: 'العمال' }} />
      <Stack.Screen name="reports" options={{ title: 'التقارير والكشوفات' }} />
      <Stack.Screen name="edit-day" options={{ title: 'تعديل اليوم' }} />
    </Stack>
  );
}
