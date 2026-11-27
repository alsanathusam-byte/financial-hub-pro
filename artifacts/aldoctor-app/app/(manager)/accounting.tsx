import React, { useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, Pressable,
  ActivityIndicator, Modal, TextInput, Linking, Alert,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import {
  useGetAccountantReport,
  useExportReport,
  useListBudgets,
  useCreateAccountantPayment,
  useUpdateBudget,
  useDeleteBudget,
  useListUsers,
  Budget,
  ExportRequestReportType,
  ExportRequestFormat,
} from '@workspace/api-client-react';
import { getListBudgetsQueryKey } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

type Tab = 'all' | 'in' | 'out' | 'budgets';

export default function AccountingScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const exportMutation = useExportReport();

  const [activeTab, setActiveTab] = useState<Tab>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Add budget modal
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [selectedAccountantId, setSelectedAccountantId] = useState<number | null>(null);

  // Edit budget modal
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const reportParams: { from?: string; to?: string } = {};
  if (fromDate.match(/^\d{4}-\d{2}-\d{2}$/)) reportParams.from = fromDate;
  if (toDate.match(/^\d{4}-\d{2}-\d{2}$/)) reportParams.to = toDate;

  const { data: report, isLoading: isLoadingReport, refetch: refetchReport, isRefetching: isRefetchingReport } =
    useGetAccountantReport(Object.keys(reportParams).length > 0 ? reportParams : undefined);

  const { data: budgets, isLoading: isLoadingBudgets, refetch: refetchBudgets, isRefetching: isRefetchingBudgets } =
    useListBudgets();
  const { data: users } = useListUsers();

  const createAccountantPaymentMutation = useCreateAccountantPayment();
  const updateMutation = useUpdateBudget();
  const deleteMutation = useDeleteBudget();

  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  const accountants = (users ?? []).filter(user => user.role === 'accountant' && user.active);

  const handleExport = (fmt: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'accountant' as ExportRequestReportType, format: fmt } },
      { onSuccess: (res) => { Linking.openURL(res.url); } }
    );
  };

  const invalidateBudgets = () =>
    queryClient.invalidateQueries({ queryKey: getListBudgetsQueryKey() });

  const openEditBudget = (b: Budget) => {
    setEditingBudget(b);
    setEditAmount(b.amount.toString());
    setEditNotes(b.notes || '');
    setEditError(null);
  };

  const handleSaveEdit = () => {
    if (!editingBudget) return;
    setEditError(null);
    const parsed = parseFloat(editAmount);
    if (isNaN(parsed) || parsed <= 0) { setEditError('الرجاء إدخال مبلغ صحيح'); return; }
    updateMutation.mutate(
      { id: editingBudget.id, data: { amount: parsed, notes: editNotes.trim() || undefined } },
      {
        onSuccess: () => { setEditingBudget(null); invalidateBudgets(); },
        onError: () => setEditError('فشل حفظ التعديل'),
      }
    );
  };

  const handleDeleteBudget = (b: Budget) => {
    Alert.alert(
      'حذف الميزانية',
      `هل أنت متأكد من حذف ميزانية بقيمة ${formatJOD(b.amount)}؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف', style: 'destructive',
          onPress: () =>
            deleteMutation.mutate({ id: b.id }, { onSuccess: invalidateBudgets, onError: () => Alert.alert('خطأ', 'فشل حذف الميزانية') }),
        },
      ]
    );
  };

  const handleCreateManagerPayment = () => {
    setFormError(null);
    const accountantId = selectedAccountantId;
    if (accountantId === null) {
      setFormError('الرجاء اختيار المحاسب');
      return;
    }
    if (!amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      setFormError('الرجاء إدخال مبلغ صحيح');
      return;
    }
    createAccountantPaymentMutation.mutate(
      {
        data: {
          amount: parseFloat(amount),
          date: format(new Date(), 'yyyy-MM-dd'),
          accountantId,
          notes: notes.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          setIsModalVisible(false);
          setAmount('');
          setNotes('');
          setSelectedAccountantId(null);
          refetchReport();
        },
        onError: (err) => { setFormError(err.message || 'فشل تسجيل الدفعة'); }
      }
    );
  };

  const openAddBalanceModal = () => {
    setAmount('');
    setNotes('');
    setFormError(null);
    setSelectedAccountantId(accountants.length === 1 ? accountants[0].id : null);
    setIsModalVisible(true);
  };

  const isLoading = isLoadingReport || (activeTab === 'budgets' && isLoadingBudgets);

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // Keep the movement list aligned with every amount included in the account
  // report totals, including salaries and payments to suppliers.
  const allTransactions = [
    ...(report?.accountantPayments ?? []).map(payment => ({
      ...payment,
      transactionKey: `accountant-payment-${payment.id}`,
      type: 'in' as const,
      title: payment.source === 'manager_payment' ? `دفعة للـمحاسب: ${payment.accountantName}` : `مبلغ استلمه: ${payment.accountantName}`,
      amountStr: `+${formatJOD(payment.amount)}`,
      icon: 'arrow-down-left',
      sortDate: new Date(payment.date).getTime(),
    })),
    ...(report?.budgets ?? []).map(b => ({
      ...b,
      transactionKey: `budget-${b.id}`,
      type: 'in' as const,
      title: 'ميزانية مستلمة',
      amountStr: `+${formatJOD(b.amount)}`,
      icon: 'arrow-down-left',
      sortDate: new Date(b.date).getTime(),
    })),
    ...(report?.costs ?? []).map(c => ({
      ...c,
      transactionKey: `cost-${c.id}`,
      type: !c.affectsAccountBalance ? 'project' as const : c.isReturned ? 'in' as const : 'out' as const,
      title: !c.affectsAccountBalance
        ? `مصروف مشروع — لا يخصم من رصيد المحاسب: ${c.description}`
        : c.isReturned ? `استرداد مصروف: ${c.description}` : c.description,
      amountStr: !c.affectsAccountBalance ? formatJOD(c.amount) : `${c.isReturned ? '+' : '-'}${formatJOD(c.amount)}`,
      icon: !c.affectsAccountBalance ? 'briefcase' : c.isReturned ? 'corner-up-left' : 'shopping-bag',
      sortDate: new Date(c.date).getTime(),
    })),
    ...(report?.payments ?? []).map(payment => ({
      ...payment,
      transactionKey: `payment-${payment.id}`,
      type: 'out' as const,
      title: `دفعة لـ ${payment.craftsmanName || payment.payeeUserName || 'مستفيد'}`,
      amountStr: `-${formatJOD(payment.amount)}`,
      icon: 'user-check',
      sortDate: new Date(payment.date).getTime(),
    })),
    ...(report?.supplierPayments ?? []).map(payment => ({
      ...payment,
      transactionKey: `supplier-payment-${payment.id}`,
      type: 'out' as const,
      title: `دفعة للمورد: ${payment.supplierName}`,
      amountStr: `-${formatJOD(payment.amount)}`,
      icon: 'briefcase',
      sortDate: new Date(payment.date).getTime(),
    })),
    ...(report?.employeePayments ?? []).map(payment => ({
      ...payment,
      transactionKey: `employee-payment-${payment.id}`,
      type: 'out' as const,
      title: `راتب الموظف: ${payment.employeeName}`,
      amountStr: `-${formatJOD(payment.amount)}`,
      icon: 'briefcase',
      sortDate: new Date(payment.date).getTime(),
    })),
  ].sort((a, b) => b.sortDate - a.sortDate);

  const filteredTransactions = allTransactions.filter(t => {
    if (activeTab === 'all') return true;
    if (activeTab === 'in') return t.type === 'in';
    if (activeTab === 'out') return t.type === 'out';
    return false;
  });

  const budgetTotal = (budgets || []).reduce((sum, b) => sum + b.amount, 0);

  const TABS: { id: Tab; label: string }[] = [
    { id: 'all',     label: 'الكل' },
    { id: 'in',      label: 'مقبوضات' },
    { id: 'out',     label: 'مدفوعات' },
    { id: 'budgets', label: 'الميزانيات' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* ── Summary ── */}
      <View style={[styles.summaryCard, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
            <Text style={[styles.summaryValue, { color: '#10B981' }]}>{formatJOD(report?.totalReceived || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المصاريف</Text>
            <Text style={[styles.summaryValue, { color: colors.destructive }]}>{formatJOD(report?.totalSpent || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>الرصيد</Text>
            <Text style={[styles.summaryValue, { color: colors.primary }]}>{formatJOD(report?.remaining || 0)}</Text>
          </View>
        </View>

        {/* Date filters */}
        <View style={styles.filterRow}>
          <View style={styles.filterInputWrapper}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>من</Text>
            <DayPickerDropdown value={fromDate} onSelect={setFromDate} placeholder="تاريخ البداية" onClear={() => setFromDate('')} />
          </View>
          <View style={styles.filterInputWrapper}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى</Text>
            <DayPickerDropdown value={toDate} onSelect={setToDate} placeholder="تاريخ النهاية" onClear={() => setToDate('')} />
          </View>
        </View>

        {/* Export buttons */}
        <View style={styles.exportRow}>
          <Pressable
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="file-text" size={16} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير PDF</Text>
          </Pressable>
          <Pressable
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="grid" size={16} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير Excel</Text>
          </Pressable>
        </View>
      </View>

      {/* ── Tabs ── */}
      <View style={styles.tabsRow}>
        {TABS.map(tab => (
          <Pressable
            key={tab.id}
            style={[styles.tab, { backgroundColor: activeTab === tab.id ? colors.primary : colors.card, borderColor: colors.border }]}
            onPress={() => setActiveTab(tab.id)}
          >
            <Text style={[styles.tabText, { color: activeTab === tab.id ? colors.primaryForeground : colors.foreground }]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* ── Budgets tab ── */}
      {activeTab === 'budgets' ? (
        <View style={{ flex: 1 }}>
          {/* Budget total banner */}
          {(budgets || []).length > 0 && (
            <View style={[styles.budgetTotalBanner, { backgroundColor: '#10B9811A', borderColor: '#10B98133' }]}>
              <Text style={[styles.budgetTotalLabel, { color: colors.mutedForeground }]}>إجمالي الميزانيات المحوّلة</Text>
              <Text style={[styles.budgetTotalValue, { color: '#10B981' }]}>{formatJOD(budgetTotal)}</Text>
            </View>
          )}

          <FlatList
            data={budgets}
            keyExtractor={(item) => item.id.toString()}
            contentContainerStyle={styles.listContent}
            onRefresh={refetchBudgets}
            refreshing={isRefetchingBudgets}
            renderItem={({ item }) => (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.cardHeader}>
                  <View style={[styles.cardIcon, { backgroundColor: '#10B9811A' }]}>
                    <Feather name="dollar-sign" size={20} color="#10B981" />
                  </View>
                  <View style={{ flex: 1, marginRight: 12 }}>
                    <Text style={[styles.cardAmount, { color: colors.foreground }]}>{formatJOD(item.amount)}</Text>
                    <Text style={[styles.cardDate, { color: colors.mutedForeground }]}>
                      {format(new Date(item.date), 'dd MMMM yyyy - hh:mm a', { locale: ar })}
                    </Text>
                  </View>
                </View>
                {item.notes && (
                  <View style={[styles.notesContainer, { backgroundColor: colors.secondary }]}>
                    <Text style={[styles.notesText, { color: colors.secondaryForeground }]}>{item.notes}</Text>
                  </View>
                )}
                <View style={[styles.cardFooter, { borderTopColor: '#00000010' }]}>
                  <Text style={[styles.cardCreator, { color: colors.mutedForeground }]}>بواسطة: {item.createdByName}</Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      style={[styles.actionBtn, { backgroundColor: colors.accent + '1A' }]}
                      onPress={() => openEditBudget(item)}
                    >
                      <Feather name="edit-2" size={14} color={colors.accent} />
                    </Pressable>
                    <Pressable
                      style={[styles.actionBtn, { backgroundColor: colors.destructive + '1A' }]}
                      onPress={() => handleDeleteBudget(item)}
                      disabled={deleteMutation.isPending}
                    >
                      <Feather name="trash-2" size={14} color={colors.destructive} />
                    </Pressable>
                  </View>
                </View>
              </View>
            )}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Feather name="briefcase" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد ميزانيات مسجلة</Text>
              </View>
            }
          />

          {/* FAB */}
          <Pressable
            style={[styles.fab, { backgroundColor: colors.primary }]}
            onPress={openAddBalanceModal}
          >
            <Feather name="plus" size={24} color={colors.primaryForeground} />
          </Pressable>
        </View>
      ) : (
        /* ── Transactions tabs (all / in / out) ── */
        <FlatList
          data={filteredTransactions}
          keyExtractor={(item) => item.transactionKey}
          contentContainerStyle={styles.listContent}
          onRefresh={refetchReport}
          refreshing={isRefetchingReport}
          renderItem={({ item }) => {
            const itemColor = item.type === 'in' ? '#10B981' : item.type === 'project' ? colors.accent : colors.destructive;
            return (
            <View style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.txIcon, { backgroundColor: itemColor + '1A' }]}>
                <Feather name={item.icon as any} size={20} color={itemColor} />
              </View>
              <View style={styles.txContent}>
                <View style={styles.txHeader}>
                  <Text style={[styles.txTitle, { color: colors.foreground }]}>{item.title}</Text>
                  <Text style={[styles.txAmount, { color: itemColor }]}>
                    {item.amountStr}
                  </Text>
                </View>
                <Text style={[styles.txSubtitle, { color: colors.mutedForeground }]}>
                  {format(new Date(item.date), 'dd MMM yyyy - hh:mm a', { locale: ar })}
                  {(item as any).projectName ? ` • ${(item as any).projectName}` : ''}
                </Text>
              </View>
            </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد حركات</Text>
              {(fromDate || toDate) && (
                <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, marginTop: 8 }}>
                  جرب تغيير نطاق التاريخ
                </Text>
              )}
            </View>
          }
        />
      )}

      {/* ── Edit Budget Modal ── */}
      <Modal visible={editingBudget !== null} animationType="fade" transparent onRequestClose={() => setEditingBudget(null)}>
        <View style={styles.editOverlay}>
          <View style={[styles.editModal, { backgroundColor: colors.card }]}>
            <View style={styles.editModalHeader}>
              <Text style={[styles.editModalTitle, { color: colors.foreground }]}>تعديل الميزانية</Text>
              <Pressable onPress={() => setEditingBudget(null)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editAmount} onChangeText={setEditAmount}
                keyboardType="decimal-pad" textAlign="right"
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
              <TextInput
                style={[styles.textArea, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editNotes} onChangeText={setEditNotes}
                multiline numberOfLines={3} textAlign="right" textAlignVertical="top"
              />
            </View>
            {editError && <Text style={[styles.errorText, { color: colors.destructive }]}>{editError}</Text>}
            <Pressable
              style={[styles.button, { backgroundColor: updateMutation.isPending ? colors.muted : colors.primary }]}
              onPress={handleSaveEdit} disabled={updateMutation.isPending}
            >
              {updateMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Add Budget Modal ── */}
      <Modal visible={isModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>دفع مبلغ للمحاسب</Text>
            <Pressable onPress={() => setIsModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المحاسب *</Text>
            {accountants.length > 0 ? (
              <View style={styles.accountantOptions}>
                {accountants.map(accountant => {
                  const selected = selectedAccountantId === accountant.id;
                  return (
                    <Pressable
                      key={accountant.id}
                      style={[
                        styles.accountantOption,
                        {
                          backgroundColor: selected ? colors.primary + '14' : colors.card,
                          borderColor: selected ? colors.primary : colors.border,
                        },
                      ]}
                      onPress={() => {
                        setSelectedAccountantId(accountant.id);
                        setFormError(null);
                      }}
                    >
                      <Feather name={selected ? 'check-circle' : 'user'} size={17} color={selected ? colors.primary : colors.mutedForeground} />
                      <Text style={[styles.accountantOptionText, { color: selected ? colors.primary : colors.foreground }]}>{accountant.name}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <Text style={[styles.noAccountants, { color: colors.destructive }]}>لا يوجد محاسب نشط لتسجيل دفعة له</Text>
            )}
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={amount}
              onChangeText={setAmount}
              placeholder="مثال: 5000"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput
              style={[styles.textArea, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={notes}
              onChangeText={setNotes}
              placeholder="وصف أو ملاحظات حول هذه الدفعة..."
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={4}
              textAlign="right"
              textAlignVertical="top"
            />
          </View>

          {formError && <Text style={[styles.errorText, { color: colors.destructive }]}>{formError}</Text>}

          <Pressable
            style={[styles.button, { backgroundColor: createAccountantPaymentMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
            onPress={handleCreateManagerPayment}
            disabled={createAccountantPaymentMutation.isPending}
          >
            {createAccountantPaymentMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل الدفعة</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },

  /* summary */
  summaryCard: { padding: 16, borderBottomWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  summaryCol: { alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 4 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },

  /* filters */
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 12 },
  filterInputWrapper: { flex: 1 },
  filterLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 4, textAlign: 'center' },

  /* export */
  exportRow: { flexDirection: 'row', gap: 12 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderWidth: 1, borderRadius: 8 },
  exportText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },

  /* tabs */
  tabsRow: { flexDirection: 'row', padding: 12, gap: 8 },
  tab: { flex: 1, paddingVertical: 9, alignItems: 'center', borderWidth: 1, borderRadius: 20 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },

  /* transaction list */
  listContent: { padding: 16, paddingBottom: 80 },
  transactionCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12, alignItems: 'center' },
  txIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  txContent: { flex: 1 },
  txHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  txTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  txAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  txSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },

  /* budget total banner */
  budgetTotalBanner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 16, marginTop: 8, marginBottom: 4, padding: 12, borderRadius: 12, borderWidth: 1 },
  budgetTotalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  budgetTotalValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },

  /* budget cards */
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  cardIcon: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  cardAmount: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 2 },
  cardDate: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  notesContainer: { padding: 12, borderRadius: 8, marginBottom: 12 },
  notesText: { fontFamily: 'Cairo_400Regular', fontSize: 14, lineHeight: 20 },
  cardFooter: { borderTopWidth: 1, paddingTop: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardCreator: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  actionBtn:   { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },

  /* empty */
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },

  /* FAB */
  fab: { position: 'absolute', bottom: 24, right: 24, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 },

  /* edit modal (inline overlay) */
  editOverlay:      { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  editModal:        { width: '100%', maxWidth: 480, borderRadius: 16, padding: 20 },
  editModalHeader:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  editModalTitle:   { fontFamily: 'Cairo_700Bold', fontSize: 17 },

  /* add modal */
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  accountantOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  accountantOption: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  accountantOptionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  noAccountants: { fontFamily: 'Cairo_400Regular', fontSize: 13, paddingVertical: 8 },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  textArea: { fontFamily: 'Cairo_400Regular', height: 100, borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 15 },
  button: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16 },
});
