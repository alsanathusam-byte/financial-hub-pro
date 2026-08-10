import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, Alert, Modal, TextInput } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListCraftsmen, useCreateCraftsman, useUpdateCraftsman, useDeleteCraftsman, Craftsman } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useQueryClient } from '@tanstack/react-query';
import { getListCraftsmenQueryKey } from '@workspace/api-client-react';

const WORKER_CATEGORY = 'طوبار';

export default function FormworkWorkersScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();

  const { data: craftsmen, isLoading, refetch, isRefetching } = useListCraftsmen();
  const createMutation = useCreateCraftsman();
  const updateMutation = useUpdateCraftsman();
  const deleteMutation = useDeleteCraftsman();

  const workers = (craftsmen || []).filter((c) => c.category === WORKER_CATEGORY && c.active);

  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Craftsman | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [dailyWage, setDailyWage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() });

  const openAddModal = () => {
    setEditingWorker(null);
    setName('');
    setPhone('');
    setDailyWage('');
    setError(null);
    setIsModalVisible(true);
  };

  const openEditModal = (worker: Craftsman) => {
    setEditingWorker(worker);
    setName(worker.name);
    setPhone(worker.phone || '');
    setDailyWage(worker.defaultDailyWage != null ? String(worker.defaultDailyWage) : '');
    setError(null);
    setIsModalVisible(true);
  };

  const handleDelete = (worker: Craftsman) => {
    Alert.alert('حذف العامل', `هل أنت متأكد من حذف ${worker.name}؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => {
          deleteMutation.mutate(
            { id: worker.id },
            {
              onSuccess: () => invalidate(),
              onError: () => {
                // Worker has recorded entries: deactivate instead of hard delete
                updateMutation.mutate(
                  { id: worker.id, data: { active: false } },
                  {
                    onSuccess: () => invalidate(),
                    onError: () => Alert.alert('خطأ', 'تعذر حذف العامل'),
                  }
                );
              },
            }
          );
        },
      },
    ]);
  };

  const handleSave = () => {
    setError(null);
    if (!name.trim()) {
      setError('الرجاء إدخال اسم العامل');
      return;
    }
    const wageNum = dailyWage ? parseFloat(dailyWage) : undefined;
    if (dailyWage && (isNaN(wageNum as number) || (wageNum as number) < 0)) {
      setError('الرجاء إدخال يومية صحيحة');
      return;
    }

    const payload = {
      name: name.trim(),
      category: WORKER_CATEGORY,
      phone: phone.trim() || undefined,
      defaultDailyWage: wageNum,
    };

    const opts = {
      onSuccess: () => {
        setIsModalVisible(false);
        invalidate();
      },
      onError: (err: Error) => setError(err.message || 'فشل الحفظ'),
    };

    if (editingWorker) {
      updateMutation.mutate({ id: editingWorker.id, data: payload }, opts);
    } else {
      createMutation.mutate({ data: payload }, opts);
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={workers}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        renderItem={({ item }) => (
          <Pressable
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => openEditModal(item)}
          >
            <View style={[styles.avatar, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="user" size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
              <Text style={[styles.wage, { color: colors.mutedForeground }]}>
                {item.defaultDailyWage != null ? `اليومية: ${item.defaultDailyWage} د.أ` : 'اليومية غير محددة'}
              </Text>
            </View>
            <Pressable
              style={[styles.iconButton, { backgroundColor: colors.secondary }]}
              onPress={() => openEditModal(item)}
              hitSlop={4}
            >
              <Feather name="edit-2" size={16} color={colors.foreground} />
            </Pressable>
            <Pressable
              style={[styles.iconButton, { backgroundColor: colors.destructive + '1A' }]}
              onPress={() => handleDelete(item)}
              hitSlop={4}
            >
              <Feather name="trash-2" size={16} color={colors.destructive} />
            </Pressable>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="users" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد عمال</Text>
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, marginTop: 4 }}>
              اضغط زر الإضافة لتسجيل عامل جديد
            </Text>
          </View>
        }
      />

      <Pressable style={[styles.fab, { backgroundColor: colors.primary }]} onPress={openAddModal}>
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>

      <Modal visible={isModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {editingWorker ? 'تعديل بيانات العامل' : 'إضافة عامل جديد'}
            </Text>
            <Pressable onPress={() => setIsModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اسم العامل *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={name}
              onChangeText={setName}
              placeholder="مثال: أبو محمد"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اليومية (د.أ)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={dailyWage}
              onChangeText={setDailyWage}
              placeholder="مثال: 25"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>رقم الهاتف</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={phone}
              onChangeText={setPhone}
              placeholder="079xxxxxxx"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="phone-pad"
              textAlign="right"
            />
          </View>

          {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}

          <Pressable
            style={[styles.button, { backgroundColor: createMutation.isPending || updateMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
            onPress={handleSave}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {createMutation.isPending || updateMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text>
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
  listContent: { padding: 16, paddingBottom: 96 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  name: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'left' },
  wage: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'left', marginTop: 2 },
  iconButton: { width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  fab: { position: 'absolute', bottom: 24, right: 24, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  button: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16 },
});
