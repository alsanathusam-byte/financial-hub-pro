import React, { useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator,
  RefreshControl, TextInput, Modal,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { useCreateAccountantPayment, useGetAccountantReport } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

type Transaction = {
  id: string;
  date: string;
  title: string;
  subtitle: string;
  amount: number;
  direction: 'in' | 'out' | 'project';
  icon: 'arrow-down-left' | 'shopping-bag' | 'user-check' | 'briefcase' | 'corner-up-left';
};

const formatJOD = (amount: number) =>
  `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

export default function AccountantDetailScreen() {
  const colors = useColors();
  const { userId, name } = useLocalSearchParams<{ userId: string; name?: string }>();
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [isBalanceModalOpen, setIsBalanceModalOpen] = useState(false);
  const [balanceAmount, setBalanceAmount] = useState('');
  const [balanceNotes, setBalanceNotes] = useState('');
  const [balanceError, setBalanceError] = useState<string | null>(null);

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
  const createAccountantPaymentMutation = useCreateAccountantPayment();

  const openBalanceModal = () => {
    setBalanceAmount('');
    setBalanceNotes('');
    setBalanceError(null);
    setIsBalanceModalOpen(true);
  };

  const handleManagerPayment = () => {
    const accountantId = Number(userId);
    const amount = parseFloat(balanceAmount);
    if (!Number.isInteger(accountantId)) {
      setBalanceError('تعذر تحديد حساب المحاسب');
      return;
    }
    if (Number.isNaN(amount) || amount <= 0) {
      setBalanceError('الرجاء إدخال مبلغ صحيح');
      return;
    }

    createAccountantPaymentMutation.mutate(
      {
        data: {
          accountantId,
          amount,
          date: format(new Date(), 'yyyy-MM-dd'),
          notes: balanceNotes.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          setIsBalanceModalOpen(false);
          refetch();
        },
        onError: error => setBalanceError(error.message || 'فشل تسجيل الدفعة'),
      },
    );
  };

  const transactions = useMemo<Transaction[]>(() => [
    ...(report?.accountantPayments ?? []).map((payment) => ({
      id: `accountant-payment-${payment.id}`,
      date: payment.date,
      title: payment.source === 'manager_payment' ? 'دفعة من المدير' : 'دفعة مسجلة من المحاسب',
      subtitle: payment.notes || `سجلها: ${payment.createdByName}`,
      amount: payment.amount,
      direction: 'in' as const,
      icon: 'arrow-down-left' as const,
    })),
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
      title: !cost.affectsAccountBalance
        ? `مصروف مشروع — لا يخصم من رصيد المحاسب: ${cost.description}`
        : cost.isReturned ? `استرداد مصروف: ${cost.description}` : cost.description,
      subtitle: cost.projectName || 'مصروف مسجل',
      amount: cost.amount,
      direction: !cost.affectsAccountBalance ? 'project' as const : cost.isReturned ? 'in' as const : 'out' as const,
      icon: !cost.affectsAccountBalance ? 'briefcase' as const : cost.isReturned ? 'corner-up-left' as const : 'shopping-bag' as const,
    })),
    ...(report?.supplierPayments ?? []).map((payment) => ({
      id: `supplier-payment-${payment.id}`,
      date: payment.date,
      title: `دفعة للمورد: ${payment.supplierName}`,
      subtitle: payment.notes || payment.projectName || 'دفعة مورد',
      amount: payment.amount,
      direction: 'out' as const,
      icon: 'briefcase' as const,
    })),
    ...(report?.employeePayments ?? []).map((payment) => ({
      id: `employee-payment-${payment.id}`,
      date: payment.date,
      title: `راتب الموظف: ${payment.employeeName}`,
      subtitle: payment.notes || `راتب شهر ${payment.month}`,
      amount: payment.amount,
      direction: 'out' as const,
      icon: 'briefcase' as const,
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
              <Pressable
                style={[styles.addBalanceButton, { backgroundColor: colors.primary }]}
                onPress={openBalanceModal}
              >
                <Feather name="plus-circle" size={18} color={colors.primaryForeground} />
                <Text style={[styles.addBalanceButtonText, { color: colors.primaryForeground }]}>دفع مبلغ للمحاسب</Text>
              </Pressable>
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

            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>سجل دفعات وحركات الحساب</Text>
          </>
        }
        renderItem={({ item }) => {
          const color = item.direction === 'in' ? '#10B981' : item.direction === 'project' ? colors.accent : colors.destructive;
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
                {item.direction === 'project' ? '' : item.direction === 'in' ? '+' : '-'}{formatJOD(item.amount)}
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

      <Modal visible={isBalanceModalOpen} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsBalanceModalOpen(false)}>
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: 16 }}
          bottomOffset={64}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>دفع مبلغ للمحاسب</Text>
            <Pressable onPress={() => setIsBalanceModalOpen(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <Text style={[styles.balanceRecipient, { color: colors.mutedForeground }]}>سيُسجل المبلغ كدفعة واردة إلى حساب: {displayName}</Text>

          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={balanceAmount}
              onChangeText={setBalanceAmount}
              placeholder="مثال: 5000"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput
              style={[styles.textArea, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={balanceNotes}
              onChangeText={setBalanceNotes}
              placeholder="وصف أو ملاحظات حول الرصيد..."
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={4}
              textAlign="right"
              textAlignVertical="top"
            />
          </View>

          {balanceError && <Text style={[styles.balanceError, { color: colors.destructive }]}>{balanceError}</Text>}

          <Pressable
            style={[styles.submitBalanceButton, { backgroundColor: createAccountantPaymentMutation.isPending ? colors.muted : colors.primary }]}
            onPress={handleManagerPayment}
            disabled={createAccountantPaymentMutation.isPending}
          >
            {createAccountantPaymentMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.submitBalanceButtonText, { color: colors.primaryForeground }]}>تسجيل الدفعة</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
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
  addBalanceButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 10, paddingVertical: 11, marginTop: 18 },
  addBalanceButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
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
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 18 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  balanceRecipient: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 20 },
  inputGroup: { marginBottom: 16 },
  inputLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8 },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  textArea: { fontFamily: 'Cairo_400Regular', height: 100, borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 15 },
  balanceError: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 14 },
  submitBalanceButton: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  submitBalanceButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});