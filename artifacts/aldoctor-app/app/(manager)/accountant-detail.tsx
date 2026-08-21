import React, { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { useGetAccountantReport } from '@workspace/api-client-react';

type Transaction = {
  id: string;
  date: string;
  title: string;
  subtitle: string;
  amount: number;
  direction: 'in' | 'out';
  icon: 'arrow-down-left' | 'shopping-bag' | 'user-check';
};

const formatJOD = (amount: number) =>
  `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

export default function AccountantDetailScreen() {
  const colors = useColors();
  const { userId, name } = useLocalSearchParams<{ userId: string; name?: string }>();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const reportParams = useMemo(() => {
    const id = Number(userId);
    if (!Number.isInteger(id)) return undefined;

    return {
      userId: id,
      ...(fromDate ? { from: fromDate } : {}),
      ...(toDate ? { to: toDate } : {}),
    };
  }, [fromDate, toDate, userId]);

  const { data: report, isLoading, refetch, isRefetching } = useGetAccountantReport(reportParams);

  const transactions = useMemo<Transaction[]>(() => [
    ...(report?.budgets ?? []).map((budget) => ({
      id: `budget-${budget.id}`,
      date: budget.date,
      title: 'ميزانية مستلمة',
      subtitle: budget.notes || `بواسطة: ${budget.createdByName}`,
      amount: budget.amount,
      direction: 'in' as const,
      icon: 'arrow-down-left' as const,
    })),
    ...(report?.payments ?? []).map((payment) => ({
      id: `payment-${payment.id}`,
      date: payment.date,
      title: `دفعة لـ ${payment.craftsmanName || payment.payeeUserName || 'مستفيد'}`,
      subtitle: payment.notes || payment.projectName || 'دفعة مسجلة',
      amount: payment.amount,
      direction: 'out' as const,
      icon: 'user-check' as const,
    })),
    ...(report?.costs ?? []).map((cost) => ({
      id: `cost-${cost.id}`,
      date: cost.date,
      title: cost.description,
      subtitle: cost.projectName || 'مصروف مسجل',
      amount: cost.amount,
      direction: 'out' as const,
      icon: 'shopping-bag' as const,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()), [report]);

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const displayName = name || 'المحاسب';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={transactions}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <>
            <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.accountTitle}>
                <View style={[styles.avatar, { backgroundColor: '#10B9811A' }]}>
                  <Feather name="dollar-sign" size={20} color="#10B981" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.accountName, { color: colors.foreground }]}>{displayName}</Text>
                  <Text style={[styles.accountRole, { color: colors.mutedForeground }]}>الحساب الشخصي للمحاسب</Text>
                </View>
              </View>

              <View style={styles.statsRow}>
                <Stat label="المقبوضات" value={report?.totalReceived ?? 0} color="#10B981" colors={colors} />
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <Stat label="المصاريف" value={report?.totalSpent ?? 0} color={colors.destructive} colors={colors} />
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
                <Stat label="الرصيد" value={report?.remaining ?? 0} color={colors.primary} colors={colors} />
              </View>
            </View>

            <View style={[styles.filterCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.filterTitle, { color: colors.foreground }]}>تصفية الحركات</Text>
              <View style={styles.filterRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>من تاريخ</Text>
                  <DayPickerDropdown
                    value={fromDate}
                    onSelect={setFromDate}
                    placeholder="البداية"
                    onClear={() => setFromDate('')}
                    daysBack={365}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
                  <DayPickerDropdown
                    value={toDate}
                    onSelect={setToDate}
                    placeholder="النهاية"
                    onClear={() => setToDate('')}
                    daysBack={365}
                  />
                </View>
              </View>
            </View>

            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>حركات الحساب</Text>
          </>
        }
        renderItem={({ item }) => {
          const color = item.direction === 'in' ? '#10B981' : colors.destructive;
          return (
            <View style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.transactionIcon, { backgroundColor: color + '1A' }]}>
                <Feather name={item.icon} size={19} color={color} />
              </View>
              <View style={styles.transactionContent}>
                <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{item.title}</Text>
                <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
                  {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })} • {item.subtitle}
                </Text>
              </View>
              <Text style={[styles.transactionAmount, { color }]}>
                {item.direction === 'in' ? '+' : '-'}{formatJOD(item.amount)}
              </Text>
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="file-text" size={42} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>لا توجد حركات في هذا النطاق</Text>
          </View>
        }
      />
    </View>
  );
}

function Stat({ label, value, color, colors }: { label: string; value: number; color: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{formatJOD(value)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  container: { flex: 1 },
  listContent: { padding: 16, paddingBottom: 32 },
  summaryCard: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  accountTitle: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 18 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  accountName: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  accountRole: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 1 },
  statsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stat: { flex: 1, alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginBottom: 4 },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'center' },
  divider: { width: 1, height: 38 },
  filterCard: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 18 },
  filterTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginBottom: 10 },
  filterRow: { flexDirection: 'row', gap: 8 },
  filterLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginBottom: 4 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17, marginBottom: 10 },
  transactionCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  transactionIcon: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginLeft: 10 },
  transactionContent: { flex: 1 },
  transactionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginBottom: 3 },
  transactionSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  transactionAmount: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginRight: 8 },
  emptyState: { alignItems: 'center', paddingVertical: 44 },
  emptyText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginTop: 10 },
});