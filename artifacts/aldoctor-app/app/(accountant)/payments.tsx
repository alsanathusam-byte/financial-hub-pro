import React, { useState, useMemo } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput, ScrollView,
  ActivityIndicator, Alert, FlatList, Modal, Switch,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import {
  useCreatePayment, useUpdatePayment, useDeletePayment,
  useCreateSupplierPayment,
  useListCraftsmen, useListUsers, useListProjects,
  useGetAccountantReport, Payment,
  getListPaymentsQueryKey, getGetAccountantReportQueryKey, getListSuppliersQueryKey,
  getGetProjectSummaryQueryKey,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { SupplierPicker } from '@/components/SupplierPicker';

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');

type PayeeKind = 'craftsman' | 'user';
interface Payee {
  kind: PayeeKind;
  id: number;
  label: string;
  sublabel: string;
}

const SUPERVISOR_ROLES = ['formwork_supervisor', 'pour_supervisor'] as const;
const SUPERVISOR_LABELS: Record<string, string> = {
  formwork_supervisor: 'مسؤول الطوبار',
  pour_supervisor: 'مسؤول الصب',
};
// Craftsmen categories managed by supervisors — exclude from the payee list
const EXCLUDED_CRAFTSMAN_CATEGORIES = ['طوبار', 'صب'];
type AddMode = 'payment' | 'supplier';
type PaymentRow = {
  id: string;
  kind: 'craftsman' | 'supplier';
  recipientName: string;
  amount: number;
  date: string;
  createdAt: string;
  projectId?: number | null;
  projectName?: string | null;
  notes?: string | null;
  affectsAccountBalance: boolean;
  payment?: Payment;
};

export default function PaymentsScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();

  const createPaymentMutation = useCreatePayment();
  const createSupplierPaymentMutation = useCreateSupplierPayment();
  const updatePaymentMutation = useUpdatePayment();
  const deletePaymentMutation = useDeletePayment();

  const { data: craftsmen } = useListCraftsmen();
  const { data: users } = useListUsers();
  const { data: projects } = useListProjects();
  const { data: report, isLoading: isLoadingReport, refetch, isRefetching } = useGetAccountantReport();

  const [isAddMode, setIsAddMode] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('payment');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilterProjectId, setSelectedFilterProjectId] = useState<number | null>(null);

  // ── Create form state ──────────────────────────────────────
  const [amount, setAmount] = useState('');
  const [selectedPayee, setSelectedPayee] = useState<Payee | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [affectsAccountBalance, setAffectsAccountBalance] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payeeModalVisible, setPayeeModalVisible] = useState(false);

  // ── Edit modal state ───────────────────────────────────────
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editAffectsAccountBalance, setEditAffectsAccountBalance] = useState(true);

  const invalidate = (targetProjectId?: number | null) => {
    queryClient.invalidateQueries({ queryKey: getListPaymentsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAccountantReportQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListSuppliersQueryKey() });
    if (targetProjectId != null) {
      queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(targetProjectId) });
    }
  };

  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const resetCreateForm = () => {
    setAmount('');
    setSelectedPayee(null);
    setSelectedSupplierId(null);
    setProjectId(null);
    setNotes('');
    setAffectsAccountBalance(true);
    setError(null);
  };

  const openCreateForm = (mode: AddMode) => {
    resetCreateForm();
    setAddMode(mode);
    setIsAddMode(true);
  };

  // Build unified payee list: supervisors first, then other craftsmen
  const payeeList = useMemo<Payee[]>(() => {
    const list: Payee[] = [];

    // 1. Supervisors (formwork + pour)
    (users ?? [])
      .filter(u => (SUPERVISOR_ROLES as readonly string[]).includes(u.role) && u.active)
      .forEach(u => list.push({
        kind: 'user',
        id: u.id,
        label: u.name,
        sublabel: SUPERVISOR_LABELS[u.role] ?? u.role,
      }));

    // 2. Craftsmen – skip طوبار/صب workers (managed by supervisors)
    (craftsmen ?? [])
      .filter(c => !EXCLUDED_CRAFTSMAN_CATEGORIES.includes(c.category) && c.active)
      .forEach(c => list.push({
        kind: 'craftsman',
        id: c.id,
        label: c.name,
        sublabel: c.category,
      }));

    return list;
  }, [users, craftsmen]);

  const handleCreate = () => {
    setError(null);
    if (!amount || !Number.isFinite(parseFloat(amount)) || parseFloat(amount) <= 0) {
      setError('الرجاء إدخال مبلغ صحيح');
      return;
    }
    if (addMode === 'supplier') {
      if (!selectedSupplierId) {
        setError('الرجاء اختيار المورد');
        return;
      }
      createSupplierPaymentMutation.mutate(
        {
          id: selectedSupplierId,
          data: {
            amount: parseFloat(amount),
            date: todayDateOnly(),
            notes: notes.trim() || undefined,
            affectsAccountBalance,
          },
        },
        {
          onSuccess: () => {
            invalidate();
            resetCreateForm();
            setIsAddMode(false);
            Alert.alert('تم الحفظ', 'تم تسجيل دفعة المورد بنجاح');
          },
          onError: (err: any) => setError(err.message || 'فشل تسجيل دفعة المورد'),
        },
      );
      return;
    }
    if (!selectedPayee) {
      setError('الرجاء اختيار المستلِم');
      return;
    }

    const body = {
      amount: parseFloat(amount),
      date: todayDateOnly(),
      affectsAccountBalance,
      projectId: projectId ?? undefined,
      notes: notes.trim() || undefined,
      ...(selectedPayee.kind === 'craftsman'
        ? { craftsmanId: selectedPayee.id }
        : { payeeUserId: selectedPayee.id }),
    };

    createPaymentMutation.mutate(
      { data: body },
      {
        onSuccess: () => {
          invalidate(projectId);
          resetCreateForm();
          setIsAddMode(false);
          Alert.alert(
            'تم الحفظ',
            projectId ? 'تم تسجيل الدفعة وتحديث بيانات المشروع.' : 'تم تسجيل الدفعة بنجاح.',
          );
        },
        onError: (err: Error) => setError(err.message || 'فشل تسجيل الدفعة'),
      }
    );
  };

  const openEdit = (payment: Payment) => {
    setEditingPayment(payment);
    setEditAmount(payment.amount.toString());
    setEditNotes(payment.notes || '');
    setEditAffectsAccountBalance(payment.affectsAccountBalance);
  };

  const handleSaveEdit = () => {
    if (!editingPayment) return;
    updatePaymentMutation.mutate(
      {
        id: editingPayment.id,
        data: {
          amount: parseFloat(editAmount),
          notes: editNotes.trim() || undefined,
          affectsAccountBalance: editAffectsAccountBalance,
        },
      },
      {
        onSuccess: () => { setEditingPayment(null); invalidate(editingPayment.projectId); },
        onError: () => Alert.alert('خطأ', 'فشل تعديل الدفعة'),
      }
    );
  };

  const handleDelete = (payment: Payment) => {
    const payeeName = payment.craftsmanName || payment.payeeUserName || 'مجهول';
    Alert.alert('حذف الدفعة', `هل أنت متأكد من حذف الدفعة لـ ${payeeName}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () =>
          deletePaymentMutation.mutate(
            { id: payment.id },
            { onSuccess: () => invalidate(payment.projectId), onError: () => Alert.alert('خطأ', 'فشل حذف الدفعة') }
          ),
      },
    ]);
  };

  const paymentRows = useMemo<PaymentRow[]>(() => [
    ...(report?.payments ?? []).map((payment) => ({
      id: `payment_${payment.id}`,
      kind: 'craftsman' as const,
      recipientName: payment.craftsmanName || payment.payeeUserName || 'مجهول',
      amount: payment.amount,
      date: payment.date,
      createdAt: payment.createdAt,
      projectId: payment.projectId,
      projectName: payment.projectName,
      notes: payment.notes,
      affectsAccountBalance: payment.affectsAccountBalance,
      payment,
    })),
    ...(report?.supplierPayments ?? []).map((payment) => ({
      id: `supplier_${payment.id}`,
      kind: 'supplier' as const,
      recipientName: payment.supplierName,
      amount: payment.amount,
      date: payment.date,
      createdAt: payment.createdAt,
      projectId: payment.projectId,
      projectName: payment.projectName,
      notes: payment.notes,
      affectsAccountBalance: payment.affectsAccountBalance,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()), [report]);

  const filteredPaymentRows = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return paymentRows.filter((row) => {
      const matchesProject = selectedFilterProjectId === null || row.projectId === selectedFilterProjectId;
      const searchableText = [
        row.recipientName,
        row.projectName ?? '',
        row.notes ?? '',
      ].join(' ').toLocaleLowerCase();
      return matchesProject && (!query || searchableText.includes(query));
    });
  }, [paymentRows, searchQuery, selectedFilterProjectId]);

  // ── Add-mode form ──────────────────────────────────────────
  if (isAddMode) {
    return (
      <>
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: 16 }}
          bottomOffset={20}
        >
          <View style={styles.addHeader}>
            <Text style={[styles.addTitle, { color: colors.foreground }]}>
              {addMode === 'supplier' ? 'تسجيل دفعة مورد' : 'تسجيل دفعة جديدة'}
            </Text>
            <Pressable onPress={() => { resetCreateForm(); setIsAddMode(false); }}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {/* Amount */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
                value={amount} onChangeText={setAmount}
                placeholder="مثال: 150" placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad" textAlign="right"
              />
            </View>

            {addMode === 'supplier' ? (
              <SupplierPicker
                value={selectedSupplierId}
                onChange={setSelectedSupplierId}
                label="المورد *"
              />
            ) : (
              /* Payee dropdown */
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.foreground }]}>المستلِم *</Text>
                <Pressable
                  style={[styles.dropdown, { backgroundColor: colors.background, borderColor: selectedPayee ? colors.primary : colors.input }]}
                  onPress={() => setPayeeModalVisible(true)}
                >
                  {selectedPayee ? (
                    <View style={styles.dropdownSelected}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.dropdownSelectedName, { color: colors.foreground }]}>{selectedPayee.label}</Text>
                        <Text style={[styles.dropdownSelectedSub, { color: colors.mutedForeground }]}>{selectedPayee.sublabel}</Text>
                      </View>
                      <Pressable onPress={() => setSelectedPayee(null)} hitSlop={8}>
                        <Feather name="x-circle" size={18} color={colors.mutedForeground} />
                      </Pressable>
                    </View>
                  ) : (
                    <View style={styles.dropdownPlaceholderRow}>
                      <Text style={[styles.dropdownPlaceholder, { color: colors.mutedForeground }]}>اختر المستلِم...</Text>
                      <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
                    </View>
                  )}
                </Pressable>
              </View>
            )}

            {addMode === 'payment' && (
              /* Project (optional) */
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.foreground }]}>المشروع (اختياري)</Text>
                <View style={styles.chipContainer}>
                  {projects?.map(project => (
                    <Pressable
                      key={project.id}
                      style={[styles.chip, { backgroundColor: projectId === project.id ? colors.primary : colors.background, borderColor: projectId === project.id ? colors.primary : colors.border }]}
                      onPress={() => setProjectId(projectId === project.id ? null : project.id)}
                    >
                      <Text style={[styles.chipText, { color: projectId === project.id ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}

            <View style={[styles.balanceChoice, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <View style={styles.balanceChoiceText}>
                <Text style={[styles.label, { color: colors.foreground, marginBottom: 2, textAlign: 'right' }]}>
                  تُخصم من رصيد المحاسب
                </Text>
                <Text style={[styles.balanceHint, { color: colors.mutedForeground }]}>
                  {affectsAccountBalance
                    ? 'سيتم احتساب الدفعة ضمن المصروف من الرصيد'
                    : 'تُسجل الدفعة، لكن لا تُنقص رصيد المحاسب'}
                </Text>
              </View>
              <Switch
                testID="payment-affects-account-balance"
                accessibilityLabel="تُخصم من رصيد المحاسب"
                value={affectsAccountBalance}
                onValueChange={setAffectsAccountBalance}
                trackColor={{ false: colors.muted, true: colors.primary }}
                thumbColor={colors.card}
              />
            </View>

            {/* Notes */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
              <TextInput
                style={[styles.textArea, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
                value={notes} onChangeText={setNotes}
                placeholder="وصف إضافي أو رقم الإيصال..." placeholderTextColor={colors.mutedForeground}
                multiline numberOfLines={3} textAlign="right"
              />
            </View>

            {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}

            <Pressable
              testID="accountant-payment-submit"
              accessibilityRole="button"
              accessibilityLabel="تسجيل الدفعة"
              style={[styles.button, { backgroundColor: (addMode === 'supplier' ? createSupplierPaymentMutation.isPending : createPaymentMutation.isPending) ? colors.muted : colors.primary }]}
              onPress={handleCreate}
              disabled={addMode === 'supplier' ? createSupplierPaymentMutation.isPending : createPaymentMutation.isPending}
            >
              {(addMode === 'supplier' ? createSupplierPaymentMutation.isPending : createPaymentMutation.isPending)
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>
                    {addMode === 'supplier' ? 'تسجيل دفعة المورد' : 'تسجيل الدفعة'}
                  </Text>}
            </Pressable>
          </View>
        </KeyboardAwareScrollViewCompat>

        {/* ── Payee picker modal ── */}
        <Modal
          visible={payeeModalVisible}
          animationType="slide"
          presentationStyle="formSheet"
          onRequestClose={() => setPayeeModalVisible(false)}
        >
          <View style={[styles.payeeModal, { backgroundColor: colors.background }]}>
            <View style={[styles.payeeModalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.payeeModalTitle, { color: colors.foreground }]}>اختر المستلِم</Text>
              <Pressable onPress={() => setPayeeModalVisible(false)}>
                <Feather name="x" size={24} color={colors.foreground} />
              </Pressable>
            </View>

            <FlatList
              data={payeeList}
              keyExtractor={item => `${item.kind}_${item.id}`}
              contentContainerStyle={{ padding: 12 }}
              ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: colors.border, marginHorizontal: 4 }} />}
              ListEmptyComponent={
                <View style={{ padding: 32, alignItems: 'center' }}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              }
              renderItem={({ item }) => (
                <Pressable
                  style={[
                    styles.payeeRow,
                    selectedPayee?.kind === item.kind && selectedPayee?.id === item.id && { backgroundColor: colors.primary + '15' },
                  ]}
                  onPress={() => { setSelectedPayee(item); setPayeeModalVisible(false); }}
                >
                  <View style={[styles.payeeAvatar, { backgroundColor: item.kind === 'user' ? colors.primary + '22' : colors.accent + '22' }]}>
                    <Feather
                      name={item.kind === 'user' ? 'user-check' : 'tool'}
                      size={18}
                      color={item.kind === 'user' ? colors.primary : colors.accent}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.payeeName, { color: colors.foreground }]}>{item.label}</Text>
                    <Text style={[styles.payeeSub, { color: colors.mutedForeground }]}>{item.sublabel}</Text>
                  </View>
                  {selectedPayee?.kind === item.kind && selectedPayee?.id === item.id && (
                    <Feather name="check" size={18} color={colors.primary} />
                  )}
                </Pressable>
              )}
            />
          </View>
        </Modal>
      </>
    );
  }

  // ── List view ──────────────────────────────────────────────
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={filteredPaymentRows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        onRefresh={refetch}
        refreshing={isRefetching}
        ListHeaderComponent={
          <View>
            <View style={styles.addActions}>
              <Pressable
                style={[styles.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]}
                onPress={() => openCreateForm('payment')}
              >
                <Feather name="plus-circle" size={20} color={colors.primary} />
                <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>دفعة عمال</Text>
              </Pressable>
              <Pressable
                style={[styles.addBtn, { backgroundColor: colors.accent + '1A', borderColor: colors.accent }]}
                onPress={() => openCreateForm('supplier')}
              >
                <Feather name="briefcase" size={20} color={colors.accent} />
                <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.accent }}>دفعة مورد</Text>
              </Pressable>
            </View>
            <View style={[styles.filterCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.filterHeader}>
                <Text style={[styles.filterTitle, { color: colors.foreground }]}>تصفية الحركات</Text>
                {(searchQuery || selectedFilterProjectId !== null) && (
                  <Pressable onPress={() => { setSearchQuery(''); setSelectedFilterProjectId(null); }}>
                    <Text style={[styles.clearFilterText, { color: colors.primary }]}>مسح الفلتر</Text>
                  </Pressable>
                )}
              </View>
              <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Feather name="search" size={17} color={colors.mutedForeground} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="ابحث باسم المستلم أو وصف الحركة"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.searchInput, { color: colors.foreground }]}
                  textAlign="right"
                />
              </View>
              <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>المشروع</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.projectFilters}>
                <Pressable
                  onPress={() => setSelectedFilterProjectId(null)}
                  style={[styles.filterChip, { backgroundColor: selectedFilterProjectId === null ? colors.primary : colors.background, borderColor: selectedFilterProjectId === null ? colors.primary : colors.border }]}
                >
                  <Text style={[styles.filterChipText, { color: selectedFilterProjectId === null ? colors.primaryForeground : colors.foreground }]}>كل المشاريع</Text>
                </Pressable>
                {(projects ?? []).map((project) => (
                  <Pressable
                    key={project.id}
                    onPress={() => setSelectedFilterProjectId(project.id)}
                    style={[styles.filterChip, { backgroundColor: selectedFilterProjectId === project.id ? colors.primary : colors.background, borderColor: selectedFilterProjectId === project.id ? colors.primary : colors.border }]}
                  >
                    <Text style={[styles.filterChipText, { color: selectedFilterProjectId === project.id ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Text style={[styles.filterResultText, { color: colors.mutedForeground }]}>
                {filteredPaymentRows.length} حركة
              </Text>
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.paymentCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.paymentHeader}>
              <Text style={[styles.paymentTo, { color: colors.foreground }]}>
                {item.kind === 'supplier' ? `دفعة للمورد: ${item.recipientName}` : `دفعة لـ ${item.recipientName}`}
              </Text>
              <Text style={[styles.paymentAmount, { color: item.affectsAccountBalance ? colors.destructive : colors.accent }]}>
                {item.affectsAccountBalance ? '-' : ''}{formatJOD(item.amount)}
              </Text>
            </View>
            {!item.affectsAccountBalance && (
              <Text style={[styles.noDeductionBadge, { color: colors.accent, backgroundColor: colors.accent + '18' }]}>
                لا تُخصم من رصيد المحاسب
              </Text>
            )}
            <View style={styles.paymentFooter}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.paymentSub, { color: colors.mutedForeground }]}>
                  {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })}
                </Text>
                {item.projectName && (
                  <Text style={[styles.paymentSub, { color: colors.mutedForeground }]}>{item.projectName}</Text>
                )}
                {item.notes && (
                  <Text style={[styles.paymentSub, { color: colors.mutedForeground }]} numberOfLines={1}>{item.notes}</Text>
                )}
              </View>
              {item.kind === 'craftsman' && item.payment && (
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable onPress={() => openEdit(item.payment!)} style={[styles.actionBtn, { backgroundColor: colors.accent + '1A' }]}>
                    <Feather name="edit-2" size={14} color={colors.accent} />
                  </Pressable>
                  <Pressable onPress={() => handleDelete(item.payment!)} style={[styles.actionBtn, { backgroundColor: colors.destructive + '1A' }]}>
                    <Feather name="trash-2" size={14} color={colors.destructive} />
                  </Pressable>
                </View>
              )}
            </View>
          </View>
        )}
        ListEmptyComponent={
          isLoadingReport ? (
            <View style={{ alignItems: 'center', paddingVertical: 40 }}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <View style={{ alignItems: 'center', paddingVertical: 48 }}>
              <Feather name="user-check" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 16, color: colors.foreground }}>لا يوجد دفعات مسجلة</Text>
            </View>
          )
        }
      />

      {/* ── Edit Modal ── */}
      <Modal visible={editingPayment !== null} animationType="fade" transparent onRequestClose={() => setEditingPayment(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.editModal, { backgroundColor: colors.card }]}>
            <View style={styles.editHeader}>
              <Text style={[styles.editTitle, { color: colors.foreground }]}>تعديل الدفعة</Text>
              <Pressable onPress={() => setEditingPayment(null)}>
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
                multiline numberOfLines={3} textAlign="right"
              />
            </View>
            <View style={[styles.balanceChoice, { borderColor: colors.border, backgroundColor: colors.background }]}>
              <View style={styles.balanceChoiceText}>
                <Text style={[styles.label, { color: colors.foreground, marginBottom: 2, textAlign: 'right' }]}>
                  تُخصم من رصيد المحاسب
                </Text>
                <Text style={[styles.balanceHint, { color: colors.mutedForeground }]}>
                  {editAffectsAccountBalance
                    ? 'سيتم احتساب الدفعة ضمن المصروف من الرصيد'
                    : 'تُسجل الدفعة، لكن لا تُنقص رصيد المحاسب'}
                </Text>
              </View>
              <Switch
                testID="edit-payment-affects-account-balance"
                accessibilityLabel="تُخصم من رصيد المحاسب"
                value={editAffectsAccountBalance}
                onValueChange={setEditAffectsAccountBalance}
                trackColor={{ false: colors.muted, true: colors.primary }}
                thumbColor={colors.card}
              />
            </View>
            <Pressable
              style={[styles.button, { backgroundColor: updatePaymentMutation.isPending ? colors.muted : colors.primary }]}
              onPress={handleSaveEdit} disabled={updatePaymentMutation.isPending}
            >
              {updatePaymentMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container:              { flex: 1 },
  card:                   { borderWidth: 1, borderRadius: 16, padding: 16 },
  addHeader:              { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  addTitle:               { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  addActions:             { flexDirection: 'row', gap: 8, marginBottom: 16 },
  addBtn:                 { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 14, borderRadius: 12, borderWidth: 1 },
  filterCard:             { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 16 },
  filterHeader:           { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  filterTitle:            { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  clearFilterText:        { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  searchBox:              { minHeight: 46, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  searchInput:            { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  filterLabel:            { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 8, textAlign: 'right' },
  projectFilters:         { flexDirection: 'row', gap: 8, paddingBottom: 2 },
  filterChip:             { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  filterChipText:         { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  filterResultText:       { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 10, textAlign: 'right' },
  inputGroup:             { marginBottom: 20 },
  balanceChoice:          { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 20 },
  balanceChoiceText:      { flex: 1, marginRight: 10 },
  balanceHint:            { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right' },
  label:                  { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  input:                  { fontFamily: 'Cairo_400Regular', height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, fontSize: 16 },
  textArea:               { fontFamily: 'Cairo_400Regular', height: 100, borderWidth: 1, borderRadius: 8, padding: 16, fontSize: 16, textAlignVertical: 'top' },
  chipContainer:          { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip:                   { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  chipText:               { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button:                 { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText:             { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText:              { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center' },
  // Dropdown
  dropdown:               { height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, justifyContent: 'center' },
  dropdownPlaceholderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dropdownPlaceholder:    { fontFamily: 'Cairo_400Regular', fontSize: 15 },
  dropdownSelected:       { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dropdownSelectedName:   { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  dropdownSelectedSub:    { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  // Payee modal
  payeeModal:             { flex: 1 },
  payeeModalHeader:       { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  payeeModalTitle:        { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  payeeRow:               { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 12, borderRadius: 8, gap: 12 },
  payeeAvatar:            { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  payeeName:              { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  payeeSub:               { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  // Payment list cards
  paymentCard:            { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
  paymentHeader:          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  paymentTo:              { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1 },
  paymentAmount:          { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  noDeductionBadge:       { alignSelf: 'flex-start', fontFamily: 'Cairo_600SemiBold', fontSize: 11, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, marginBottom: 8 },
  paymentFooter:          { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paymentSub:             { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  actionBtn:              { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  // Edit modal
  modalOverlay:           { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  editModal:              { width: '100%', maxWidth: 480, borderRadius: 16, padding: 20 },
  editHeader:             { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  editTitle:              { fontFamily: 'Cairo_700Bold', fontSize: 17 },
});
