import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, FlatList, Pressable, ActivityIndicator, Alert, Modal, TextInput, RefreshControl } from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useListUsers,
  useGetSupervisorReport,
  useGetCraftsmanReport,
  useListCraftsmen,
  useCreateCraftsman,
  useUpdateCraftsman,
  useDeleteCraftsman,
  useCreatePayment,
  useUpdatePayment,
  useDeletePayment,
  getGetCraftsmanReportQueryKey,
  Craftsman,
  User,
} from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useQueryClient } from '@tanstack/react-query';
import { getListCraftsmenQueryKey } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

const formatJOD = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

// ─── بطاقة ملخص مشرف (طوبار / صب) ──────────────────────────────────
function SupervisorCard({ user, type, colors }: { user: User; type: 'formwork' | 'pour'; colors: any }) {
  const router = useRouter();
  const { data: report, isLoading } = useGetSupervisorReport({ userId: user.id });

  const accent = type === 'formwork' ? '#3B82F6' : '#8B5CF6';

  return (
    <Pressable
      style={[sc.container, { backgroundColor: colors.card, borderColor: colors.border }]}
      onPress={() => router.push(`/(manager)/supervisor-detail?userId=${user.id}&type=${type}&name=${encodeURIComponent(user.name)}`)}
    >
      <View style={sc.header}>
        <View style={[sc.avatar, { backgroundColor: accent + '1A' }]}>
          <Feather name={type === 'formwork' ? 'layers' : 'droplet'} size={20} color={accent} />
        </View>
        <Text style={[sc.name, { color: colors.foreground }]}>{user.name}</Text>
        <Text style={[sc.accountHint, { color: accent }]}>فتح الحساب</Text>
        <Feather name="chevron-left" size={16} color={colors.mutedForeground} />
      </View>

      {isLoading ? (
        <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 10 }} />
      ) : (
        <View style={sc.statsRow}>
          <View style={sc.stat}>
            <Text style={[sc.statLabel, { color: colors.mutedForeground }]}>المجموع</Text>
            <Text style={[sc.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalWork ?? 0)}</Text>
          </View>
          <View style={[sc.divider, { backgroundColor: colors.border }]} />
          <View style={sc.stat}>
            <Text style={[sc.statLabel, { color: colors.mutedForeground }]}>المدفوع</Text>
            <Text style={[sc.statValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid ?? 0)}</Text>
          </View>
          <View style={[sc.divider, { backgroundColor: colors.border }]} />
          <View style={sc.stat}>
            <Text style={[sc.statLabel, { color: colors.mutedForeground }]}>المتبقي</Text>
            <Text style={[sc.statValue, { color: (report?.remaining ?? 0) > 0 ? '#EF4444' : colors.mutedForeground }]}>
              {formatJOD(report?.remaining ?? 0)}
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

const sc = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  header:    { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  avatar:    { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  name:      { fontFamily: 'Cairo_700Bold', fontSize: 16, flex: 1 },
  statsRow:  { flexDirection: 'row', alignItems: 'center' },
  stat:      { flex: 1, alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 11, marginBottom: 4, textAlign: 'center' },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  accountHint: { fontFamily: 'Cairo_600SemiBold', fontSize: 11, marginLeft: 4 },
  divider:   { width: 1, height: 36 },
});

// ─── بطاقة صنايعي آخر ────────────────────────────────────────────────
function OtherCraftsmanCard({ craftsman, colors, onEdit, onDelete }: { craftsman: Craftsman; colors: any; onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const [payModalVisible, setPayModalVisible] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState<string | null>(null);

  // Edit payment state
  const [editPayId, setEditPayId]           = useState<number | null>(null);
  const [editPayAmount, setEditPayAmount]   = useState('');
  const [editPayNotes, setEditPayNotes]     = useState('');
  const [editPayError, setEditPayError]     = useState<string | null>(null);

  const queryClient = useQueryClient();
  const createPaymentMutation = useCreatePayment();
  const updatePaymentMutation = useUpdatePayment();
  const deletePaymentMutation = useDeletePayment();

  const queryKey = getGetCraftsmanReportQueryKey(craftsman.id);
  const { data: report, isLoading } = useGetCraftsmanReport(craftsman.id, undefined, {
    query: { enabled: open, queryKey },
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const handlePay = () => {
    setPayError(null);
    const amt = parseFloat(payAmount);
    if (!payAmount || isNaN(amt) || amt <= 0) { setPayError('الرجاء إدخال مبلغ صحيح'); return; }
    createPaymentMutation.mutate(
      { data: { amount: amt, date: format(new Date(), 'yyyy-MM-dd'), craftsmanId: craftsman.id, notes: payNotes.trim() || undefined } },
      {
        onSuccess: () => { setPayModalVisible(false); setPayAmount(''); setPayNotes(''); refresh(); },
        onError: (e: any) => setPayError(e?.message || 'فشل تسجيل الدفعة'),
      }
    );
  };

  const openEditPay = (p: { id: number; amount: number; notes?: string | null }) => {
    setEditPayId(p.id);
    setEditPayAmount(p.amount.toString());
    setEditPayNotes(p.notes ?? '');
    setEditPayError(null);
  };

  const handleSaveEditPay = () => {
    if (editPayId === null) return;
    setEditPayError(null);
    const amt = parseFloat(editPayAmount);
    if (isNaN(amt) || amt <= 0) { setEditPayError('الرجاء إدخال مبلغ صحيح'); return; }
    updatePaymentMutation.mutate(
      { id: editPayId, data: { amount: amt, notes: editPayNotes.trim() || undefined } },
      {
        onSuccess: () => { setEditPayId(null); refresh(); },
        onError: (e: any) => setEditPayError(e?.message || 'فشل التعديل'),
      }
    );
  };

  const handleDeletePay = (p: { id: number; amount: number }) => {
    Alert.alert('حذف الدفعة', `هل تريد حذف دفعة بقيمة ${formatJOD(p.amount)}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () => deletePaymentMutation.mutate({ id: p.id }, { onSuccess: refresh }),
      },
    ]);
  };

  return (
    <View style={[oc.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Pressable style={oc.header} onPress={() => setOpen(v => !v)}>
        <View style={{ flex: 1 }}>
          <Text style={[oc.name, { color: colors.foreground }]}>{craftsman.name}</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <Text style={[oc.badge, { backgroundColor: colors.secondary, color: colors.secondaryForeground }]}>{craftsman.category}</Text>
            {craftsman.defaultDailyWage != null && (
              <Text style={[oc.wage, { color: colors.mutedForeground }]}>{craftsman.defaultDailyWage} د.أ/يوم</Text>
            )}
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Pressable style={[oc.iconBtn, { backgroundColor: '#10B981' + '1A' }]}
            onPress={e => { e.stopPropagation?.(); setPayModalVisible(true); }}>
            <Feather name="dollar-sign" size={14} color="#10B981" />
          </Pressable>
          <Pressable style={[oc.iconBtn, { backgroundColor: colors.accent + '1A' }]} onPress={onEdit}>
            <Feather name="edit-2" size={14} color={colors.accent} />
          </Pressable>
          <Pressable style={[oc.iconBtn, { backgroundColor: colors.destructive + '1A' }]} onPress={onDelete}>
            <Feather name="trash-2" size={14} color={colors.destructive} />
          </Pressable>
          <Feather name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
        </View>
      </Pressable>

      {open && (
        <View style={[oc.details, { borderTopColor: colors.border }]}>
          {isLoading ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <>
              <View style={sc.statsRow}>
                <View style={sc.stat}>
                  <Text style={[sc.statLabel, { color: colors.mutedForeground }]}>المستحق</Text>
                  <Text style={[sc.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalEarned ?? 0)}</Text>
                </View>
                <View style={[sc.divider, { backgroundColor: colors.border }]} />
                <View style={sc.stat}>
                  <Text style={[sc.statLabel, { color: colors.mutedForeground }]}>المدفوع</Text>
                  <Text style={[sc.statValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid ?? 0)}</Text>
                </View>
                <View style={[sc.divider, { backgroundColor: colors.border }]} />
                <View style={sc.stat}>
                  <Text style={[sc.statLabel, { color: colors.mutedForeground }]}>المتبقي</Text>
                  <Text style={[sc.statValue, { color: (report?.remaining ?? 0) > 0 ? '#EF4444' : colors.mutedForeground }]}>
                    {formatJOD(report?.remaining ?? 0)}
                  </Text>
                </View>
              </View>

              {/* Project costs linked to this craftsman */}
              {(report?.costs?.length ?? 0) > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 13, color: colors.foreground, marginBottom: 8 }}>المستحقات من المشاريع</Text>
                  {report!.costs.map(c => (
                    <View key={c.id} style={[oc.payRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 13, color: colors.foreground }}>{formatJOD(c.amount)}</Text>
                        <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: colors.mutedForeground }}>{c.projectName}</Text>
                      </View>
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                        {format(new Date(c.date), 'dd MMM yyyy', { locale: ar })}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Direct payments — with edit & delete */}
              {(report?.payments?.length ?? 0) > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 13, color: colors.foreground, marginBottom: 8 }}>الدفعات</Text>
                  {report!.payments.map(p => (
                    <View key={p.id} style={[oc.payRow, { borderColor: colors.border, backgroundColor: colors.background }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 13, color: '#10B981' }}>{formatJOD(p.amount)}</Text>
                        {p.notes && <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: colors.mutedForeground }}>{p.notes}</Text>}
                      </View>
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground, marginLeft: 8 }}>
                        {format(new Date(p.date), 'dd MMM yyyy', { locale: ar })}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6, marginLeft: 8 }}>
                        <Pressable style={[oc.iconBtn, { backgroundColor: colors.accent + '1A' }]} onPress={() => openEditPay(p)} hitSlop={4}>
                          <Feather name="edit-2" size={12} color={colors.accent} />
                        </Pressable>
                        <Pressable style={[oc.iconBtn, { backgroundColor: colors.destructive + '1A' }]} onPress={() => handleDeletePay(p)} hitSlop={4}>
                          <Feather name="trash-2" size={12} color={colors.destructive} />
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}
        </View>
      )}

      {/* ── Pay Modal ── */}
      <Modal visible={payModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setPayModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={s.modalHeader}>
            <Text style={[s.modalTitle, { color: colors.foreground }]}>تسجيل دفعة — {craftsman.name}</Text>
            <Pressable onPress={() => setPayModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>
          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={payAmount} onChangeText={setPayAmount} placeholder="مثال: 150"
              placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" textAlign="right" />
          </View>
          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border, height: 80 }]}
              value={payNotes} onChangeText={setPayNotes} placeholder="اختياري"
              placeholderTextColor={colors.mutedForeground} multiline textAlign="right" />
          </View>
          {payError && <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 14, color: colors.destructive, marginBottom: 12 }}>{payError}</Text>}
          <Pressable style={[s.saveBtn, { backgroundColor: createPaymentMutation.isPending ? colors.muted : '#10B981' }]}
            onPress={handlePay} disabled={createPaymentMutation.isPending}>
            {createPaymentMutation.isPending ? <ActivityIndicator color="#fff" />
              : <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 16, color: '#fff' }}>تسجيل الدفعة</Text>}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>

      {/* ── Edit Payment Modal ── */}
      <Modal visible={editPayId !== null} animationType="fade" transparent onRequestClose={() => setEditPayId(null)}>
        <View style={s.editOverlay}>
          <View style={[s.editModal, { backgroundColor: colors.card }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text style={[{ fontFamily: 'Cairo_700Bold', fontSize: 17 }, { color: colors.foreground }]}>تعديل الدفعة</Text>
              <Pressable onPress={() => setEditPayId(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <View style={s.inputGroup}>
              <Text style={[s.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
              <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={editPayAmount} onChangeText={setEditPayAmount} keyboardType="decimal-pad" textAlign="right" />
            </View>
            <View style={s.inputGroup}>
              <Text style={[s.label, { color: colors.foreground }]}>ملاحظات</Text>
              <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border, height: 72 }]}
                value={editPayNotes} onChangeText={setEditPayNotes} multiline textAlign="right"
                placeholder="اختياري" placeholderTextColor={colors.mutedForeground} />
            </View>
            {editPayError && <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.destructive, marginBottom: 10 }}>{editPayError}</Text>}
            <Pressable style={[s.saveBtn, { backgroundColor: updatePaymentMutation.isPending ? colors.muted : colors.primary }]}
              onPress={handleSaveEditPay} disabled={updatePaymentMutation.isPending}>
              {updatePaymentMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 16, color: colors.primaryForeground }}>حفظ التعديل</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const oc = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 14, marginBottom: 10, overflow: 'hidden' },
  header:    { flexDirection: 'row', alignItems: 'center', padding: 14 },
  name:      { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  badge:     { fontFamily: 'Cairo_600SemiBold', fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  wage:      { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  iconBtn:   { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  details:   { padding: 14, borderTopWidth: StyleSheet.hairlineWidth },
  payRow:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 6 },
});

// ─── الشاشة الرئيسية ─────────────────────────────────────────────────
const CATEGORIES = ['طوبار', 'صب', 'بليط', 'دهان', 'نجار', 'أخرى'];

export default function CraftsmenScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();

  const { data: users,     isLoading: loadingUsers,     refetch: refetchUsers,     isRefetching: refUsers }    = useListUsers();
  const { data: craftsmen, isLoading: loadingCraftsmen, refetch: refetchCraftsmen, isRefetching: refCraftsmen } = useListCraftsmen();
  const createMutation = useCreateCraftsman();
  const updateMutation = useUpdateCraftsman();
  const deleteMutation = useDeleteCraftsman();

  const [activeTab, setActiveTab] = useState<'formwork' | 'pour' | 'other'>('formwork');
  const [isEditModalVisible, setIsEditModalVisible] = useState(false);
  const [editingCraftsman, setEditingCraftsman] = useState<Craftsman | null>(null);
  const [name, setName]             = useState('');
  const [category, setCategory]     = useState('بليط');
  const [phone, setPhone]           = useState('');
  const [defaultWage, setDefaultWage] = useState('');
  const [error, setError]           = useState<string | null>(null);

  const formworkSupervisors = useMemo(() => (users ?? []).filter(u => u.role === 'formwork_supervisor' && u.active), [users]);
  const pourSupervisors     = useMemo(() => (users ?? []).filter(u => u.role === 'pour_supervisor'    && u.active), [users]);
  const otherCraftsmen      = useMemo(() => (craftsmen ?? []).filter(c => c.category !== 'طوبار' && c.category !== 'صب'), [craftsmen]);

  const isLoading   = loadingUsers || loadingCraftsmen;
  const isRefreshing = refUsers || refCraftsmen;
  const handleRefresh = () => { refetchUsers(); refetchCraftsmen(); };

  const resetForm = () => { setEditingCraftsman(null); setName(''); setCategory('بليط'); setPhone(''); setDefaultWage(''); setError(null); };
  const openAdd  = () => { resetForm(); setIsEditModalVisible(true); };
  const openEdit = (c: Craftsman) => {
    setEditingCraftsman(c);
    setName(c.name); setCategory(c.category);
    setPhone(c.phone || '');
    setDefaultWage(c.defaultDailyWage != null ? String(c.defaultDailyWage) : '');
    setError(null);
    setIsEditModalVisible(true);
  };

  const handleDelete = (c: Craftsman) => {
    Alert.alert('حذف الصنايعي', `هل أنت متأكد من حذف ${c.name}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () => deleteMutation.mutate({ id: c.id }, {
          onSuccess: () => queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() }),
          onError: () => Alert.alert('خطأ', 'لا يمكن حذف صنايعي له حركات مسجلة.'),
        }),
      },
    ]);
  };

  const handleSave = () => {
    setError(null);
    if (!name.trim()) { setError('الرجاء إدخال الاسم'); return; }
    const wageNum = defaultWage ? parseFloat(defaultWage) : undefined;
    if (defaultWage && isNaN(wageNum as number)) { setError('يومية غير صحيحة'); return; }

    const payload = { name: name.trim(), category, phone: phone.trim() || undefined, defaultDailyWage: wageNum };
    const opts = {
      onSuccess: () => { setIsEditModalVisible(false); queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() }); },
      onError: (err: any) => setError(err?.message || 'فشل الحفظ'),
    };
    editingCraftsman
      ? updateMutation.mutate({ id: editingCraftsman.id, data: payload }, opts)
      : createMutation.mutate({ data: payload }, opts);
  };

  if (isLoading) {
    return <View style={[s.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  const TABS = [
    { id: 'formwork', label: 'مسؤول الطوبار', icon: 'layers',    color: '#3B82F6' },
    { id: 'pour',     label: 'مسؤول الصب',    icon: 'droplet',   color: '#8B5CF6' },
    { id: 'other',    label: 'الصنايعية الآخرين', icon: 'tool',  color: '#F59E0B' },
  ] as const;

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      {/* Tabs */}
      <View style={[s.tabBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        {TABS.map(tab => (
          <Pressable
            key={tab.id}
            style={[s.tabBtn, activeTab === tab.id && { borderBottomColor: tab.color, borderBottomWidth: 2 }]}
            onPress={() => setActiveTab(tab.id)}
          >
            <Feather name={tab.icon as any} size={15} color={activeTab === tab.id ? tab.color : colors.mutedForeground} />
            <Text style={[s.tabText, { color: activeTab === tab.id ? tab.color : colors.mutedForeground }]}>{tab.label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />}
      >
        {/* ── Tab: مسؤول الطوبار ── */}
        {activeTab === 'formwork' && (
          formworkSupervisors.length === 0
            ? <View style={[s.empty, { borderColor: colors.border }]}><Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد مسؤولو طوبار</Text></View>
            : formworkSupervisors.map(u => <SupervisorCard key={u.id} user={u} type="formwork" colors={colors} />)
        )}

        {/* ── Tab: مسؤول الصب ── */}
        {activeTab === 'pour' && (
          pourSupervisors.length === 0
            ? <View style={[s.empty, { borderColor: colors.border }]}><Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد مسؤولو صب</Text></View>
            : pourSupervisors.map(u => <SupervisorCard key={u.id} user={u} type="pour" colors={colors} />)
        )}

        {/* ── Tab: الصنايعية الآخرين ── */}
        {activeTab === 'other' && (
          <>
            <Pressable style={[s.addBtn, { borderColor: '#F59E0B', backgroundColor: '#F59E0B' + '1A' }]} onPress={openAdd}>
              <Feather name="plus-circle" size={18} color="#F59E0B" />
              <Text style={[s.addBtnText, { color: '#F59E0B' }]}>إضافة صنايعي</Text>
            </Pressable>
            {otherCraftsmen.length === 0
              ? <View style={[s.empty, { borderColor: colors.border }]}><Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد صنايعية آخرون</Text></View>
              : otherCraftsmen.map(c => (
                <OtherCraftsmanCard
                  key={c.id} craftsman={c} colors={colors}
                  onEdit={() => openEdit(c)}
                  onDelete={() => handleDelete(c)}
                />
              ))}
          </>
        )}
      </ScrollView>

      {/* ── Edit / Add Modal ── */}
      <Modal visible={isEditModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsEditModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={s.modalHeader}>
            <Text style={[s.modalTitle, { color: colors.foreground }]}>
              {editingCraftsman ? 'تعديل بيانات الصنايعي' : 'إضافة صنايعي جديد'}
            </Text>
            <Pressable onPress={() => setIsEditModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>الاسم *</Text>
            <TextInput style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={name} onChangeText={setName} placeholder="مثال: أبو محمد" placeholderTextColor={colors.mutedForeground} textAlign="right" />
          </View>

          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>التصنيف *</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CATEGORIES.filter(c => c !== 'طوبار' && c !== 'صب').map(cat => (
                <Pressable key={cat}
                  style={[s.chip, { backgroundColor: category === cat ? colors.primary : colors.card, borderColor: category === cat ? colors.primary : colors.border }]}
                  onPress={() => setCategory(cat)}>
                  <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 14, color: category === cat ? colors.primaryForeground : colors.foreground }}>{cat}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>اليومية الافتراضية (د.أ)</Text>
            <TextInput style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={defaultWage} onChangeText={setDefaultWage} placeholder="مثال: 25" placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad" textAlign="right" />
          </View>

          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>رقم الهاتف</Text>
            <TextInput style={[s.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={phone} onChangeText={setPhone} placeholder="079xxxxxxx" placeholderTextColor={colors.mutedForeground}
              keyboardType="phone-pad" textAlign="right" />
          </View>

          {error && <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 14, color: colors.destructive, marginBottom: 12 }}>{error}</Text>}

          <Pressable
            style={[s.saveBtn, { backgroundColor: createMutation.isPending || updateMutation.isPending ? colors.muted : colors.primary }]}
            onPress={handleSave} disabled={createMutation.isPending || updateMutation.isPending}>
            {createMutation.isPending || updateMutation.isPending
              ? <ActivityIndicator color={colors.primaryForeground} />
              : <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 16, color: colors.primaryForeground }}>حفظ</Text>}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  center:    { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  tabBar:    { flexDirection: 'row', borderBottomWidth: 1 },
  tabBtn:    { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 13 },
  tabText:   { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  empty:     { borderWidth: 1, borderStyle: 'dashed', borderRadius: 16, padding: 32, alignItems: 'center' },
  addBtn:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 14 },
  addBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle:  { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup:  { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  chip:  { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  saveBtn: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  // Edit payment modal
  editOverlay: { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  editModal:   { width: '100%', maxWidth: 420, borderRadius: 16, padding: 20 },
});
