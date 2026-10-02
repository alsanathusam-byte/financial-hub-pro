import React, { useState } from 'react';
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
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Craftsman,
  getListCraftsmenQueryKey,
  useCreateCraftsman,
  useDeleteCraftsman,
  useListCraftsmen,
  useUpdateCraftsman,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useColors } from '@/hooks/useColors';

const POUR_WORKER_CATEGORY = 'صب';

export default function PourWorkersScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const { data: craftsmen, isLoading, refetch, isRefetching } = useListCraftsmen();
  const createMutation = useCreateCraftsman();
  const updateMutation = useUpdateCraftsman();
  const deleteMutation = useDeleteCraftsman();
  const workers = (craftsmen ?? []).filter(
    (craftsman) => craftsman.category === POUR_WORKER_CATEGORY && craftsman.active,
  );

  const [modalVisible, setModalVisible] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Craftsman | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [dailyWage, setDailyWage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() });

  const openAdd = () => {
    setEditingWorker(null);
    setName('');
    setPhone('');
    setDailyWage('');
    setError(null);
    setModalVisible(true);
  };

  const openEdit = (worker: Craftsman) => {
    setEditingWorker(worker);
    setName(worker.name);
    setPhone(worker.phone ?? '');
    setDailyWage(worker.defaultDailyWage == null ? '' : String(worker.defaultDailyWage));
    setError(null);
    setModalVisible(true);
  };

  const saveWorker = () => {
    setError(null);
    if (!name.trim()) {
      setError('الرجاء إدخال اسم العامل');
      return;
    }
    const wage = dailyWage ? Number(dailyWage) : undefined;
    if (dailyWage && (!Number.isFinite(wage) || wage! < 0)) {
      setError('الرجاء إدخال يومية صحيحة');
      return;
    }

    const data = {
      name: name.trim(),
      category: POUR_WORKER_CATEGORY,
      phone: phone.trim() || undefined,
      defaultDailyWage: wage,
    };
    const options = {
      onSuccess: () => {
        setModalVisible(false);
        invalidate();
      },
      onError: (mutationError: Error) => setError(mutationError.message || 'فشل حفظ العامل'),
    };

    if (editingWorker) {
      updateMutation.mutate({ id: editingWorker.id, data }, options);
    } else {
      createMutation.mutate({ data }, options);
    }
  };

  const confirmDelete = (worker: Craftsman) => {
    Alert.alert('حذف العامل', `هل تريد حذف ${worker.name} من قائمة عمال الصب؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () =>
          deleteMutation.mutate(
            { id: worker.id },
            {
              onSuccess: () => invalidate(),
              onError: () => Alert.alert('خطأ', 'تعذر حذف العامل'),
            },
          ),
      },
    ]);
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
        keyExtractor={(worker) => String(worker.id)}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        renderItem={({ item }) => (
          <Pressable
            style={[styles.workerCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => openEdit(item)}
            testID={`pour-worker-card-${item.id}`}
          >
            <View style={[styles.avatar, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="user" size={20} color={colors.primary} />
            </View>
            <View style={styles.workerInfo}>
              <Text style={[styles.workerName, { color: colors.foreground }]}>{item.name}</Text>
              <Text style={[styles.workerWage, { color: colors.mutedForeground }]}>
                {item.defaultDailyWage == null
                  ? 'اليومية غير محددة'
                  : `اليومية الافتراضية: ${item.defaultDailyWage} د.أ`}
              </Text>
            </View>
            <Pressable
              onPress={() => openEdit(item)}
              hitSlop={8}
              accessibilityLabel={`تعديل ${item.name}`}
              style={styles.iconButton}
            >
              <Feather name="edit-2" size={17} color={colors.primary} />
            </Pressable>
            <Pressable
              onPress={() => confirmDelete(item)}
              hitSlop={8}
              accessibilityLabel={`حذف ${item.name}`}
              style={styles.iconButton}
            >
              <Feather name="trash-2" size={17} color={colors.destructive} />
            </Pressable>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="users" size={42} color={colors.mutedForeground} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد عمال صب</Text>
            <Text style={[styles.emptyDescription, { color: colors.mutedForeground }]}>
              أضف العمال لتتمكن من تسجيل أجرة كل عامل عند إدخال الصبة.
            </Text>
          </View>
        }
      />

      <Pressable
        testID="add-pour-worker"
        accessibilityLabel="إضافة عامل صب"
        style={[styles.fab, { backgroundColor: colors.primary }]}
        onPress={openAdd}
      >
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>

      <Modal
        visible={modalVisible}
        animationType="slide"
        presentationStyle="formSheet"
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAwareScrollViewCompat
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={{ padding: 16 }}
          bottomOffset={20}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {editingWorker ? 'تعديل بيانات عامل الصب' : 'إضافة عامل صب'}
            </Text>
            <Pressable onPress={() => setModalVisible(false)} accessibilityLabel="إغلاق">
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اسم العامل *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={name}
              onChangeText={setName}
              placeholder="مثال: محمد أحمد"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
              testID="pour-worker-name"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اليومية الافتراضية (د.أ)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={dailyWage}
              onChangeText={setDailyWage}
              placeholder="مثال: 25"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
              testID="pour-worker-default-wage"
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
            style={[
              styles.saveButton,
              {
                backgroundColor:
                  createMutation.isPending || updateMutation.isPending ? colors.muted : colors.primary,
              },
            ]}
            onPress={saveWorker}
            disabled={createMutation.isPending || updateMutation.isPending}
            testID="save-pour-worker"
          >
            {createMutation.isPending || updateMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.saveButtonText, { color: colors.primaryForeground }]}>حفظ</Text>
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
  listContent: { padding: 16, paddingBottom: 100, flexGrow: 1 },
  workerCard: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 14, padding: 13, marginBottom: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  workerInfo: { flex: 1 },
  workerName: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'left' },
  workerWage: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 3, textAlign: 'left' },
  iconButton: { width: 32, height: 36, justifyContent: 'center', alignItems: 'center' },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginTop: 14 },
  emptyDescription: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 21 },
  fab: { position: 'absolute', bottom: 24, right: 24, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', elevation: 4 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16 },
  saveButton: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  saveButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});