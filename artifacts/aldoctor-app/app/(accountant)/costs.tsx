import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert, FlatList, Modal, Image, Switch } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useCreateCost, useUpdateCost, useDeleteCost, useListProjects, useGetAccountantReport, useUploadInvoicePhoto, CostEntry } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetAccountantReportQueryKey, getListCostsQueryKey } from '@workspace/api-client-react';
import * as ImagePicker from 'expo-image-picker';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { CostDetailsModal } from '@/components/CostDetailsModal';

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');

function costDisplayName(cost: CostEntry): string {
  return cost.supplierName?.trim() || cost.items?.find((item) => item.itemName.trim())?.itemName || cost.description;
}

export default function CostsScreen() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();

  const createCostMutation = useCreateCost();
  const updateCostMutation = useUpdateCost();
  const deleteCostMutation = useDeleteCost();
  const uploadPhotoMutation = useUploadInvoicePhoto();
  const { data: projects } = useListProjects();
  const { data: report, isLoading: isLoadingReport, refetch, isRefetching } = useGetAccountantReport();

  const [isAddMode, setIsAddMode] = useState(false);

  // Create form
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [category, setCategory] = useState('materials');
  const [invoiceImage, setInvoiceImage] = useState<{ uri: string, base64: string, type: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Edit modal
  const [editingCost, setEditingCost] = useState<CostEntry | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editHasQty, setEditHasQty] = useState(false);
  const [editQty, setEditQty] = useState('');
  const [editUnitPrice, setEditUnitPrice] = useState('');
  const [viewingInvoiceImages, setViewingInvoiceImages] = useState<string[] | null>(null);
  const [invoiceImageIndex, setInvoiceImageIndex] = useState(0);
  const [viewingCostDetails, setViewingCostDetails] = useState<CostEntry | null>(null);

  const computedEditTotal = useMemo(() => {
    const quantity = parseFloat(editQty);
    const unitPrice = parseFloat(editUnitPrice);
    if (quantity > 0 && unitPrice > 0) return quantity * unitPrice;
    return null;
  }, [editQty, editUnitPrice]);

  const categories = [
    { id: 'materials', label: 'مواد بناء' },
    { id: 'equipment', label: 'معدات' },
    { id: 'transport', label: 'نقل' },
    { id: 'other', label: 'أخرى' }
  ];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAccountantReportQueryKey() });
  };

  const formatJOD = (amount: number) =>
    `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const handlePickImage = async () => {
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.7,
      base64: true,
    });
    if (!result.canceled && result.assets[0].base64) {
      setInvoiceImage({ uri: result.assets[0].uri, base64: result.assets[0].base64, type: 'image/jpeg' });
    }
  };

  const resetCreateForm = () => {
    setAmount('');
    setDescription('');
    setSupplierName('');
    setProjectId(null);
    setCategory('materials');
    setInvoiceImage(null);
    setError(null);
  };

  const handleCreate = async () => {
    setError(null);
    if (!amount || isNaN(parseFloat(amount))) { setError('الرجاء إدخال مبلغ صحيح'); return; }
    if (!description.trim()) { setError('الرجاء إدخال وصف المصروف'); return; }
    if (!projectId) { setError('الرجاء اختيار المشروع'); return; }

    let photoUrl;
    if (invoiceImage) {
      try {
        const uploadRes = await uploadPhotoMutation.mutateAsync({ data: { imageBase64: invoiceImage.base64, mimeType: invoiceImage.type } });
        photoUrl = uploadRes.url;
      } catch (e) { setError('فشل رفع صورة الفاتورة'); return; }
    }

    createCostMutation.mutate(
      { data: {
        amount: parseFloat(amount),
        date: todayDateOnly(),
        projectId,
        description: description.trim(),
        category,
        supplierName: supplierName.trim() || undefined,
        invoicePhotoUrl: photoUrl,
      } },
      {
        onSuccess: () => { invalidate(); resetCreateForm(); setIsAddMode(false); },
        onError: (err) => setError(err.message || 'فشل تسجيل المصروف')
      }
    );
  };

  const openEdit = (cost: CostEntry) => {
    setEditingCost(cost);
    setEditAmount(cost.amount.toString());
    const quantityMatch = cost.description.match(/^(.*?)\s*\((\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)\s*د\.أ\)\s*$/);
    if (quantityMatch) {
      setEditDescription(quantityMatch[1].trim());
      setEditHasQty(true);
      setEditQty(quantityMatch[2]);
      setEditUnitPrice(quantityMatch[3]);
    } else {
      setEditDescription(cost.description);
      setEditHasQty(false);
      setEditQty('');
      setEditUnitPrice('');
    }
  };

  const handleSaveEdit = () => {
    if (!editingCost) return;
    const finalAmount = editHasQty ? computedEditTotal : parseFloat(editAmount);
    if (finalAmount === null || !Number.isFinite(finalAmount) || finalAmount <= 0) return;

    const description = editDescription.trim();
    const finalDescription = editHasQty
      ? `${description} (${editQty} × ${editUnitPrice} د.أ)`
      : description;

    updateCostMutation.mutate(
      { id: editingCost.id, data: { amount: finalAmount, description: finalDescription } },
      {
        onSuccess: () => { setEditingCost(null); invalidate(); },
        onError: () => Alert.alert('خطأ', 'فشل تعديل المصروف')
      }
    );
  };

  const handleDelete = (cost: CostEntry) => {
    Alert.alert('حذف المصروف', `هل أنت متأكد من حذف "${cost.description}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () => deleteCostMutation.mutate({ id: cost.id }, { onSuccess: invalidate, onError: () => Alert.alert('خطأ', 'فشل حذف المصروف') })
      }
    ]);
  };

  const isPending = createCostMutation.isPending || uploadPhotoMutation.isPending;
  const costs = report?.costs || [];

  if (isAddMode) {
    return (
      <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }} bottomOffset={20}>
        <View style={styles.addHeader}>
          <Text style={[styles.addTitle, { color: colors.foreground }]}>إضافة مصروف جديد</Text>
          <Pressable onPress={() => { resetCreateForm(); setIsAddMode(false); }}>
            <Feather name="x" size={24} color={colors.foreground} />
          </Pressable>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]} value={amount} onChangeText={setAmount} placeholder="مثال: 450" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" textAlign="right" />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>وصف المصروف *</Text>
            <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]} value={description} onChangeText={setDescription} placeholder="مثال: شراء حديد تسليح" placeholderTextColor={colors.mutedForeground} textAlign="right" />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اسم المورد (اختياري)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              value={supplierName}
              onChangeText={setSupplierName}
              placeholder="مثال: مؤسسة الأمان لمواد البناء"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المشروع *</Text>
            <View style={styles.chipContainer}>
              {projects?.filter(p => p.status === 'active').map(project => (
                <Pressable key={project.id} style={[styles.chip, { backgroundColor: projectId === project.id ? colors.primary : colors.background, borderColor: projectId === project.id ? colors.primary : colors.border }]} onPress={() => setProjectId(project.id)}>
                  <Text style={[styles.chipText, { color: projectId === project.id ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>التصنيف *</Text>
            <View style={styles.chipContainer}>
              {categories.map(cat => (
                <Pressable key={cat.id} style={[styles.chip, { backgroundColor: category === cat.id ? colors.primary : colors.background, borderColor: category === cat.id ? colors.primary : colors.border }]} onPress={() => setCategory(cat.id)}>
                  <Text style={[styles.chipText, { color: category === cat.id ? colors.primaryForeground : colors.foreground }]}>{cat.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>صورة الفاتورة (اختياري)</Text>
            <Pressable style={[styles.photoButton, { backgroundColor: colors.background, borderColor: colors.border }]} onPress={handlePickImage}>
              <Feather name={invoiceImage ? "check-circle" : "camera"} size={32} color={invoiceImage ? colors.primary : colors.mutedForeground} />
              <Text style={{ fontFamily: 'Cairo_600SemiBold', color: invoiceImage ? colors.primary : colors.mutedForeground, marginTop: 8 }}>
                {invoiceImage ? 'تم التقاط الصورة' : 'التقاط صورة'}
              </Text>
            </Pressable>
          </View>
          {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}
          <Pressable style={[styles.button, { backgroundColor: isPending ? colors.muted : colors.primary }]} onPress={handleCreate} disabled={isPending}>
            {isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل المصروف</Text>}
          </Pressable>
        </View>
      </KeyboardAwareScrollViewCompat>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={costs}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        onRefresh={refetch}
        refreshing={isRefetching}
        ListHeaderComponent={
          <Pressable style={[styles.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]} onPress={() => setIsAddMode(true)}>
            <Feather name="plus-circle" size={20} color={colors.primary} />
            <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>إضافة مصروف جديد</Text>
          </Pressable>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setViewingCostDetails(item)}
            accessibilityLabel="عرض تفاصيل المصروف"
            style={[styles.costCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <View style={styles.costHeader}>
              <Text style={[styles.costTitle, { color: colors.foreground }]} numberOfLines={1}>{costDisplayName(item)}</Text>
              <Text style={[styles.costAmount, { color: colors.primary }]}>{formatJOD(item.amount)}</Text>
            </View>
            <View style={styles.costFooter}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.costSub, { color: colors.mutedForeground }]}>
                  {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })}
                </Text>
                {item.projectName && (
                  <Text style={[styles.costSub, { color: colors.mutedForeground }]}>{item.projectName}</Text>
                )}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {(item.invoicePhotoUrls?.length || item.invoicePhotoUrl) ? (
                  <Pressable
                    accessibilityLabel="عرض صور الفاتورة"
                    onPress={() => {
                      const urls = item.invoicePhotoUrls?.length
                        ? item.invoicePhotoUrls
                        : item.invoicePhotoUrl ? [item.invoicePhotoUrl] : [];
                      setInvoiceImageIndex(0);
                      setViewingInvoiceImages(urls);
                    }}
                    style={[styles.actionBtn, { backgroundColor: colors.primary + '1A' }]}
                  >
                    <Feather name="image" size={14} color={colors.primary} />
                  </Pressable>
                ) : null}
                <Pressable onPress={() => openEdit(item)} style={[styles.actionBtn, { backgroundColor: colors.accent + '1A' }]}>
                  <Feather name="edit-2" size={14} color={colors.accent} />
                </Pressable>
                <Pressable onPress={() => handleDelete(item)} style={[styles.actionBtn, { backgroundColor: colors.destructive + '1A' }]}>
                  <Feather name="trash-2" size={14} color={colors.destructive} />
                </Pressable>
              </View>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          isLoadingReport ? (
            <View style={{ alignItems: 'center', paddingVertical: 40 }}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <View style={{ alignItems: 'center', paddingVertical: 48 }}>
              <Feather name="shopping-bag" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={{ fontFamily: 'Cairo_700Bold', fontSize: 16, color: colors.foreground }}>لا يوجد مصاريف مسجلة</Text>
            </View>
          )
        }
      />

      {/* Edit Modal */}
      <Modal visible={editingCost !== null} animationType="fade" transparent onRequestClose={() => setEditingCost(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.editModal, { backgroundColor: colors.card }]}>
            <View style={styles.editHeader}>
              <Text style={[styles.editTitle, { color: colors.foreground }]}>تعديل المصروف</Text>
              <Pressable onPress={() => setEditingCost(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>

            <View style={[styles.inputGroup, styles.quantityToggle]}>
              <Text style={[styles.label, { color: colors.foreground, marginBottom: 0, flex: 1 }]}>يتضمن كمية وسعر إفرادي؟</Text>
              <Switch
                value={editHasQty}
                onValueChange={(value) => {
                  if (value) {
                    setEditAmount('');
                  } else if (computedEditTotal !== null) {
                    setEditAmount(computedEditTotal.toString());
                  }
                  setEditHasQty(value);
                  setEditQty('');
                  setEditUnitPrice('');
                }}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.primaryForeground}
              />
            </View>

            {editHasQty ? (
              <>
                <View style={styles.inputGroup}>
                  <Text style={[styles.label, { color: colors.foreground }]}>الكمية</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                    value={editQty}
                    onChangeText={setEditQty}
                    placeholder="مثال: 50"
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="decimal-pad"
                    textAlign="right"
                  />
                </View>
                <View style={styles.inputGroup}>
                  <Text style={[styles.label, { color: colors.foreground }]}>السعر الإفرادي (د.أ)</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                    value={editUnitPrice}
                    onChangeText={setEditUnitPrice}
                    placeholder="مثال: 12.5"
                    placeholderTextColor={colors.mutedForeground}
                    keyboardType="decimal-pad"
                    textAlign="right"
                  />
                </View>
                <View style={[styles.totalBox, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
                  <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>السعر الإجمالي</Text>
                  <Text style={[styles.totalValue, { color: colors.primary }]}>
                    {computedEditTotal !== null ? formatJOD(computedEditTotal) : '—'}
                  </Text>
                </View>
              </>
            ) : (
              <View style={styles.inputGroup}>
                <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
                <TextInput
                  style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editAmount}
                  onChangeText={setEditAmount}
                  keyboardType="decimal-pad"
                  textAlign="right"
                />
              </View>
            )}

            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>الوصف</Text>
              <TextInput style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]} value={editDescription} onChangeText={setEditDescription} textAlign="right" />
            </View>
            <Pressable style={[styles.button, { backgroundColor: updateCostMutation.isPending ? colors.muted : colors.primary }]} onPress={handleSaveEdit} disabled={updateCostMutation.isPending}>
              {updateCostMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      <CostDetailsModal
        cost={viewingCostDetails}
        colors={colors}
        formatJOD={formatJOD}
        visible={viewingCostDetails !== null}
        onClose={() => setViewingCostDetails(null)}
      />

      <Modal
        visible={viewingInvoiceImages !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setViewingInvoiceImages(null)}
      >
        <View style={styles.invoiceViewerOverlay}>
          <View style={[styles.invoiceViewer, { backgroundColor: colors.card }]}>
            <View style={styles.editHeader}>
              <Text style={[styles.editTitle, { color: colors.foreground }]}>
                صور الفاتورة {viewingInvoiceImages && viewingInvoiceImages.length > 1 ? `(${invoiceImageIndex + 1}/${viewingInvoiceImages.length})` : ''}
              </Text>
              <Pressable onPress={() => setViewingInvoiceImages(null)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            {viewingInvoiceImages && viewingInvoiceImages[invoiceImageIndex] && (
              <Image
                source={{ uri: viewingInvoiceImages[invoiceImageIndex] }}
                style={styles.invoiceViewerImage}
                resizeMode="contain"
              />
            )}
            {viewingInvoiceImages && viewingInvoiceImages.length > 1 && (
              <View style={styles.invoiceViewerActions}>
                <Pressable
                  accessibilityLabel="الصورة السابقة"
                  style={[styles.invoiceViewerButton, { backgroundColor: colors.primary + '1A' }]}
                  onPress={() => setInvoiceImageIndex((index) => (
                    index === 0 ? viewingInvoiceImages.length - 1 : index - 1
                  ))}
                >
                  <Feather name="chevron-right" size={22} color={colors.primary} />
                </Pressable>
                <Pressable
                  accessibilityLabel="الصورة التالية"
                  style={[styles.invoiceViewerButton, { backgroundColor: colors.primary + '1A' }]}
                  onPress={() => setInvoiceImageIndex((index) => (
                    index === viewingInvoiceImages.length - 1 ? 0 : index + 1
                  ))}
                >
                  <Feather name="chevron-left" size={22} color={colors.primary} />
                </Pressable>
              </View>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  addHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  addTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  inputGroup: { marginBottom: 20 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, fontSize: 16 },
  photoButton: { borderWidth: 1, borderRadius: 8, height: 120, justifyContent: 'center', alignItems: 'center', borderStyle: 'dashed' },
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button: { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center', color: 'red' },
  costCard: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
  costHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  costTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, marginRight: 8 },
  costAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  costFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  costSub: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  actionBtn: { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  modalOverlay: { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  editModal: { width: '100%', maxWidth: 480, borderRadius: 16, padding: 20 },
  editHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  editTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  quantityToggle: { flexDirection: 'row', alignItems: 'center' },
  totalBox: { borderWidth: 1, borderRadius: 8, padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  totalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  invoiceViewerOverlay: { flex: 1, backgroundColor: '#000000B8', justifyContent: 'center', alignItems: 'center', padding: 14 },
  invoiceViewer: { width: '100%', maxWidth: 560, borderRadius: 16, padding: 14 },
  invoiceViewerImage: { width: '100%', height: 460, borderRadius: 10, backgroundColor: '#00000012' },
  invoiceViewerActions: { flexDirection: 'row', justifyContent: 'center', gap: 14, marginTop: 14 },
  invoiceViewerButton: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center' },
});
