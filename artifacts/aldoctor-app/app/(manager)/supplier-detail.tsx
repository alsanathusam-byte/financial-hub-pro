import React, { useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  SupplierPayment,
  useCreateSupplierPayment,
  useDeleteSupplierPayment,
  useGetSupplier,
  useUpdateSupplierPayment,
  getGetSupplierQueryKey,
  useGetSupplierAccount,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { ProjectPicker } from '@/components/ProjectPicker';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function SupplierDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const supplierId = Number(id);
  const router = useRouter();
  const colors = useColors();
  const queryClient = useQueryClient();
  const [filterProjectId, setFilterProjectId] = useState<number | null>(null);
  const { data: supplier, isLoading } = useGetSupplier(
    supplierId,
    filterProjectId === null ? undefined : { projectId: filterProjectId },
  );
  const { data: supplierAccount } = useGetSupplierAccount(supplierId);
  const createPaymentMutation = useCreateSupplierPayment();
  const updatePaymentMutation = useUpdateSupplierPayment();
  const deletePaymentMutation = useDeleteSupplierPayment();
  const [paymentModal, setPaymentModal] = useState(false);
  const [editingPayment, setEditingPayment] = useState<SupplierPayment | null>(null);
  const [paymentDate, setPaymentDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentProjectId, setPaymentProjectId] = useState<number | null>(null);
  const [paymentNotes, setPaymentNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getGetSupplierQueryKey(supplierId) });
  const openPayment = (payment?: SupplierPayment) => {
    setEditingPayment(payment ?? null);
    setPaymentDate(payment?.date ?? format(new Date(), 'yyyy-MM-dd'));
    setPaymentAmount(payment ? String(payment.amount) : '');
    setPaymentProjectId(payment?.projectId ?? null);
    setPaymentNotes(payment?.notes ?? '');
    setError(null);
    setPaymentModal(true);
  };
  const savePayment = () => {
    setError(null);
    const amount = Number(paymentAmount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate) || !Number.isFinite(amount) || amount <= 0) {
      setError('أدخل تاريخًا بصيغة YYYY-MM-DD ومبلغًا أكبر من صفر');
      return;
    }
    const data = {
      date: paymentDate,
      amount,
      projectId: paymentProjectId,
      notes: paymentNotes.trim() || undefined,
    };
    const onSuccess = () => { setPaymentModal(false); invalidate(); };
    if (editingPayment) {
      updatePaymentMutation.mutate({ id: editingPayment.id, data }, { onSuccess, onError: (err) => setError(err.message || 'تعذر تعديل الدفعة') });
    } else {
      createPaymentMutation.mutate({ id: supplierId, data }, { onSuccess, onError: (err) => setError(err.message || 'تعذر تسجيل الدفعة') });
    }
  };
  const removePayment = (payment: SupplierPayment) => {
    Alert.alert('حذف الدفعة', `هل تريد حذف دفعة ${formatJOD(payment.amount)}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => deletePaymentMutation.mutate({ id: payment.id }, { onSuccess: invalidate, onError: () => Alert.alert('خطأ', 'تعذر حذف الدفعة') }) },
    ]);
  };

  const costs = supplier?.costs ?? [];
  const payments = supplier?.payments ?? [];
  const loadingMutation = createPaymentMutation.isPending || updatePaymentMutation.isPending;

  if (isLoading) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }
  if (!supplier) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><Text style={[styles.muted, { color: colors.mutedForeground }]}>المورد غير موجود</Text></View>;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} refreshControl={undefined}>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + '1A' }]}><Feather name="truck" size={27} color={colors.primary} /></View>
          <Text style={[styles.heroName, { color: colors.foreground }]}>{supplier.name}</Text>
          <Text style={[styles.heroMeta, { color: colors.mutedForeground }]}>
            {[supplier.phone, supplier.email].filter(Boolean).join(' • ') || 'لا توجد بيانات تواصل'}
          </Text>
          {supplier.notes ? <Text style={[styles.heroNotes, { color: colors.mutedForeground }]}>{supplier.notes}</Text> : null}
        </View>
        <View style={styles.summaryGrid}>
          <SummaryCard label="إجمالي المشتريات" value={supplier.purchaseTotal} color={colors.primary} colors={colors} />
          <SummaryCard label="إجمالي الدفعات" value={supplier.paidTotal} color="#10B981" colors={colors} />
          <SummaryCard label="المبلغ المتبقي" value={supplier.balance} color={supplier.balance > 0 ? colors.destructive : colors.primary} colors={colors} />
        </View>

        <View style={[styles.accountCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.accountDetails}>
            <View style={[styles.accountIcon, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="user-check" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]}>حساب دخول المورد</Text>
              <Text style={[styles.rowMeta, { color: colors.mutedForeground }]}>
                {supplierAccount?.account
                  ? `${supplierAccount.account.username} • ${supplierAccount.account.active ? 'مفعل' : 'معطل'} • ${supplierAccount.account.projectIds.length} مشاريع`
                  : 'لم يُنشأ حساب دخول لهذا المورد بعد'}
              </Text>
            </View>
          </View>
          <Pressable
            style={[styles.accountButton, { backgroundColor: colors.primary }]}
            onPress={() => router.push({ pathname: '/(manager)/supplier-account', params: { id: String(supplierId) } })}
          >
            <Feather name="settings" size={15} color={colors.primaryForeground} />
            <Text style={[styles.accountButtonText, { color: colors.primaryForeground }]}>
              {supplierAccount?.account ? 'إدارة الحساب' : 'إنشاء حساب'}
            </Text>
          </Pressable>
        </View>

        <View style={[styles.filterCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ProjectPicker
            value={filterProjectId}
            onChange={setFilterProjectId}
            label="تصفية حساب المورد حسب المشروع"
            allLabel="كل المشاريع (يشمل الدفعات العامة)"
          />
          <Text style={[styles.filterHint, { color: colors.mutedForeground }]}>
            الدفعات العامة غير المرتبطة بمشروع تبقى ظاهرة عند اختيار «كل المشاريع» فقط.
          </Text>
        </View>

        <View style={[styles.sectionHeader, { marginTop: 20 }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
            فواتير بانتظار الاعتماد ({supplier.pendingInvoices?.length ?? 0})
          </Text>
        </View>
        {(supplier.pendingInvoices ?? []).some((invoice) => invoice.managerActionCount > 0) && (
          <View style={[styles.invoiceActionBanner, { backgroundColor: colors.accent + '18', borderColor: colors.accent }]}>
            <Feather name="alert-circle" size={18} color={colors.accent} />
            <Text style={[styles.rowTitle, { color: colors.foreground, flex: 1 }]}>
              {supplier.managerActionCount} فاتورة أو عرض سعر يحتاج إلى قرارك
            </Text>
          </View>
        )}
        {(supplier.pendingInvoices ?? []).length === 0 ? (
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>لا توجد فواتير معلّقة لهذا المورد.</Text>
        ) : supplier.pendingInvoices.map((invoice) => (
          <Pressable
            key={invoice.id}
            onPress={() => router.push({ pathname: '/(manager)/supplier-invoice-review', params: { id: String(invoice.id) } })}
            style={[styles.costRow, { backgroundColor: colors.card, borderColor: colors.accent + '70' }]}
          >
            <View style={[styles.rowIcon, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="clock" size={15} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={2}>{invoice.description}</Text>
              <Text style={[styles.rowMeta, { color: colors.mutedForeground }]}>
                {invoice.projectName} • {formatDate(invoice.date)} • لا تدخل في الإجمالي بعد
              </Text>
              <Text style={[styles.rowMeta, { color: invoice.managerActionCount > 0 ? colors.accent : colors.mutedForeground }]}>
                {invoice.managerActionCount > 0
                  ? invoice.supplierActionCount > 0
                    ? `${invoice.managerActionCount} قرار مدير، ${invoice.supplierActionCount} رد مورد`
                    : `${invoice.managerActionCount} قرار بانتظارك`
                  : `${invoice.supplierActionCount} طلب سعر بانتظار رد المورد`}
              </Text>
            </View>
            <Text style={[styles.costAmount, { color: colors.accent }]}>{formatJOD(invoice.amount)}</Text>
          </Pressable>
        ))}

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>دفعات المورد</Text>
          <Pressable style={[styles.smallAdd, { backgroundColor: colors.primary }]} onPress={() => openPayment()}>
            <Feather name="plus" size={16} color={colors.primaryForeground} />
            <Text style={[styles.smallAddText, { color: colors.primaryForeground }]}>دفعة</Text>
          </Pressable>
        </View>
        {payments.length === 0 ? (
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>لم تُسجّل دفعات لهذا المورد.</Text>
        ) : payments.map((payment) => (
          <View key={payment.id} style={[styles.paymentRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]}>{formatJOD(payment.amount)}</Text>
              <Text style={[styles.rowMeta, { color: colors.mutedForeground }]}>
                {formatDate(payment.date)} • {payment.projectName || 'دفعة عامة'}
                {payment.notes ? ` • ${payment.notes}` : ''}
              </Text>
            </View>
            <Pressable onPress={() => openPayment(payment)} style={[styles.rowIcon, { backgroundColor: colors.accent + '1A' }]}><Feather name="edit-2" size={14} color={colors.accent} /></Pressable>
            <Pressable onPress={() => removePayment(payment)} style={[styles.rowIcon, { backgroundColor: colors.destructive + '1A' }]}><Feather name="trash-2" size={14} color={colors.destructive} /></Pressable>
          </View>
        ))}

        <View style={[styles.sectionHeader, { marginTop: 22 }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>الفواتير والتكاليف ({costs.length})</Text>
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>{formatJOD(supplier.purchaseTotal)}</Text>
        </View>
        {costs.length === 0 ? (
          <Text style={[styles.muted, { color: colors.mutedForeground }]}>لا توجد فواتير مرتبطة بهذا المورد.</Text>
        ) : costs.map((cost) => (
          <View key={cost.id} style={[styles.costRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]} numberOfLines={2}>{cost.description}</Text>
              <Text style={[styles.rowMeta, { color: colors.mutedForeground }]}>{formatDate(cost.date)} • {cost.projectName}</Text>
            </View>
            <Text style={[styles.costAmount, { color: colors.primary }]}>{formatJOD(cost.amount)}</Text>
          </View>
        ))}
      </ScrollView>

      <Modal visible={paymentModal} transparent animationType="slide" onRequestClose={() => setPaymentModal(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>{editingPayment ? 'تعديل الدفعة' : 'تسجيل دفعة للمورد'}</Text>
              <Pressable onPress={() => setPaymentModal(false)}><Feather name="x" size={23} color={colors.foreground} /></Pressable>
            </View>
            <Field label="التاريخ * (YYYY-MM-DD)" value={paymentDate} onChangeText={setPaymentDate} colors={colors} />
            <Field label="المبلغ (د.أ) *" value={paymentAmount} onChangeText={setPaymentAmount} keyboardType="decimal-pad" colors={colors} />
            <ProjectPicker value={paymentProjectId} onChange={setPaymentProjectId} allLabel="دفعة عامة غير مرتبطة بمشروع" />
            <Field label="ملاحظات" value={paymentNotes} onChangeText={setPaymentNotes} multiline placeholder="اختياري" colors={colors} />
            {error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
            <Pressable style={[styles.saveBtn, { backgroundColor: loadingMutation ? colors.muted : colors.primary }]} onPress={savePayment} disabled={loadingMutation}>
              {loadingMutation ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.saveText, { color: colors.primaryForeground }]}>حفظ الدفعة</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SummaryCard({ label, value, color, colors }: any) {
  return <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}><Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>{label}</Text><Text style={[styles.summaryValue, { color }]}>{formatJOD(value)}</Text></View>;
}
function Field({ label, value, onChangeText, keyboardType, multiline, placeholder, colors }: any) {
  return <View style={styles.field}><Text style={[styles.label, { color: colors.foreground }]}>{label}</Text><TextInput value={value} onChangeText={onChangeText} keyboardType={keyboardType} multiline={multiline} placeholder={placeholder} placeholderTextColor={colors.mutedForeground} textAlign="right" style={[styles.input, multiline && { height: 72, textAlignVertical: 'top' }, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]} /></View>;
}
function formatJOD(amount: number) { return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`; }
function formatDate(value: string) { return format(new Date(`${value}T12:00:00`), 'dd MMM yyyy', { locale: ar }); }

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, paddingBottom: 40 },
  hero: { borderWidth: 1, borderRadius: 18, padding: 18, alignItems: 'center' },
  heroIcon: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  heroName: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  heroMeta: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 3, textAlign: 'center' },
  heroNotes: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center', marginTop: 8 },
  summaryGrid: { flexDirection: 'row', gap: 8, marginVertical: 14 },
  summaryCard: { flex: 1, borderWidth: 1, borderRadius: 12, padding: 10, minHeight: 76, justifyContent: 'center' },
  summaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'center' },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'center', marginTop: 4 },
  filterCard: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 18 },
  filterHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: -5 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 9 },
  invoiceActionBanner: { minHeight: 50, borderWidth: 1, borderRadius: 11, padding: 12, flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  smallAdd: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  smallAddText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  muted: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right', paddingVertical: 8 },
  paymentRow: { borderWidth: 1, borderRadius: 12, padding: 11, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 7 },
  costRow: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowTitle: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'right' },
  rowMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  rowIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  costAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  accountCard: { borderWidth: 1, borderRadius: 13, padding: 12, marginBottom: 14, gap: 10 },
  accountDetails: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  accountIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  accountButton: { minHeight: 38, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  accountButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' },
  modal: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 28 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  field: { marginBottom: 13 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 6, textAlign: 'right' },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right' },
  saveBtn: { minHeight: 49, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginTop: 13 },
  saveText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});