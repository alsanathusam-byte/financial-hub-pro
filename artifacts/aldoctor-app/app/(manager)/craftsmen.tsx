import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Alert, Modal, TextInput, RefreshControl } from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useListUsers,
  useGetSupervisorReport,
  useListCraftsmen,
  useCreateCraftsman,
  useUpdateCraftsman,
  useDeleteCraftsman,
  Craftsman,
  User,
} from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useQueryClient } from '@tanstack/react-query';
import { getListCraftsmenQueryKey } from '@workspace/api-client-react';

// ─── بطاقة ملخص مسؤول الطوبار ─────────────────────────────────────
function SupervisorSummaryCard({ user, colors }: { user: User; colors: any }) {
  const { data: report, isLoading } = useGetSupervisorReport({ userId: user.id });

  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  return (
    <View style={[card.container, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={card.header}>
        <View style={[card.avatar, { backgroundColor: '#3B82F6' + '1A' }]}>
          <Feather name="layers" size={20} color="#3B82F6" />
        </View>
        <Text style={[card.name, { color: colors.foreground }]}>{user.name}</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 12 }} />
      ) : (
        <View style={card.statsRow}>
          <View style={card.stat}>
            <Text style={[card.statLabel, { color: colors.mutedForeground }]}>المجموع الكلي</Text>
            <Text style={[card.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalWork ?? 0)}</Text>
          </View>
          <View style={[card.divider, { backgroundColor: colors.border }]} />
          <View style={card.stat}>
            <Text style={[card.statLabel, { color: colors.mutedForeground }]}>المدفوع</Text>
            <Text style={[card.statValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid ?? 0)}</Text>
          </View>
          <View style={[card.divider, { backgroundColor: colors.border }]} />
          <View style={card.stat}>
            <Text style={[card.statLabel, { color: colors.mutedForeground }]}>المتبقي</Text>
            <Text style={[card.statValue, { color: (report?.remaining ?? 0) > 0 ? '#EF4444' : colors.mutedForeground }]}>
              {formatJOD(report?.remaining ?? 0)}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

// ─── الشاشة الرئيسية ────────────────────────────────────────────────
export default function CraftsmenScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();

  const { data: users, isLoading: isLoadingUsers, refetch: refetchUsers, isRefetching } = useListUsers();
  const { data: craftsmen, isLoading: isLoadingCraftsmen, refetch: refetchCraftsmen } = useListCraftsmen();
  const createMutation = useCreateCraftsman();
  const updateMutation = useUpdateCraftsman();
  const deleteMutation = useDeleteCraftsman();

  const [isEditModalVisible, setIsEditModalVisible] = useState(false);
  const [editingCraftsman, setEditingCraftsman] = useState<Craftsman | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('طوبار');
  const [phone, setPhone] = useState('');
  const [defaultWage, setDefaultWage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showCraftsmenList, setShowCraftsmenList] = useState(false);

  const categories = ['طوبار', 'صب', 'أخرى'];

  const formworkSupervisors = users?.filter(u => u.role === 'formwork_supervisor' && u.active) ?? [];

  const resetForm = () => {
    setEditingCraftsman(null);
    setName('');
    setCategory('طوبار');
    setPhone('');
    setDefaultWage('');
    setError(null);
  };

  const openAddModal = () => { resetForm(); setIsEditModalVisible(true); };

  const openEditModal = (c: Craftsman) => {
    setEditingCraftsman(c);
    setName(c.name);
    setCategory(c.category);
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

  const isLoading = isLoadingUsers || isLoadingCraftsmen;

  if (isLoading) {
    return <View style={[s.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 96 }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { refetchUsers(); refetchCraftsmen(); }} colors={[colors.primary]} />}
      >
        {/* ── ملخص مسؤولي الطوبار ── */}
        {formworkSupervisors.length > 0 ? (
          <>
            <Text style={[s.sectionTitle, { color: colors.foreground }]}>ملخص مسؤولي الطوبار</Text>
            {formworkSupervisors.map(u => (
              <SupervisorSummaryCard key={u.id} user={u} colors={colors} />
            ))}
          </>
        ) : (
          <View style={[s.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="users" size={36} color={colors.mutedForeground} style={{ marginBottom: 10 }} />
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد مسؤولو طوبار</Text>
          </View>
        )}

        {/* ── قائمة الصنايعية (قابلة للإخفاء) ── */}
        <Pressable
          style={[s.toggleBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          onPress={() => setShowCraftsmenList(v => !v)}
        >
          <Feather name="tool" size={16} color={colors.primary} />
          <Text style={[s.toggleBtnText, { color: colors.primary }]}>إدارة الصنايعية ({craftsmen?.length ?? 0})</Text>
          <Feather name={showCraftsmenList ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedForeground} />
        </Pressable>

        {showCraftsmenList && (craftsmen ?? []).map(item => (
          <Pressable
            key={item.id}
            style={[s.craftsmanCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => openEditModal(item)}
          >
            <View style={{ flex: 1 }}>
              <Text style={[s.craftsmanName, { color: colors.foreground }]}>{item.name}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <Text style={[s.badge, { backgroundColor: colors.secondary, color: colors.secondaryForeground }]}>{item.category}</Text>
                {item.defaultDailyWage != null && (
                  <Text style={[s.wage, { color: colors.mutedForeground }]}>{item.defaultDailyWage} د.أ/يوم</Text>
                )}
              </View>
            </View>
            <Pressable style={[s.deleteBtn, { backgroundColor: colors.destructive + '1A' }]} onPress={() => handleDelete(item)}>
              <Feather name="trash-2" size={15} color={colors.destructive} />
            </Pressable>
          </Pressable>
        ))}
      </ScrollView>

      {/* ── زر إضافة صنايعي ── */}
      <Pressable style={[s.fab, { backgroundColor: colors.primary }]} onPress={openAddModal}>
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>

      {/* ── Modal تعديل / إضافة ── */}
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
              {categories.map(cat => (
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

          {error && <Text style={[{ fontFamily: 'Cairo_400Regular', fontSize: 14, color: colors.destructive, marginBottom: 12 }]}>{error}</Text>}

          <Pressable
            style={[s.saveBtn, { backgroundColor: createMutation.isPending || updateMutation.isPending ? colors.muted : colors.primary }]}
            onPress={handleSave}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {createMutation.isPending || updateMutation.isPending
              ? <ActivityIndicator color={colors.primaryForeground} />
              : <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 16, color: colors.primaryForeground }}>حفظ</Text>}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </View>
  );
}

const card = StyleSheet.create({
  container: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 14 },
  header:    { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  avatar:    { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  name:      { fontFamily: 'Cairo_700Bold', fontSize: 16, flex: 1 },
  statsRow:  { flexDirection: 'row', alignItems: 'center' },
  stat:      { flex: 1, alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 11, marginBottom: 4, textAlign: 'center' },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  divider:   { width: 1, height: 36 },
});

const s = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 14 },
  emptyCard: { borderWidth: 1, borderRadius: 16, padding: 32, alignItems: 'center', marginBottom: 16, borderStyle: 'dashed' },
  toggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12 },
  toggleBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1 },
  craftsmanCard: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  craftsmanName: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  badge: { fontFamily: 'Cairo_600SemiBold', fontSize: 11, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  wage:  { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  deleteBtn: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  fab: { position: 'absolute', bottom: 24, right: 24, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle:  { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup:  { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  chip:  { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  saveBtn: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
});
