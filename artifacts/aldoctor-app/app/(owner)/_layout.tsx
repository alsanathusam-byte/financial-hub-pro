import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';

export default function OwnerLayout() {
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
      <Stack.Screen name="index" options={{ title: 'مشاريعي' }} />
      <Stack.Screen name="[id]" options={{ title: 'تفاصيل المشروع' }} />
    </Stack>
  );
}
