import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, Alert, Modal, TextInput } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListCraftsmen, useCreateCraftsman, useUpdateCraftsman, useDeleteCraftsman, Craftsman } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useQueryClient } from '@tanstack/react-query';
import { getListCraftsmenQueryKey } from '@workspace/api-client-react';

export default function CraftsmenScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  
  const { data: craftsmen, isLoading, refetch, isRefetching } = useListCraftsmen();
  const createMutation = useCreateCraftsman();
  const updateMutation = useUpdateCraftsman();
  // We use useUpdateCraftsman to deactivate instead of delete since we don't want to lose history
  // Actually, there's useDeleteCraftsman available, let's use it for deleting if needed, or active=false for soft delete
  const deleteMutation = useDeleteCraftsman();

  const [isModalVisible, setIsModalVisible] = useState(false);
  const [editingCraftsman, setEditingCraftsman] = useState<Craftsman | null>(null);
  
  const [name, setName] = useState('');
  const [category, setCategory] = useState('طوبار'); // Default
  const [phone, setPhone] = useState('');
  const [defaultWage, setDefaultWage] = useState('');
  const [error, setError] = useState<string | null>(null);

  const categories = ['طوبار', 'عامل', 'صب', 'أخرى'];

  const resetForm = () => {
    setEditingCraftsman(null);
    setName('');
    setCategory('طوبار');
    setPhone('');
    setDefaultWage('');
    setError(null);
  };

  const openAddModal = () => {
    resetForm();
    setIsModalVisible(true);
  };

  const openEditModal = (craftsman: Craftsman) => {
    setEditingCraftsman(craftsman);
    setName(craftsman.name);
    setCategory(craftsman.category);
    setPhone(craftsman.phone || '');
    setDefaultWage(craftsman.defaultDailyWage ? craftsman.defaultDailyWage.toString() : '');
    setError(null);
    setIsModalVisible(true);
  };

  const handleDelete = (craftsman: Craftsman) => {
    Alert.alert(
      "حذف الصنايعي",
      `هل أنت متأكد من حذف ${craftsman.name}؟ هذا الإجراء قد يفشل إذا كان لديه حركات مسجلة.`,
      [
        { text: "إلغاء", style: "cancel" },
        { 
          text: "حذف", 
          style: "destructive",
          onPress: () => {
            deleteMutation.mutate(
              { id: craftsman.id },
              {
                onSuccess: () => queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() }),
                onError: (err) => Alert.alert("خطأ", "لا يمكن حذف صنايعي له حركات مسجلة. يفضل تعديل حالته لغير نشط.")
              }
            );
          }
        }
      ]
    );
  };

  const handleSave = () => {
    setError(null);
    if (!name.trim()) {
      setError('الرجاء إدخال اسم الصنايعي');
      return;
    }

    const wageNum = defaultWage ? parseFloat(defaultWage) : undefined;
    if (defaultWage && isNaN(wageNum as number)) {
      setError('الرجاء إدخال يومية صحيحة');
      return;
    }

    const payload = {
      name: name.trim(),
      category: category,
      phone: phone.trim() || undefined,
      defaultDailyWage: wageNum
    };

    if (editingCraftsman) {
      updateMutation.mutate(
        { id: editingCraftsman.id, data: payload },
        {
          onSuccess: () => {
            setIsModalVisible(false);
            queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() });
          },
          onError: (err) => setError(err.message || 'فشل التعديل')
        }
      );
    } else {
      createMutation.mutate(
        { data: payload },
        {
          onSuccess: () => {
            setIsModalVisible(false);
            queryClient.invalidateQueries({ queryKey: getListCraftsmenQueryKey() });
          },
          onError: (err) => setError(err.message || 'فشل الإضافة')
        }
      );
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
        data={craftsmen}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        renderItem={({ item }) => (
          <Pressable 
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => openEditModal(item)}
          >
            <View style={styles.cardHeader}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: colors.foreground }]}>{item.name}</Text>
                <View style={[styles.categoryBadge, { backgroundColor: colors.secondary }]}>
                  <Text style={[styles.categoryText, { color: colors.secondaryForeground }]}>{item.category}</Text>
                </View>
              </View>
              <Pressable 
                style={[styles.deleteButton, { backgroundColor: colors.destructive + '1A' }]}
                onPress={() => handleDelete(item)}
              >
                <Feather name="trash-2" size={16} color={colors.destructive} />
              </Pressable>
            </View>
            
            <View style={styles.cardDetails}>
              {item.phone && (
                <View style={styles.detailRow}>
                  <Feather name="phone" size={14} color={colors.mutedForeground} />
                  <Text style={[styles.detailText, { color: colors.mutedForeground }]}>{item.phone}</Text>
                </View>
              )}
              {item.defaultDailyWage != null && (
                <View style={styles.detailRow}>
                  <Feather name="dollar-sign" size={14} color={colors.primary} />
                  <Text style={[styles.detailText, { color: colors.foreground, fontFamily: 'Cairo_600SemiBold' }]}>
                    {item.defaultDailyWage} د.أ / يوم
                  </Text>
                </View>
              )}
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="users" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد صنايعية</Text>
          </View>
        }
      />

      <Pressable 
        style={[styles.fab, { backgroundColor: colors.primary }]}
        onPress={openAddModal}
      >
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>

      <Modal visible={isModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>
              {editingCraftsman ? 'تعديل بيانات الصنايعي' : 'إضافة صنايعي جديد'}
            </Text>
            <Pressable onPress={() => setIsModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>الاسم *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={name}
              onChangeText={setName}
              placeholder="مثال: أبو محمد الطوبرجي"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>التصنيف *</Text>
            <View style={styles.chipContainer}>
              {categories.map((cat) => (
                <Pressable
                  key={cat}
                  style={[
                    styles.chip,
                    { 
                      backgroundColor: category === cat ? colors.primary : colors.card,
                      borderColor: category === cat ? colors.primary : colors.border
                    }
                  ]}
                  onPress={() => setCategory(cat)}
                >
                  <Text style={[
                    styles.chipText,
                    { color: category === cat ? colors.primaryForeground : colors.foreground }
                  ]}>
                    {cat}
                  </Text>
                </Pressable>
              ))}
            </View>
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

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اليومية الافتراضية (د.أ)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={defaultWage}
              onChangeText={setDefaultWage}
              placeholder="مثال: 25"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}

          <Pressable 
            style={[styles.button, { backgroundColor: (createMutation.isPending || updateMutation.isPending) ? colors.muted : colors.primary, marginTop: 16 }]}
            onPress={handleSave}
            disabled={createMutation.isPending || updateMutation.isPending}
          >
            {(createMutation.isPending || updateMutation.isPending) ? (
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
  listContent: { padding: 16, paddingBottom: 80 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  name: { fontFamily: 'Cairo_700Bold', fontSize: 16, marginBottom: 4 },
  categoryBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  categoryText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  deleteButton: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  cardDetails: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#00000010' },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  detailText: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  fab: { position: 'absolute', bottom: 24, right: 24, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16 }
});
