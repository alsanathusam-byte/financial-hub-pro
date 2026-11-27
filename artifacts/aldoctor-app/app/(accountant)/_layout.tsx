import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';

export default function AccountantLayout() {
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
      <Stack.Screen name="index" options={{ title: 'لوحة تحكم المحاسب' }} />
      <Stack.Screen name="payments" options={{ title: 'المدفوعات' }} />
      <Stack.Screen name="salaries" options={{ title: 'رواتب الموظفين' }} />
      <Stack.Screen name="costs" options={{ title: 'المصاريف المباشرة' }} />
      <Stack.Screen name="suppliers" options={{ title: 'مستحقات الموردين' }} />
      <Stack.Screen name="reconciliation" options={{ title: 'كشف الحساب' }} />
    </Stack>
  );
}
