import React from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, RefreshControl } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useListUsers } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { LoadingState, ErrorState } from '@/components/ScreenState';

type IconName = React.ComponentProps<typeof Feather>['name'];

export default function ManagerHome() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { data: users, isLoading, isError, error, refetch, isRefetching } = useListUsers();

  if (isLoading) return <LoadingState rows={5} />;
  if (isError && !users) return <ErrorState error={error} onRetry={() => { void refetch(); }} />;

  const accountant = users?.find(u => u.role === 'accountant' && u.active);

  const sections: { title: string; items: { icon: IconName; tint: string; title: string; sub: string; onPress: () => void; id: string }[] }[] = [
    {
      title: 'العمل الميداني',
      items: [
        { id: 'projects', icon: 'folder', tint: colors.primary, title: 'المشاريع', sub: 'عرض المشاريع وإضافة مشروع جديد', onPress: () => router.push('/(manager)/projects') },
        { id: 'craftsmen', icon: 'tool', tint: '#B45309', title: 'الصنايعية', sub: 'مسؤول الطوبار • مسؤول الصب • الصنايعية الآخرين', onPress: () => router.push('/(manager)/craftsmen') },
        { id: 'warehouse', icon: 'archive', tint: '#0F766E', title: 'المستودع', sub: 'المدخلات • المخرجات • أرصدة المواد', onPress: () => router.push('/(warehouse)') },
      ],
    },
    {
      title: 'المال والحسابات',
      items: [
        {
          id: 'accounting', icon: 'dollar-sign', tint: '#047857', title: 'المحاسبة', sub: 'المقبوضات • المصاريف • الميزانيات',
          onPress: () => accountant
            ? router.push(`/(manager)/accountant-detail?userId=${accountant.id}&name=${encodeURIComponent(accountant.name)}`)
            : router.push('/(manager)/accounting'),
        },
        { id: 'suppliers', icon: 'truck', tint: '#6D28D9', title: 'الموردون', sub: 'الفواتير • الدفعات • الأرصدة', onPress: () => router.push('/(manager)/suppliers') },
        { id: 'employees', icon: 'briefcase', tint: colors.primary, title: 'الموظفون والرواتب', sub: 'تعريف الموظفين • الرواتب الشهرية • مراجعة الدفعات', onPress: () => router.push('/(manager)/employees') },
      ],
    },
  ];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: insets.bottom + 28, paddingTop: 12 }}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} colors={[colors.primary]} tintColor={colors.primary} />}
    >
      <Pressable
        testID="manager-nav-assistant"
        accessibilityRole="button"
        accessibilityLabel="مساعد Claude للمصاريف"
        onPress={() => router.push('/(manager)/assistant')}
        style={({ pressed }) => [
          styles.assistantCard,
          { backgroundColor: pressed ? colors.secondary : colors.card, borderColor: colors.border },
        ]}
      >
        <View style={[styles.rowIcon, { backgroundColor: colors.primary + '17' }]}>
          <Feather name="message-circle" size={22} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, { color: colors.foreground }]}>مساعد Claude</Text>
          <Text style={[styles.rowSub, { color: colors.mutedForeground }]} numberOfLines={2}>
            أضف أو عدّل مصروفًا بصياغة طبيعية ثم راجع التغيير
          </Text>
        </View>
        <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
      </Pressable>
      {sections.map(section => (
        <View key={section.title} style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>{section.title}</Text>
          <View style={[styles.group, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {section.items.map((item, idx) => (
              <Pressable
                key={item.id}
                testID={`manager-nav-${item.id}`}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                accessibilityHint={item.sub}
                onPress={item.onPress}
                style={({ pressed }) => [
                  styles.row,
                  idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                  { backgroundColor: pressed ? colors.secondary : 'transparent' },
                ]}
              >
                <View style={[styles.rowIcon, { backgroundColor: item.tint + '17' }]}>
                  <Feather name={item.icon} size={22} color={item.tint} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: colors.foreground }]}>{item.title}</Text>
                  <Text style={[styles.rowSub, { color: colors.mutedForeground }]} numberOfLines={2}>{item.sub}</Text>
                </View>
                <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
              </Pressable>
            ))}
          </View>
        </View>
      ))}

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>الإدارة</Text>
        <View style={styles.grid}>
          <QuickAction icon="users" label="المستخدمين" onPress={() => router.push('/(manager)/users')} />
          <QuickAction icon="activity" label="سجل الحركات" onPress={() => router.push('/(manager)/logs')} />
          <QuickAction icon="settings" label="الإعدادات" onPress={() => router.push('/(settings)')} />
        </View>
      </View>
    </ScrollView>
  );
}

function QuickAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.actionCard, { backgroundColor: pressed ? colors.secondary : colors.card, borderColor: colors.border }]}
      onPress={onPress}
    >
      <Feather name={icon} size={22} color={colors.primary} />
      <Text style={[styles.actionLabel, { color: colors.foreground }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  assistantCard: { marginHorizontal: 16, marginTop: 8, marginBottom: 18, borderWidth: 1, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 72 },
  section: { paddingHorizontal: 16, marginBottom: 18 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13, marginBottom: 8, paddingHorizontal: 4 },
  group: { borderWidth: 1, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 68 },
  rowIcon: { width: 44, height: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  rowTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  rowSub: { fontFamily: 'Cairo_400Regular', fontSize: 12, lineHeight: 18 },
  grid: { flexDirection: 'row', gap: 10 },
  actionCard: { flex: 1, minHeight: 76, borderWidth: 1, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', gap: 6 },
  actionLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'center' },
});
