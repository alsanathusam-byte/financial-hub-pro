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
  getListEmployeePaymentsQueryKey,
  useCreateEmployeePayment,
  useDeleteEmployeePayment,
  useExportReport,
  useGetEmployeeSalaryReport,
  useListEmployees,
  useUpdateEmployeePayment,
  ExportRequestFormat,
  ExportRequestReportType,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useAuth } from '@/contexts/AuthContext';

const monthNow = () => new Date().toISOString().slice(0, 7);
const today = () => new Date().toISOString().slice(0, 10);
function getLastMonths(count: number) {
  const [yearValue, monthValue] = monthNow().split('-').map(Number);
  const current = new Date(yearValue!, monthValue! - 1, 1);
  const months: Array<{ value: string; month: string; year: string }> = [];
  for (let index = -1; index < count; index += 1) {
    const date = new Date(current.getFullYear(), current.getMonth() - index, 1);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = String(date.getFullYear());
    months.push({ value: `${year}-${month}`, month, year });
  }
  return months;
}

function money(value: number) {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} د.أ`;
}

export default function SalariesScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(monthNow());
  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingPayment, setEditingPayment] = useState<EmployeePayment | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editMonth, setEditMonth] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const { user } = useAuth();
  const months = useMemo(() => getLastMonths(20), []);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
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
  const createPayment = useCreateEmployeePayment();
  const updatePayment = useUpdateEmployeePayment();
  const deletePayment = useDeleteEmployeePayment();
  const exportReport = useExportReport();
  const rows = reportQuery.data ?? [];
  const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

  const handleExport = (format: ExportRequestFormat) => {
    if (!validMonth) {
      Alert.alert('شهر غير صالح', 'اختر شهراً صالحاً للتقرير');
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

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getGetEmployeeSalaryReportQueryKey({ month }) });
    queryClient.invalidateQueries({ queryKey: getListEmployeePaymentsQueryKey({ month }) });
  };

  const openPayment = (employee: Employee) => {
    setSelectedEmployee(employee);
    setAmount('');
    setDate(today());
    setNotes('');
    setError(null);
  };

  const savePayment = () => {
    if (!selectedEmployee) return;
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('أدخل المبلغ والتاريخ بصيغة صحيحة');
      return;
    }
    createPayment.mutate(
      {
        data: {
          employeeId: selectedEmployee.id,
          amount: parsedAmount,
          date,
          month,
          notes: notes.trim() || null,
        },
      },
      {
        onSuccess: () => {
          setSelectedEmployee(null);
          refresh();
        },
        onError: (e: Error) => setError(e.message || 'فشل تسجيل الدفعة'),
      },
    );
  };

  const openEditPayment = (payment: EmployeePayment) => {
    setEditingPayment(payment);
    setEditAmount(String(payment.amount));
    setEditDate(payment.date);
    setEditMonth(payment.month);
    setEditNotes(payment.notes ?? '');
    setEditError(null);
  };

  const saveEditPayment = () => {
    if (!editingPayment) return;
    const parsedAmount = Number(editAmount);
    if (
      !Number.isFinite(parsedAmount)
      || parsedAmount <= 0
      || !/^\d{4}-\d{2}-\d{2}$/.test(editDate)
      || !/^\d{4}-(0[1-9]|1[0-2])$/.test(editMonth)
    ) {
      setEditError('أدخل المبلغ والتاريخ والشهر بصيغة صحيحة');
      return;
    }
    updatePayment.mutate(
      {
        id: editingPayment.id,
        data: {
          amount: parsedAmount,
          date: editDate,
          month: editMonth,
          notes: editNotes.trim() || null,
        },
      },
      {
        onSuccess: () => {
          setEditingPayment(null);
          refresh();
        },
        onError: (e: Error) => setEditError(e.message || 'فشل تعديل الدفعة'),
      },
    );
  };

  const removePayment = (payment: EmployeePayment) => {
    Alert.alert(
      'حذف دفعة الراتب',
      `هل تريد حذف دفعة ${money(payment.amount)} للموظف ${payment.employeeName}؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () => deletePayment.mutate(
            { id: payment.id },
            {
              onSuccess: refresh,
              onError: (e: Error) => Alert.alert('تعذر الحذف', e.message || 'فشل حذف الدفعة'),
            },
          ),
        },
      ],
    );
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
            <Text style={[styles.heading, { color: colors.foreground }]}>رواتب الموظفين</Text>
            <Text style={[styles.subheading, { color: colors.mutedForeground }]}>الموظفون النشطون والدفعات المسجلة للشهر</Text>
            <View style={[styles.monthBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.foreground }]}>شهر الدفعات</Text>
              <Pressable
                style={[styles.monthPickerTrigger, { borderColor: colors.input }]}
                onPress={() => setMonthPickerOpen(true)}
              >
                <Text style={[styles.monthPickerText, { color: colors.foreground }]}>
                  {months.find((item) => item.value === month)?.month ?? month}{' '}
                  {months.find((item) => item.value === month)?.year ?? ''}
                </Text>
                <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
              </Pressable>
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
            {rows.length === 0 && (
              <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="users" size={28} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>لا يوجد موظفون نشطون</Text>
              </View>
            )}
          </>
        )}
        renderItem={({ item: row }) => (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { color: colors.foreground }]}>{row.employee.name}</Text>
                <Text style={[styles.salary, { color: colors.mutedForeground }]}>الراتب الشهري: {money(row.monthlySalary)}</Text>
              </View>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={() => openPayment(row.employee)}>
                <Feather name="plus" size={17} color={colors.primaryForeground} />
                <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل دفعة</Text>
              </Pressable>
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
                    {payment.date}{payment.outsideMonth ? ' • تاريخ خارج الشهر المحاسبي' : ''}
                  </Text>
                </View>
                {payment.createdBy === user?.id && (
                  <View style={styles.paymentActions}>
                    <Pressable
                      accessibilityLabel="تعديل دفعة الراتب"
                      onPress={() => openEditPayment(payment)}
                      hitSlop={8}
                    >
                      <Feather name="edit-2" size={16} color={colors.primary} />
                    </Pressable>
                    <Pressable
                      accessibilityLabel="حذف دفعة الراتب"
                      onPress={() => removePayment(payment)}
                      hitSlop={8}
                    >
                      <Feather name="trash-2" size={16} color={colors.destructive} />
                    </Pressable>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
      />

      <Modal visible={monthPickerOpen} transparent animationType="fade" onRequestClose={() => setMonthPickerOpen(false)}>
        <View style={styles.monthPickerBackdrop}>
          <View style={[styles.monthPickerSheet, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.monthPickerHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>اختر شهر الدفعات</Text>
              <Pressable onPress={() => setMonthPickerOpen(false)} hitSlop={8}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            <FlatList
              data={months}
              keyExtractor={(item) => item.value}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => {
                const selected = item.value === month;
                return (
                  <Pressable
                    style={[
                      styles.monthOption,
                      { borderBottomColor: colors.border, backgroundColor: selected ? `${colors.primary}15` : 'transparent' },
                    ]}
                    onPress={() => {
                      setMonth(item.value);
                      setMonthPickerOpen(false);
                    }}
                  >
                    <Text style={[styles.monthOptionMonth, { color: selected ? colors.primary : colors.foreground }]}>{item.month}</Text>
                    <Text style={[styles.monthOptionYear, { color: selected ? colors.primary : colors.mutedForeground }]}>{item.year}</Text>
                    {selected && <Feather name="check" size={17} color={colors.primary} />}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>

      <Modal visible={selectedEmployee !== null} transparent animationType="slide" onRequestClose={() => setSelectedEmployee(null)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAwareScrollViewCompat contentContainerStyle={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تسجيل دفعة راتب</Text>
            <Text style={[styles.employeeHint, { color: colors.mutedForeground }]}>{selectedEmployee?.name} • شهر {month}</Text>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ</Text>
            <TextInput value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>تاريخ الدفع</Text>
            <TextInput value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput value={notes} onChangeText={setNotes} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            {!!error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
            <View style={styles.modalActions}>
              <Pressable style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => setSelectedEmployee(null)}><Text style={{ color: colors.foreground }}>إلغاء</Text></Pressable>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={savePayment}><Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ الدفعة</Text></Pressable>
            </View>
          </KeyboardAwareScrollViewCompat>
        </View>
      </Modal>

      <Modal visible={editingPayment !== null} transparent animationType="slide" onRequestClose={() => setEditingPayment(null)}>
        <View style={styles.modalBackdrop}>
          <KeyboardAwareScrollViewCompat contentContainerStyle={[styles.modalCard, { backgroundColor: colors.card }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل دفعة الراتب</Text>
            <Text style={[styles.employeeHint, { color: colors.mutedForeground }]}>{editingPayment?.employeeName}</Text>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ</Text>
            <TextInput value={editAmount} onChangeText={setEditAmount} keyboardType="decimal-pad" style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>تاريخ الدفع</Text>
            <TextInput value={editDate} onChangeText={setEditDate} placeholder="YYYY-MM-DD" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>الشهر المحاسبي</Text>
            <TextInput value={editMonth} onChangeText={setEditMonth} placeholder="YYYY-MM" placeholderTextColor={colors.mutedForeground} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput value={editNotes} onChangeText={setEditNotes} style={[styles.input, { color: colors.foreground, borderColor: colors.input }]} />
            {!!editError && <Text style={[styles.error, { color: colors.destructive }]}>{editError}</Text>}
            <View style={styles.modalActions}>
              <Pressable style={[styles.secondaryButton, { borderColor: colors.border }]} onPress={() => setEditingPayment(null)}><Text style={{ color: colors.foreground }}>إلغاء</Text></Pressable>
              <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={saveEditPayment}><Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ التعديل</Text></Pressable>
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
  heading: { fontFamily: 'Cairo_700Bold', fontSize: 21 },
  subheading: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2, marginBottom: 14 },
  monthBox: { borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 14 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 12, fontFamily: 'Cairo_400Regular', textAlign: 'right', marginBottom: 12 },
  exportRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  exportButton: { flex: 1, minHeight: 42, borderWidth: 1, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  exportText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  monthPickerTrigger: { borderWidth: 1, borderRadius: 8, minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthPickerText: { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'right' },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  salary: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 2 },
  primaryButton: { minHeight: 40, borderRadius: 8, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  secondaryButton: { minHeight: 42, borderRadius: 8, borderWidth: 1, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  metrics: { flexDirection: 'row', alignItems: 'flex-end', gap: 24, marginTop: 14, marginBottom: 6 },
  metricLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  metricValue: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginTop: 2 },
  overpaid: { fontFamily: 'Cairo_700Bold', fontSize: 11, marginRight: 'auto' },
  paymentRow: { borderTopWidth: 1, paddingTop: 8, marginTop: 7, flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  paymentActions: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 3 },
  paymentAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  paymentMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', flex: 1 },
  empty: { borderWidth: 1, borderRadius: 12, padding: 28, alignItems: 'center', gap: 8 },
  emptyText: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20, paddingBottom: 32 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 19, marginBottom: 4 },
  employeeHint: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 16 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 8 },
  monthPickerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  monthPickerSheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, maxHeight: '68%' },
  monthPickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1 },
  monthOption: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 14 },
  monthOptionMonth: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, flex: 1, textAlign: 'right' },
  monthOptionYear: { fontFamily: 'Cairo_400Regular', fontSize: 14, width: 52, textAlign: 'right' },
});