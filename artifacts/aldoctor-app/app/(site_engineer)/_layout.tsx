import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';

export default function SiteEngineerLayout() {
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
      <Stack.Screen name="index" options={{ title: 'مهندس الموقع' }} />
      <Stack.Screen name="costs" options={{ title: 'مصاريف المشاريع' }} />
      <Stack.Screen name="measurements/[id]" options={{ title: 'دفتر الأكيال' }} />
      <Stack.Screen name="measurements/editor" options={{ title: 'كيل جديد' }} />
    </Stack>
  );
}
