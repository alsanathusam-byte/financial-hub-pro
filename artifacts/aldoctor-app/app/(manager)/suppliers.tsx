import React, { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Modal, Pressable, RefreshControl, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  Supplier,
  useCreateSupplier,
  useDeleteSupplier,
  useListSuppliers,
  useUpdateSupplier,
  getListSuppliersQueryKey,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

export default function SuppliersScreen() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: suppliers, isLoading, isRefetching, refetch } = useListSuppliers();
  const createMutation = useCreateSupplier();
  const updateMutation = useUpdateSupplier();
  const deleteMutation = useDeleteSupplier();
  const managerActions = (suppliers ?? []).reduce((sum, supplier) => sum + supplier.managerActionCount, 0);
  const waitingInvoices = (suppliers ?? []).reduce((sum, supplier) => sum + supplier.pendingInvoiceCount, 0);

  const [editing, setEditing] = useState<Supplier | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListSuppliersQueryKey() });

  const openCreate = () => {
    setEditing(null);
    setName('');
    setPhone('');
    setEmail('');
    setNotes('');
    setActive(true);
    setError(null);
    setModalVisible(true);
  };

  const openEdit = (supplier: Supplier) => {
    setEditing(supplier);
    setName(supplier.name);
    setPhone(supplier.phone ?? '');
    setEmail(supplier.email ?? '');
    setNotes(supplier.notes ?? '');
    setActive(supplier.active);
    setError(null);
    setModalVisible(true);
  };

  const save = () => {
    setError(null);
    if (!name.trim()) {
      setError('اسم المورد مطلوب');
      return;
    }
    const data = {
      name: name.trim(),
      phone: phone.trim() || undefined,
      email: email.trim() || undefined,
      notes: notes.trim() || undefined,
    };
    const onSuccess = () => {
      setModalVisible(false);
      invalidate();
    };
    if (editing) {
      updateMutation.mutate({ id: editing.id, data: { ...data, active } }, {
        onSuccess,
        onError: (err) => setError(err.message || 'تعذر تعديل المورد'),
      });
    } else {
      createMutation.mutate({ data }, {
        onSuccess,
        onError: (err) => setError(err.message || 'تعذر إضافة المورد'),
      });
    }
  };

  const toggleActive = (supplier: Supplier) => {
    updateMutation.mutate(
      { id: supplier.id, data: { active: !supplier.active } },
      { onSuccess: invalidate, onError: () => Alert.alert('خطأ', 'تعذر تغيير حالة المورد') },
    );
  };

  const remove = (supplier: Supplier) => {
    Alert.alert(
      'حذف المورد',
      supplier.purchaseTotal > 0
        ? 'هذا المورد لديه فواتير مرتبطة، لذلك لا يمكن حذفه. يمكنك تعطيله بدلًا من ذلك.'
        : `هل أنت متأكد من حذف "${supplier.name}"؟`,
      supplier.purchaseTotal > 0
        ? [{ text: 'حسنًا' }]
        : [
            { text: 'إلغاء', style: 'cancel' },
            {
              text: 'حذف',
              style: 'destructive',
              onPress: () => deleteMutation.mutate(
                { id: supplier.id },
                {
                  onSuccess: invalidate,
                  onError: (err) => Alert.alert('تعذر الحذف', err.message || 'المورد مرتبط بسجلات مالية'),
                },
              ),
            },
          ],
    );
  };

  const renderSupplier = ({ item }: { item: Supplier }) => (
    <Pressable
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, opacity: item.active ? 1 : 0.65 }]}
      onPress={() => router.push(`/(manager)/supplier-detail?id=${item.id}`)}
    >
      <View style={[styles.avatar, { backgroundColor: item.active ? colors.primary + '1A' : colors.muted }]}>
        <Feather name="truck" size={22} color={item.active ? colors.primary : colors.mutedForeground} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.cardTitleRow}>
          <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{item.name}</Text>
          {!item.active && <Text style={[styles.status, { color: colors.destructive, backgroundColor: colors.destructive + '1A' }]}>معطّل</Text>}
        </View>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>
          {item.phone || item.email || 'لا توجد بيانات تواصل'}
        </Text>
        {item.pendingInvoiceCount > 0 && (
          <Text style={[styles.invoiceNotice, { color: item.managerActionCount ? colors.accent : colors.mutedForeground }]}>
            {item.managerActionCount
              ? `${item.managerActionCount} فاتورة أو عرض سعر بانتظار قرارك`
              : `${item.pendingInvoiceCount} فاتورة بانتظار رد المورد`}
          </Text>
        )}
        <View style={styles.amountRow}>
          <Text style={[styles.amount, { color: colors.primary }]}>المشتريات {formatJOD(item.purchaseTotal)}</Text>
          <Text style={[styles.amount, { color: item.balance > 0 ? colors.destructive : colors.primary }]}>
            المتبقي {formatJOD(item.balance)}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Pressable onPress={() => openEdit(item)} style={[styles.iconBtn, { backgroundColor: colors.accent + '1A' }]}>
          <Feather name="edit-2" size={15} color={colors.accent} />
        </Pressable>
        <Pressable onPress={() => toggleActive(item)} style={[styles.iconBtn, { backgroundColor: colors.primary + '1A' }]}>
          <Feather name={item.active ? 'pause-circle' : 'play-circle'} size={16} color={colors.primary} />
        </Pressable>
        <Pressable onPress={() => remove(item)} style={[styles.iconBtn, { backgroundColor: colors.destructive + '1A' }]}>
          <Feather name="trash-2" size={15} color={colors.destructive} />
        </Pressable>
      </View>
    </Pressable>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={suppliers ?? []}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderSupplier}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />}
        ListHeaderComponent={
          <View>
            {waitingInvoices > 0 && (
              <View style={[styles.actionSummary, { backgroundColor: colors.accent + '18', borderColor: colors.accent }]}>
                <Feather name="bell" size={19} color={colors.accent} />
                <Text style={[styles.actionSummaryText, { color: colors.foreground }]}>
                  {managerActions > 0
                    ? `${managerActions} قرار مطلوب في ${waitingInvoices} فاتورة معلّقة`
                    : `${waitingInvoices} فاتورة معلّقة بانتظار رد المورد`}
                </Text>
              </View>
            )}
            <Pressable style={[styles.addBtn, { backgroundColor: colors.primary, shadowColor: colors.primary }]} onPress={openCreate}>
              <Feather name="plus" size={20} color={colors.primaryForeground} />
              <Text style={[styles.addBtnText, { color: colors.primaryForeground }]}>إضافة مورد</Text>
            </Pressable>
          </View>
        }
        ListEmptyComponent={isLoading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 60 }} />
        ) : (
          <View style={[styles.empty, { borderColor: colors.border }]}>
            <Feather name="truck" size={38} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد موردون بعد</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>أضف أول مورد لتربط فواتير المشاريع بحسابه.</Text>
          </View>
        )}
      />

      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>{editing ? 'تعديل المورد' : 'إضافة مورد جديد'}</Text>
              <Pressable onPress={() => setModalVisible(false)}><Feather name="x" size={23} color={colors.foreground} /></Pressable>
            </View>
            <Field label="اسم المورد *" value={name} onChangeText={setName} placeholder="مثال: مؤسسة الأمان" colors={colors} />
            <Field label="رقم الهاتف" value={phone} onChangeText={setPhone} placeholder="079xxxxxxx" keyboardType="phone-pad" colors={colors} />
            <Field label="البريد الإلكتروني" value={email} onChangeText={setEmail} placeholder="اختياري" keyboardType="email-address" colors={colors} />
            <Field label="ملاحظات" value={notes} onChangeText={setNotes} placeholder="اختياري" multiline colors={colors} />
            {editing && (
              <View style={styles.switchRow}>
                <Text style={[styles.label, { color: colors.foreground, marginBottom: 0 }]}>المورد نشط</Text>
                <Switch value={active} onValueChange={setActive} trackColor={{ false: colors.border, true: colors.primary }} />
              </View>
            )}
            {error && <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text>}
            <Pressable style={[styles.saveBtn, { backgroundColor: createMutation.isPending || updateMutation.isPending ? colors.muted : colors.primary }]} onPress={save} disabled={createMutation.isPending || updateMutation.isPending}>
              {createMutation.isPending || updateMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.saveBtnText, { color: colors.primaryForeground }]}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType, multiline, colors }: any) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        keyboardType={keyboardType}
        multiline={multiline}
        textAlign="right"
        style={[styles.input, multiline && { height: 76, textAlignVertical: 'top' }, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
      />
    </View>
  );
}

function formatJOD(amount: number) {
  return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16, paddingBottom: 32 },
  addBtn: { height: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginBottom: 14, shadowOpacity: 0.16, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
  addBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  card: { borderWidth: 1, borderRadius: 15, padding: 14, marginBottom: 10, flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  name: { fontFamily: 'Cairo_700Bold', fontSize: 16, flex: 1, textAlign: 'right' },
  status: { fontFamily: 'Cairo_600SemiBold', fontSize: 10, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  meta: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 3 },
  invoiceNotice: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right', marginTop: 4 },
  actionSummary: { minHeight: 54, borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 12 },
  actionSummaryText: { fontFamily: 'Cairo_700Bold', fontSize: 13, flex: 1, textAlign: 'right' },
  amountRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 7 },
  amount: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  actions: { gap: 6 },
  iconBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 16, padding: 30, alignItems: 'center', marginTop: 36 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17, marginTop: 10 },
  emptyText: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', marginTop: 5 },
  overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' },
  modal: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 28 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 19 },
  field: { marginBottom: 13 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 6, textAlign: 'right' },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right', marginTop: 4 },
  saveBtn: { minHeight: 49, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  saveBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});