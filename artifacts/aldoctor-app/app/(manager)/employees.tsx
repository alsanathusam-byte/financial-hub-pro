import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  Linking,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  Employee,
  EmployeePayment,
  getGetEmployeeSalaryReportQueryKey,
  getListEmployeesQueryKey,
  useCreateEmployee,
  useDeleteEmployeePayment,
  useExportReport,
  useGetEmployeeSalaryReport,
  useListEmployees,
  useUpdateEmployee,
  useUpdateEmployeePayment,
  ExportRequestFormat,
  ExportRequestReportType,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

const monthNow = () => new Date().toISOString().slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);

function money(value: number) {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} د.أ`;
}

export default function EmployeesScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(monthNow());
  const [employeeModal, setEmployeeModal] = useState<Employee | null | 'new'>(null);
  const [paymentModal, setPaymentModal] = useState<EmployeePayment | null>(null);
  const [name, setName] = useState('');
  const [salary, setSalary] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const employeesQuery = useListEmployees();
  const reportQuery = useGetEmployeeSalaryReport(
    { month },
    {
      query: {
        queryKey: getGetEmployeeSalaryReportQueryKey({ month }),
        enabled: /^\d{4}-(0[1-9]|1[0-2])$/.test(month),
      },
    },
  );
  const createEmployee = useCreateEmployee();
  const updateEmployee = useUpdateEmployee();
  const updatePayment = useUpdateEmployeePayment();
  const deletePayment = useDeleteEmployeePayment();
  const exportReport = useExportReport();
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

  const handleExport = (format: ExportRequestFormat) => {
    if (!validMonth) {
      Alert.alert('شهر غير صالح', 'أدخل الشهر بصيغة YYYY-MM');
      return;
    }
    exportReport.mutate(
      { data: { reportType: 'employee_salary' as ExportRequestReportType, format, month } },
      {
        onSuccess: (result) => {
          void Linking.openURL(result.url).catch(() => {
            Alert.alert('تعذر فتح التقرير', 'تم إنشاء الملف، لكن تعذر فتح رابط التنزيل على هذا الجهاز');
          });
        },
        onError: (exportError: Error) => Alert.alert('تعذر التصدير', exportError.message || 'فشل إنشاء التقرير'),
      },
    );
  };

  const rows = reportQuery.data ?? [];
  const totals = useMemo(
    () => rows.reduce(
      (result, row) => ({
        salary: result.salary + row.monthlySalary,
        paid: result.paid + row.totalPaid,
        remaining: result.remaining + row.remaining,
      }),
      { salary: 0, paid: 0, remaining: 0 },
    ),
    [rows],
  );

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getListEmployeesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetEmployeeSalaryReportQueryKey({ month }) });
  };

  const openNew = () => {
    setEmployeeModal('new');
    setName('');
    setSalary('');
    setError(null);
  };

  const openEdit = (employee: Employee) => {
    setEmployeeModal(employee);
    setName(employee.name);
    setSalary(String(employee.monthlySalary));
    setError(null);
  };

  const saveEmployee = () => {
    const parsedSalary = Number(salary);
    if (!name.trim() || !Number.isFinite(parsedSalary) || parsedSalary < 0) {
      setError('أدخل اسم الموظف وراتباً صحيحاً');
      return;
    }
    const data = { name: name.trim(), monthlySalary: parsedSalary };
    const callbacks = {
      onSuccess: () => {
        setEmployeeModal(null);
        refresh();
      },
      onError: (e: Error) => setError(e.message || 'فشل حفظ الموظف'),
    };
    if (employeeModal === 'new') createEmployee.mutate({ data }, callbacks);
    else if (employeeModal) updateEmployee.mutate({ id: employeeModal.id, data }, callbacks);
  };

  const toggleActive = (employee: Employee) => {
    const action = employee.active ? 'تعطيل' : 'إعادة تفعيل';
    Alert.alert(`${action} الموظف`, `هل تريد ${action} "${employee.name}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: action,
        onPress: () => updateEmployee.mutate(
          { id: employee.id, data: { active: !employee.active } },
          { onSuccess: refresh, onError: (e: Error) => Alert.alert('خطأ', e.message) },
        ),
      },
    ]);
  };

  const openPayment = (payment: EmployeePayment) => {
    setPaymentModal(payment);
    setPaymentAmount(String(payment.amount));
    setPaymentNotes(payment.notes ?? '');
    setError(null);
  };

  const savePayment = () => {
    if (!paymentModal) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('أدخل مبلغاً صحيحاً');
      return;
    }
    updatePayment.mutate(
      { id: paymentModal.id, data: { amount, notes: paymentNotes.trim() || null } },
      {
        onSuccess: () => {
          setPaymentModal(null);
          refresh();
        },
        onError: (e: Error) => setError(e.message || 'فشل تعديل الدفعة'),
      },
    );
  };

  const removePayment = (payment: EmployeePayment) => {
    Alert.alert('حذف الدفعة', `حذف دفعة ${money(payment.amount)}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => deletePayment.mutate(
          { id: payment.id },
          { onSuccess: refresh, onError: (e: Error) => Alert.alert('خطأ', e.message) },
        ),
      },
    ]);
  };

  if (employeesQuery.isLoading || reportQuery.isLoading) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator color={colors.primary} size="large" /></View>;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={rows}
        keyExtractor={(row) => String(row.employee.id)}
        refreshing={employeesQuery.isRefetching || reportQuery.isRefetching}
        onRefresh={() => { employeesQuery.refetch(); reportQuery.refetch(); }}
        contentContainerStyle={styles.content}
        ListHeaderComponent={(
          <>
            <View style={styles.toolbar}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.heading, { color: colors.foreground }]}>الموظفون والرواتب</Text>
                <Text style={[styles.subheading, { color: colors.mutedForeground }]}>كيان مستقل عن مستخدمي التطبيق والصنايعية</Text>
              </View>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={openNew}>
                <Feather name="plus" size={18} color={colors.primaryForeground} />
                <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>موظف</Text>
              </Pressable>
            </View>
            <View style={[styles.monthBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.foreground }]}>شهر التقرير</Text>
              <TextInput
                value={month}
                onChangeText={setMonth}
                placeholder="YYYY-MM"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.input, { color: colors.foreground, borderColor: colors.input }]}
                keyboardType="numbers-and-punctuation"
              />
            </View>
            <View style={styles.exportRow}>
              {[
                { format: 'pdf' as ExportRequestFormat, label: 'PDF', icon: 'file-text' as const },
                { format: 'xlsx' as ExportRequestFormat, label: 'Excel', icon: 'grid' as const },
              ].map((item) => (
                <Pressable
                  key={item.format}
                  accessibilityRole="button"
                  accessibilityLabel={`تصدير تقرير الرواتب بصيغة ${item.label}`}
                  testID={`salary-export-${item.format}`}
                  style={[
                    styles.exportButton,
                    { borderColor: colors.border, backgroundColor: colors.card, opacity: validMonth && !exportReport.isPending ? 1 : 0.55 },
                  ]}
                  disabled={!validMonth || exportReport.isPending}
                  onPress={() => handleExport(item.format)}
                >
                  {exportReport.isPending
                    ? <ActivityIndicator size="small" color={colors.primary} />
                    : <Feather name={item.icon} size={16} color={colors.primary} />}
                  <Text style={[styles.exportText, { color: colors.primary }]}>تصدير {item.label}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.summaryRow}>
              {[
                ['إجمالي الرواتب', totals.salary],
                ['المدفوع', totals.paid],
                ['المتبقي', totals.remaining],
              ].map(([label, value]) => (
                <View key={String(label)} style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>{label}</Text>
                  <Text style={[styles.summaryValue, { color: colors.foreground }]}>{money(Number(value))}</Text>
                </View>
              ))}
            </View>
            {rows.length === 0 && (
              <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="users" size={28} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>لا يوجد موظفون بعد</Text>
              </View>
            )}
          </>
        )}
        renderItem={({ item: row }) => (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, opacity: row.employee.active ? 1 : 0.65 }]}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <View style={styles.titleLine}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>{row.employee.name}</Text>
                  <Text style={[styles.status, { color: row.employee.active ? colors.primary : colors.mutedForeground }]}>
                    {row.employee.active ? 'نشط' : 'غير نشط'}
                  </Text>
                </View>
                <Text style={[styles.salary, { color: colors.mutedForeground }]}>الراتب الشهري: {money(row.monthlySalary)}</Text>
              </View>
              <View style={styles.iconActions}>
                <Pressable onPress={() => openEdit(row.employee)} hitSlop={8}><Feather name="edit-2" size={17} color={colors.primary} /></Pressable>
                <Pressable onPress={() => toggleActive(row.employee)} hitSlop={8}>
                  <Feather name={row.employee.active ? 'slash' : 'check'} size={18} color={row.employee.active ? colors.destructive : colors.primary} />
                </Pressable>
              </View>
            </View>
            <View style={styles.metrics}>
              <View><Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>المدفوع</Text><Text style={[styles.metricValue, { color: colors.primary }]}>{money(row.totalPaid)}</Text></View>
              <View><Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>المتبقي</Text><Text style={[styles.metricValue, { color: row.overpaid ? colors.destructive : colors.foreground }]}>{money(row.remaining)}</Text></View>
              {row.overpaid && <Text style={[styles.overpaid, { color: colors.destructive }]}>دفعة زائدة</Text>}
            </View>
            {row.payments.map((payment) => (
              <View key={payment.id} style={[styles.paymentRow, { borderTopColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.paymentAmount, { color: colors.foreground }]}>{money(payment.amount)}</Text>
                  <Text style={[styles.paymentMeta, { color: colors.mutedForeground }]}>
                    {payment.date} • {payment.createdByName}{payment.outsideMonth ? ' • تاريخ خارج الشهر المحاسبي' : ''}
                  </Text>
                  {!!payment.notes && <Text style={[styles.paymentMeta, { color: colors.mutedForeground }]}>{payment.notes}</Text>}
                </View>
                <View style={styles.iconActions}>
                  <Pressable onPress={() => openPayment(payment)} hitSlop={8}><Feather name="edit-2" size={16} color={colors.primary} /></Pressable>
                  <Pressable onPress={() => removePayment(payment)} hitSlop={8}><Feather name="trash-2" size={16} color={colors.destructive} /></Pressable>
                </View>
              </View>
            ))}
            {row.payments.length === 0 && <Text style={[styles.noPayments, { color: colors.mutedForeground }]}>لم تسجل دفعات لهذا الشهر</Text>}
          </View>
        )}
      />

      <Modal visible={employeeModal !== null} transparent animationType="slide" onRequestClose={() => setEmployeeModal(null)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAwareScrollViewCompat contentContainerStyle={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>{employeeModal === 'new' ? 'إضافة موظف' : 'تعديل الموظف'}</Text>
            <Text style={[styles.label, { color: colors.foreground }]}>اسم الموظف</Text>
            <TextInput value={name} onChangeText={setName} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>الراتب الشهري</Text>
            <TextInput value={salary} onChangeText={setSalary} keyboardType="decimal-pad" style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            {!!error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
            <View style={styles.modalActions}>
              <Pressable style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => setEmployeeModal(null)}><Text style={{ color: colors.foreground }}>إلغاء</Text></Pressable>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={saveEmployee}><Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text></Pressable>
            </View>
          </KeyboardAwareScrollViewCompat>
        </View>
      </Modal>

      <Modal visible={paymentModal !== null} transparent animationType="slide" onRequestClose={() => setPaymentModal(null)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAwareScrollViewCompat contentContainerStyle={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل دفعة {paymentModal?.employeeName}</Text>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ</Text>
            <TextInput value={paymentAmount} onChangeText={setPaymentAmount} keyboardType="decimal-pad" style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput value={paymentNotes} onChangeText={setPaymentNotes} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            {!!error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
            <View style={styles.modalActions}>
              <Pressable style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => setPaymentModal(null)}><Text style={{ color: colors.foreground }}>إلغاء</Text></Pressable>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={savePayment}><Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text></Pressable>
            </View>
          </KeyboardAwareScrollViewCompat>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  toolbar: { flexDirection: 'row', alignItems: 'center', marginBottom: 14, gap: 12 },
  heading: { fontFamily: 'Cairo_700Bold', fontSize: 21 },
  subheading: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 },
  primaryButton: { minHeight: 42, borderRadius: 8, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  secondaryButton: { minHeight: 42, borderRadius: 8, borderWidth: 1, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  monthBox: { borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 12, fontFamily: 'Cairo_400Regular', textAlign: 'right', marginBottom: 12 },
  exportRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  exportButton: { flex: 1, minHeight: 42, borderWidth: 1, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  exportText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  summaryRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  summaryCard: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 10 },
  summaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 13, marginTop: 4 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  status: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  salary: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 },
  iconActions: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  metrics: { flexDirection: 'row', alignItems: 'flex-end', gap: 22, marginTop: 14, marginBottom: 10 },
  metricLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  metricValue: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginTop: 2 },
  overpaid: { fontFamily: 'Cairo_700Bold', fontSize: 11, marginRight: 'auto' },
  paymentRow: { borderTopWidth: 1, paddingTop: 9, marginTop: 7, flexDirection: 'row', alignItems: 'center', gap: 10 },
  paymentAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  paymentMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 2 },
  noPayments: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 8 },
  empty: { borderWidth: 1, borderRadius: 12, padding: 28, alignItems: 'center', gap: 8, marginBottom: 12 },
  emptyText: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20, paddingBottom: 32 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 19, marginBottom: 16 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 8 },
});