import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';
import { SupervisorWorkSwitchButton } from '@/components/SupervisorWorkSwitchButton';
import { useAuth } from '@/contexts/AuthContext';

export default function PourSupervisorLayout() {
  const colors = useColors();
  const { user } = useAuth();

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.foreground,
        headerTitleStyle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
        headerShadowVisible: false,
        headerTitleAlign: 'center',
        headerLeft: () => user?.role === 'formwork_supervisor' ? <SupervisorWorkSwitchButton /> : null,
        headerRight: () => <HeaderLogoutButton />,
      }}
    >
      <Stack.Screen name="index" options={{ title: 'يوميات الصب' }} />
      <Stack.Screen name="new" options={{ title: 'إضافة يومية صب' }} />
      <Stack.Screen name="reports" options={{ title: 'التقارير والكشوفات' }} />
    </Stack>
  );
}
