import { Stack } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { Feather } from '@expo/vector-icons';
import { Text, View } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { HeaderLogoutButton } from '@/components/HeaderLogoutButton';
import { ManagerActivityNotifications } from '@/components/ManagerActivityNotifications';

export default function ManagerLayout() {
  const colors = useColors();
  const { user } = useAuth();

  return (
    <View style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: colors.card,
          },
          headerTintColor: colors.foreground,
          headerTitleStyle: {
            fontFamily: 'Cairo_700Bold',
            fontSize: 18,
          },
          headerShadowVisible: false,
          headerTitleAlign: 'center',
          headerRight: () => <HeaderLogoutButton />,
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            title: 'لوحة تحكم المدير',
            headerLeft: () => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                 <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' }}>
                   <Text style={{ color: colors.primaryForeground, fontFamily: 'Cairo_700Bold', fontSize: 14 }}>
                     {user?.name?.charAt(0) || 'م'}
                   </Text>
                 </View>
              </View>
            ),
          }}
        />
        <Stack.Screen name="projects" options={{ title: 'المشاريع' }} />
        <Stack.Screen name="projects/[id]" options={{ title: 'تفاصيل المشروع' }} />
        <Stack.Screen name="users" options={{ title: 'المستخدمين' }} />
        <Stack.Screen name="craftsmen" options={{ title: 'الصنايعية' }} />
        <Stack.Screen name="employees" options={{ title: 'الموظفون والرواتب' }} />
        <Stack.Screen name="suppliers" options={{ title: 'الموردون' }} />
        <Stack.Screen name="supplier-detail" options={{ title: 'حساب المورد' }} />
        <Stack.Screen name="budgets" options={{ title: 'الميزانيات' }} />
        <Stack.Screen name="accounting" options={{ title: 'المحاسبة' }} />
        <Stack.Screen name="accountant-detail" options={{ title: 'حساب المحاسب' }} />
        <Stack.Screen name="logs" options={{ title: 'سجل الحركات' }} />
        <Stack.Screen name="assistant" options={{ title: 'مساعد Claude' }} />
      </Stack>
      <ManagerActivityNotifications />
    </View>
  );
}
