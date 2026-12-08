import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, RefreshControl, Modal, TextInput, Alert, Switch } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { LoadingState, ErrorState } from '@/components/ScreenState';
import {
  useCreateAccountantPayment,
  useDeleteAccountantPayment,
  useDeleteCost,
  useDeletePayment,
  useDeleteSupplierPayment,
  useGetAccountantReport,
  useUpdateAccountantPayment,
  useUpdateCost,
  useUpdatePayment,
  useUpdateSupplierPayment,
} from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

type RecentTransactionKind = 'accountant_payment' | 'payment' | 'cost' | 'supplier_payment' | 'employee_payment';

type RecentTransaction = {
  id: string;
  recordId: number;
  kind: RecentTransactionKind;
  type: 'in' | 'out' | 'project';
  title: string;
  amount: number;
  icon: string;
  createdAt: string;
  details?: string | null;
  notes?: string | null;
  description?: string;
  affectsAccountBalance?: boolean;
  editable: boolean;
};

export default function AccountantHome() {
  const colors = useColors();
  const router = useRouter();
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState(false);
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [editingTransaction, setEditingTransaction] = useState<RecentTransaction | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDetails, setEditDetails] = useState('');
  const [editAffectsAccountBalance, setEditAffectsAccountBalance] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);

  const { data: report, isLoading, isError, error, refetch, isRefetching } = useGetAccountantReport();
  const createAccountantPaymentMutation = useCreateAccountantPayment();
  const updateAccountantPaymentMutation = useUpdateAccountantPayment();
  const deleteAccountantPaymentMutation = useDeleteAccountantPayment();
  const updatePaymentMutation = useUpdatePayment();
  const deletePaymentMutation = useDeletePayment();
  const updateCostMutation = useUpdateCost();
  const deleteCostMutation = useDeleteCost();
  const updateSupplierPaymentMutation = useUpdateSupplierPayment();
  const deleteSupplierPaymentMutation = useDeleteSupplierPayment();

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const openReceiptModal = () => {
    setReceiptAmount('');
    setReceiptNotes('');
    setReceiptError(null);
    setIsReceiptModalOpen(true);
  };

  const handleReceipt = () => {
    const amount = parseFloat(receiptAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      setReceiptError('الرجاء إدخال مبلغ صحيح');
      return;
    }
    createAccountantPaymentMutation.mutate(
      {
        data: {
          amount,
          date: format(new Date(), 'yyyy-MM-dd'),
          notes: receiptNotes.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          setIsReceiptModalOpen(false);
          refetch();
        },
        onError: error => setReceiptError(error.message || 'فشل تسجيل المبلغ المستلم'),
      },
    );
  };

  const recentTransactions = useMemo<RecentTransaction[]>(() => [
    ...(report?.accountantPayments ?? []).map((payment) => ({
      id: `ap_${payment.id}`,
      recordId: payment.id,
      kind: 'accountant_payment' as const,
      type: 'in' as const,
      title: payment.source === 'manager_payment' ? 'دفعة من المدير' : 'مبلغ مستلم تم تسجيله',
      amount: payment.amount,
      icon: 'arrow-down-left',
      createdAt: payment.createdAt,
      details: payment.notes,
      notes: payment.notes,
      editable: payment.source === 'accountant_receipt',
    })),
    ...(report?.payments ?? []).map((payment) => ({
      id: `p_${payment.id}`,
      recordId: payment.id,
      kind: 'payment' as const,
      type: 'out' as const,
      title: `دفعة لـ ${payment.craftsmanName || payment.payeeUserName || 'مجهول'}`,
      amount: payment.amount,
      icon: 'arrow-up-right',
      createdAt: payment.createdAt,
      details: payment.projectName,
      notes: payment.notes,
      editable: true,
    })),
    ...(report?.costs ?? []).map((cost) => ({
      id: `c_${cost.id}`,
      recordId: cost.id,
      kind: 'cost' as const,
      type: !cost.affectsAccountBalance ? 'project' as const : cost.isReturned ? 'in' as const : 'out' as const,
      title: !cost.affectsAccountBalance
        ? `مصروف مشروع — لا يخصم من الرصيد: ${cost.description}`
        : cost.isReturned ? `استرداد مصروف: ${cost.description}` : cost.description,
      amount: cost.amount,
      icon: !cost.affectsAccountBalance ? 'briefcase' : cost.isReturned ? 'corner-up-left' : 'shopping-bag',
      createdAt: cost.createdAt,
      details: cost.projectName,
      description: cost.description,
      affectsAccountBalance: cost.affectsAccountBalance,
      editable: true,
    })),
    ...(report?.supplierPayments ?? []).map((payment) => ({
      id: `supplier_${payment.id}`,
      recordId: payment.id,
      kind: 'supplier_payment' as const,
      type: 'out' as const,
      title: `دفعة للمورد: ${payment.supplierName}`,
      amount: payment.amount,
      icon: 'briefcase',
      createdAt: payment.createdAt,
      details: payment.notes,
      notes: payment.notes,
      editable: true,
    })),
    ...(report?.employeePayments ?? []).map((payment) => ({
      id: `employee_payment_${payment.id}`,
      recordId: payment.id,
      kind: 'employee_payment' as const,
      type: 'out' as const,
      title: `راتب الموظف: ${payment.employeeName}`,
      amount: payment.amount,
      icon: 'briefcase',
      createdAt: payment.createdAt,
      details: payment.month,
      notes: payment.notes,
      editable: false,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8), [report]);

  const openEditTransaction = (transaction: RecentTransaction) => {
    setEditingTransaction(transaction);
    setEditAmount(transaction.amount.toString());
    setEditDetails(transaction.kind === 'cost' ? transaction.description ?? '' : transaction.notes ?? '');
    setEditAffectsAccountBalance(transaction.affectsAccountBalance ?? true);
    setEditError(null);
  };

  const closeEditTransaction = () => {
    setEditingTransaction(null);
    setEditError(null);
  };

  const handleSaveTransaction = () => {
    if (!editingTransaction) return;
    const amount = parseFloat(editAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setEditError('الرجاء إدخال مبلغ صحيح');
      return;
    }
    if (editingTransaction.kind === 'cost' && !editDetails.trim()) {
      setEditError('الرجاء إدخال وصف المصروف');
      return;
    }

    const callbacks = {
      onSuccess: () => {
        closeEditTransaction();
        refetch();
      },
      onError: (error: Error) => setEditError(error.message || 'فشل تعديل الحركة'),
    };
    switch (editingTransaction.kind) {
      case 'accountant_payment':
        updateAccountantPaymentMutation.mutate(
          { id: editingTransaction.recordId, data: { amount, notes: editDetails.trim() } },
          callbacks,
        );
        break;
      case 'payment':
        updatePaymentMutation.mutate(
          { id: editingTransaction.recordId, data: { amount, notes: editDetails.trim() } },
          callbacks,
        );
        break;
      case 'cost':
        updateCostMutation.mutate(
          {
            id: editingTransaction.recordId,
            data: {
              amount,
              description: editDetails.trim(),
              affectsAccountBalance: editAffectsAccountBalance,
            },
          },
          callbacks,
        );
        break;
      case 'supplier_payment':
        updateSupplierPaymentMutation.mutate(
          { id: editingTransaction.recordId, data: { amount, notes: editDetails.trim() } },
          callbacks,
        );
        break;
    }
  };

  const handleDeleteTransaction = (transaction: RecentTransaction) => {
    Alert.alert('حذف الحركة', `هل أنت متأكد من حذف "${transaction.title}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => {
          const callbacks = {
            onSuccess: () => refetch(),
            onError: () => Alert.alert('خطأ', 'فشل حذف الحركة'),
          };
          switch (transaction.kind) {
            case 'accountant_payment':
              deleteAccountantPaymentMutation.mutate({ id: transaction.recordId }, callbacks);
              break;
            case 'payment':
              deletePaymentMutation.mutate({ id: transaction.recordId }, callbacks);
              break;
            case 'cost':
              deleteCostMutation.mutate({ id: transaction.recordId }, callbacks);
              break;
            case 'supplier_payment':
              deleteSupplierPaymentMutation.mutate({ id: transaction.recordId }, callbacks);
              break;
          }
        },
      },
    ]);
  };

  const isEditPending =
    updateAccountantPaymentMutation.isPending ||
    updatePaymentMutation.isPending ||
    updateCostMutation.isPending ||
    updateSupplierPaymentMutation.isPending;

  if (isLoading) {
    return <LoadingState />;
  }

  if (isError && !report) {
    return <ErrorState error={error} onRetry={() => { void refetch(); }} />;
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: 24 }}
      refreshControl={
        <RefreshControl
          refreshing={isRefetching}
          onRefresh={refetch}
          colors={[colors.primary]}
        />
      }
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>الرصيد المتوفر</Text>
        <Text style={[styles.balance, { color: report && report.remaining < 0 ? colors.destructive : colors.primary }]}>
          {formatJOD(report?.remaining || 0)}
        </Text>

        <View style={styles.statsRow}>
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>إجمالي المقبوضات</Text>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalReceived || 0)}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>إجمالي المصاريف</Text>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalSpent || 0)}</Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsContainer}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إجراءات سريعة</Text>
        <View style={styles.grid}>
          <Pressable
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(accountant)/payments')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="user-check" size={24} color={colors.primary} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>دفع لصنايعي أو مورد</Text>
          </Pressable>

          <Pressable
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(accountant)/costs')}
            accessibilityRole="button"
            accessibilityLabel="إضافة مصروف على مشروع لا يخصم من رصيد المحاسب"
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="shopping-cart" size={24} color={colors.accent} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>مصروفات المشاريع</Text>
            <Text style={[styles.actionSubtitle, { color: colors.mutedForeground }]}>إضافة مصروف لا يخصم من رصيدك</Text>
          </Pressable>
          <Pressable
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(accountant)/salaries')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="briefcase" size={24} color={colors.primary} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>رواتب الموظفين</Text>
          </Pressable>
        </View>
        <Pressable
          style={[styles.receiveAction, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => router.push('/(accountant)/suppliers')}
        >
          <Feather name="briefcase" size={19} color={colors.accent} />
          <Text style={[styles.actionTitle, { color: colors.foreground }]}>مستحقات الموردين</Text>
          <Feather name="chevron-left" size={18} color={colors.mutedForeground} />
        </Pressable>
        <Pressable
          style={[styles.receiveAction, { backgroundColor: '#10B981', borderColor: '#10B981' }]}
          onPress={openReceiptModal}
        >
          <Feather name="arrow-down-left" size={20} color="#FFFFFF" />
          <Text style={styles.receiveActionText}>تسجيل مبلغ مستلم من المدير</Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>آخر الحركات</Text>
          <Pressable onPress={() => router.push('/(accountant)/reconciliation')}>
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>كشف الحساب</Text>
          </Pressable>
        </View>

        {recentTransactions.map((transaction) => {
          const isIncoming = transaction.type === 'in';
          const isProjectOnly = transaction.type === 'project';
          const amountColor = isIncoming ? '#10B981' : isProjectOnly ? colors.accent : colors.destructive;
          return (
            <View key={transaction.id} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.listItemIcon, { backgroundColor: isIncoming ? '#10B9811A' : amountColor + '1A' }]}>
                <Feather name={transaction.icon as any} size={20} color={amountColor} />
              </View>
              <View style={styles.listItemContent}>
                <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{transaction.title}</Text>
                <Text style={[styles.listItemSubtitle, { color: colors.mutedForeground }]}>
                  {format(new Date(transaction.createdAt), 'dd MMM yyyy - hh:mm a', { locale: ar })}
                  {transaction.details ? ` • ${transaction.details}` : ''}
                </Text>
              </View>
              <View style={styles.listItemEnd}>
                <Text style={[styles.listItemAmount, { color: amountColor }]}>
                  {isProjectOnly ? '' : isIncoming ? '+' : '-'}{formatJOD(transaction.amount)}
                </Text>
                {transaction.editable && (
                  <View style={styles.listItemActions}>
                    <Pressable
                      accessibilityLabel="تعديل الحركة"
                      onPress={() => openEditTransaction(transaction)}
                      style={[styles.listItemAction, { backgroundColor: colors.accent + '1A' }]}
                    >
                      <Feather name="edit-2" size={14} color={colors.accent} />
                    </Pressable>
                    <Pressable
                      accessibilityLabel="حذف الحركة"
                      onPress={() => handleDeleteTransaction(transaction)}
                      style={[styles.listItemAction, { backgroundColor: colors.destructive + '1A' }]}
                    >
                      <Feather name="trash-2" size={14} color={colors.destructive} />
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          );
        })}

        {(!report || (report.accountantPayments.length === 0 && report.payments.length === 0 && report.costs.length === 0 && report.supplierPayments.length === 0 && report.employeePayments.length === 0)) && (
          <View style={styles.emptyState}>
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد حركات مسجلة</Text>
          </View>
        )}
      </View>

      <Modal visible={isReceiptModalOpen} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsReceiptModalOpen(false)}>
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: 16 }}
          bottomOffset={64}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تسجيل مبلغ مستلم من المدير</Text>
            <Pressable onPress={() => setIsReceiptModalOpen(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>
          <Text style={[styles.modalDescription, { color: colors.mutedForeground }]}>
            سيُضاف المبلغ إلى المقبوضات والرصيد في حسابك.
          </Text>
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={receiptAmount}
              onChangeText={setReceiptAmount}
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
              value={receiptNotes}
              onChangeText={setReceiptNotes}
              placeholder="وصف أو ملاحظات حول الدفعة..."
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={4}
              textAlign="right"
              textAlignVertical="top"
            />
          </View>
          {receiptError && <Text style={[styles.receiptError, { color: colors.destructive }]}>{receiptError}</Text>}
          <Pressable
            style={[styles.submitReceiptButton, { backgroundColor: createAccountantPaymentMutation.isPending ? colors.muted : '#10B981' }]}
            onPress={handleReceipt}
            disabled={createAccountantPaymentMutation.isPending}
          >
            {createAccountantPaymentMutation.isPending ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitReceiptButtonText}>تسجيل المبلغ المستلم</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>

      <Modal
        visible={editingTransaction !== null}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={closeEditTransaction}
      >
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: 16 }}
          bottomOffset={64}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل الحركة</Text>
            <Pressable accessibilityLabel="إغلاق" onPress={closeEditTransaction}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>
          <Text style={[styles.modalDescription, { color: colors.mutedForeground }]}>
            {editingTransaction?.title}
          </Text>
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editAmount}
              onChangeText={setEditAmount}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.inputLabel, { color: colors.foreground }]}>
              {editingTransaction?.kind === 'cost' ? 'الوصف *' : 'ملاحظات'}
            </Text>
            <TextInput
              style={[styles.textArea, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editDetails}
              onChangeText={setEditDetails}
              multiline
              numberOfLines={4}
              textAlign="right"
              textAlignVertical="top"
            />
          </View>
          {editingTransaction?.kind === 'cost' && (
            <View style={[styles.balanceToggleRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.balanceToggleText}>
                <Text style={[styles.inputLabel, { color: colors.foreground, marginBottom: 2 }]}>
                  يُخصم من رصيد المحاسب
                </Text>
                <Text style={[styles.balanceToggleHint, { color: colors.mutedForeground }]}>
                  أوقف الخيار إذا كان المصروف للمشروع فقط.
                </Text>
              </View>
              <Switch
                testID="recent-cost-balance-toggle"
                accessibilityLabel="خصم المصروف من رصيد المحاسب"
                value={editAffectsAccountBalance}
                onValueChange={setEditAffectsAccountBalance}
                trackColor={{ false: colors.border, true: colors.primary + '80' }}
                thumbColor={editAffectsAccountBalance ? colors.primary : colors.mutedForeground}
              />
            </View>
          )}
          {editError && <Text style={[styles.receiptError, { color: colors.destructive }]}>{editError}</Text>}
          <Pressable
            style={[styles.submitReceiptButton, { backgroundColor: isEditPending ? colors.muted : colors.primary }]}
            onPress={handleSaveTransaction}
            disabled={isEditPending}
          >
            {isEditPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.submitReceiptButtonText, { color: colors.primaryForeground }]}>حفظ التعديل</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 24, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  title: { fontFamily: 'Cairo_600SemiBold', fontSize: 16, marginBottom: 8 },
  balance: { fontFamily: 'Cairo_700Bold', fontSize: 36, marginBottom: 24 },
  statsRow: { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center' },
  statCol: { alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  divider: { width: 1, height: 40, backgroundColor: '#E2E8F0' },
  actionsContainer: { padding: 16 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 16 },
  grid: { flexDirection: 'row', gap: 16 },
  actionCard: { flex: 1, borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center' },
  iconContainer: { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  actionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  actionSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'center', marginTop: 4 },
  receiveAction: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingVertical: 13, marginTop: 12 },
  receiveActionText: { color: '#FFFFFF', fontFamily: 'Cairo_700Bold', fontSize: 14 },
  section: { padding: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  listItem: { flexDirection: 'row', alignItems: 'center', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 8 },
  listItemIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  listItemContent: { flex: 1 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, marginBottom: 4 },
  listItemSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  listItemEnd: { alignItems: 'flex-end', gap: 8 },
  listItemActions: { flexDirection: 'row', gap: 6 },
  listItemAction: { width: 30, height: 30, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  emptyState: { alignItems: 'center', padding: 32 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, marginBottom: 12 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  modalDescription: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 20 },
  inputGroup: { marginBottom: 16 },
  inputLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8 },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  textArea: { fontFamily: 'Cairo_400Regular', height: 100, borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 15 },
  balanceToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 16 },
  balanceToggleText: { flex: 1 },
  balanceToggleHint: { fontFamily: 'Cairo_400Regular', fontSize: 12, lineHeight: 18 },
  receiptError: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 14 },
  submitReceiptButton: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  submitReceiptButtonText: { color: '#FFFFFF', fontFamily: 'Cairo_700Bold', fontSize: 16 },
});
