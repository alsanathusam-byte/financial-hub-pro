import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert, FlatList, Modal, Image, Switch, ScrollView } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import {
  useCreateCost,
  useUpdateCost,
  useDeleteCost,
  useListProjects,
  useGetAccountantReport,
  useUploadInvoicePhoto,
  useAnalyzeInvoicePhoto,
  CostEntry,
} from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetAccountantReportQueryKey,
  getGetProjectSummaryQueryKey,
  getListCostsQueryKey,
  getListSuppliersQueryKey,
} from '@workspace/api-client-react';
import * as ImagePicker from 'expo-image-picker';
import { prepareInvoiceImage } from '@/lib/invoiceImage';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { CostDetailsModal } from '@/components/CostDetailsModal';
import { InvoiceImageViewer } from '@/components/InvoiceImageViewer';
import { SupplierPicker } from '@/components/SupplierPicker';

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');

type InvoiceLineItem = {
  itemName: string;
  quantity: number | null;
  unitPrice: number | null;
  totalPrice: number | null;
  printedTotal?: number | null;
  calculatedTotal?: number | null;
  difference?: number | null;
  hasMismatch?: boolean;
};

const ANALYZABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function toNumericInput(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

function getLineItemTotal(item: InvoiceLineItem): number | null {
  if (item.quantity !== null && item.quantity >= 0 && item.unitPrice !== null && item.unitPrice >= 0) {
    return Math.round((item.quantity * item.unitPrice + Number.EPSILON) * 100) / 100;
  }
  return null;
}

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
  const analyzePhotoMutation = useAnalyzeInvoicePhoto();
  const { data: projects } = useListProjects();
  const { data: report, isLoading: isLoadingReport, refetch, isRefetching } = useGetAccountantReport();

  const [isAddMode, setIsAddMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilterProjectId, setSelectedFilterProjectId] = useState<number | null>(null);

  // Create form
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [category, setCategory] = useState('materials');
  const [showBalanceConfirmation, setShowBalanceConfirmation] = useState(false);
  const [invoiceImage, setInvoiceImage] = useState<{ uri: string, base64: string, type: string } | null>(null);
  const [invoiceAnalysis, setInvoiceAnalysis] = useState<InvoiceLineItem[]>([]);
  const [invoiceAnalysisTotal, setInvoiceAnalysisTotal] = useState<number | null>(null);
  const [invoiceAnalysisPrintedTotal, setInvoiceAnalysisPrintedTotal] = useState<number | null>(null);
  const [invoiceAnalysisError, setInvoiceAnalysisError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Edit modal
  const [editingCost, setEditingCost] = useState<CostEntry | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editHasQty, setEditHasQty] = useState(false);
  const [editQty, setEditQty] = useState('');
  const [editUnitPrice, setEditUnitPrice] = useState('');
  const [editAffectsAccountBalance, setEditAffectsAccountBalance] = useState(true);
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

  const invalidate = (targetProjectId?: number) => {
    queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetAccountantReportQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListSuppliersQueryKey() });
    if (targetProjectId !== undefined) {
      queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(targetProjectId) });
    }
  };

  const formatJOD = (amount: number) =>
    `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const handlePickImage = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('إذن الكاميرا مطلوب', 'اسمح للتطبيق باستخدام الكاميرا لالتقاط صورة الفاتورة.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]) {
      try {
        setInvoiceImage(await prepareInvoiceImage(result.assets[0].uri));
      } catch {
        Alert.alert('تعذر تجهيز الصورة', 'اختر صورة أخرى وحاول مجددًا.');
        return;
      }
      setInvoiceAnalysis([]);
      setInvoiceAnalysisTotal(null);
      setInvoiceAnalysisPrintedTotal(null);
      setInvoiceAnalysisError(null);
    }
  };

  const handleChooseImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('إذن الصور مطلوب', 'اسمح للتطبيق بالوصول إلى الصور لاختيار صورة الفاتورة.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.7,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (!result.canceled && result.assets[0]) {
      try {
        setInvoiceImage(await prepareInvoiceImage(result.assets[0].uri));
      } catch {
        Alert.alert('تعذر تجهيز الصورة', 'اختر صورة أخرى وحاول مجددًا.');
        return;
      }
      setInvoiceAnalysis([]);
      setInvoiceAnalysisTotal(null);
      setInvoiceAnalysisPrintedTotal(null);
      setInvoiceAnalysisError(null);
    }
  };

  const handleAnalyzeInvoice = async () => {
    if (!invoiceImage) return;
    if (!ANALYZABLE_IMAGE_TYPES.has(invoiceImage.type)) {
      setInvoiceAnalysisError('صيغة الصورة غير مدعومة للتحليل. اختر صورة بصيغة JPG أو PNG أو WEBP.');
      return;
    }
    setInvoiceAnalysisError(null);
    try {
      const result = await analyzePhotoMutation.mutateAsync({
        data: {
          images: [{
            imageBase64: invoiceImage.base64,
            mimeType: invoiceImage.type as 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp',
          }],
        },
      });
      const analyzedItems = result.invoiceGroups?.flatMap((invoice) => invoice.items) ?? result.items ?? [];
      const validItems = analyzedItems.filter((item) => item.itemName.trim());
      if (validItems.length === 0) {
        setInvoiceAnalysisError('لم يتم العثور على بنود واضحة في الصورة. جرّب صورة أوضح.');
        return;
      }

        const normalizedItems = validItems.map((item) => {
          const calculatedTotal = getLineItemTotal(item);
          const printedTotal = item.printedTotal ?? item.totalPrice;
          const difference = calculatedTotal !== null && printedTotal !== null
            ? Math.round((printedTotal - calculatedTotal + Number.EPSILON) * 100) / 100
            : null;
          return {
         ...item,
          totalPrice: calculatedTotal,
          printedTotal,
          calculatedTotal,
          difference,
          hasMismatch: difference !== null && Math.abs(difference) > 0.01,
          };
        });
       const calculatedTotal = normalizedItems.reduce((sum, item) => sum + (item.totalPrice ?? 0), 0);
       setInvoiceAnalysis(normalizedItems);
       setInvoiceAnalysisTotal(calculatedTotal > 0 ? calculatedTotal : null);
        const printedInvoiceTotal = result.invoices?.[0]?.invoiceTotal;
        setInvoiceAnalysisPrintedTotal(
          printedInvoiceTotal !== null && printedInvoiceTotal !== undefined && Number.isFinite(printedInvoiceTotal)
            ? printedInvoiceTotal
            : null,
        );
       setDescription(normalizedItems.map((item) => item.itemName).join('، '));
       if (calculatedTotal > 0) setAmount(toNumericInput(calculatedTotal));
    } catch {
      setInvoiceAnalysis([]);
      setInvoiceAnalysisTotal(null);
      setInvoiceAnalysisPrintedTotal(null);
      setInvoiceAnalysisError('تعذر تحليل الفاتورة. تأكد من وضوح الصورة وحاول مرة أخرى.');
    }
  };

  const resetCreateForm = () => {
    setAmount('');
    setDescription('');
    setSupplierId(null);
    setProjectId(null);
    setCategory('materials');
    setShowBalanceConfirmation(false);
    setInvoiceImage(null);
    setInvoiceAnalysis([]);
    setInvoiceAnalysisTotal(null);
    setInvoiceAnalysisPrintedTotal(null);
    setInvoiceAnalysisError(null);
    setError(null);
  };

  const handleCreate = () => {
    setError(null);
    if (!description.trim()) { setError('الرجاء إدخال وصف المصروف'); return; }
    if (!projectId) { setError('الرجاء اختيار المشروع'); return; }
    const derivedInvoiceTotal = invoiceAnalysis.length > 0
      ? invoiceAnalysis.reduce((sum, item) => sum + (getLineItemTotal(item) ?? 0), 0)
      : null;
    if (invoiceAnalysis.length > 0 && invoiceAnalysis.some((item) => getLineItemTotal(item) === null)) {
      setError('أدخل الكمية والسعر الإفرادي لكل بند حتى يُحسب الإجمالي تلقائيًا');
      return;
    }
    const finalAmount = derivedInvoiceTotal !== null ? derivedInvoiceTotal : parseFloat(amount);
    if (!Number.isFinite(finalAmount) || finalAmount <= 0) { setError('الرجاء إدخال مبلغ صحيح'); return; }
    setShowBalanceConfirmation(true);
  };

  const confirmCreate = async (deductFromBalance: boolean) => {
    if (!projectId) return;
    setShowBalanceConfirmation(false);
    const derivedInvoiceTotal = invoiceAnalysis.length > 0
      ? invoiceAnalysis.reduce((sum, item) => sum + (getLineItemTotal(item) ?? 0), 0)
      : null;
    const finalAmount = derivedInvoiceTotal !== null ? derivedInvoiceTotal : parseFloat(amount);
    let photoUrl;
    if (invoiceImage) {
      try {
        const uploadRes = await uploadPhotoMutation.mutateAsync({ data: { imageBase64: invoiceImage.base64, mimeType: invoiceImage.type } });
        photoUrl = uploadRes.url;
      } catch (e) { setError('فشل رفع صورة الفاتورة'); return; }
    }

    createCostMutation.mutate(
      { data: {
         amount: finalAmount,
        date: todayDateOnly(),
        projectId,
        description: description.trim(),
        category,
        affectsAccountBalance: deductFromBalance,
        supplierId: supplierId ?? undefined,
        items: invoiceAnalysis.length > 0 ? invoiceAnalysis.map((item) => ({
          itemName: item.itemName.trim(),
          quantity: item.quantity,
          unitPrice: item.unitPrice,
           totalPrice: getLineItemTotal(item),
           printedTotal: item.printedTotal ?? null,
          calculatedTotal: item.calculatedTotal ?? null,
          difference: item.difference ?? null,
          hasMismatch: item.hasMismatch ?? false,
        })) : undefined,
        invoiceGroups: invoiceAnalysis.length > 0 ? [{
          invoiceIndex: 0,
          invoicePhotoUrl: photoUrl ?? null,
            invoiceTotal: invoiceAnalysisPrintedTotal,
          items: invoiceAnalysis.map((item) => ({
            itemName: item.itemName.trim(),
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            totalPrice: getLineItemTotal(item),
            printedTotal: item.printedTotal ?? null,
            calculatedTotal: item.calculatedTotal ?? null,
            difference: item.difference ?? null,
            hasMismatch: item.hasMismatch ?? false,
          })),
           subtotal: derivedInvoiceTotal ?? 0,
        }] : undefined,
        invoicePhotoUrl: photoUrl,
      } },
      {
        onSuccess: () => { invalidate(projectId); resetCreateForm(); setIsAddMode(false); },
        onError: (err) => setError(err.message || 'فشل تسجيل المصروف')
      }
    );
  };

  const openEdit = (cost: CostEntry) => {
    setEditingCost(cost);
    setEditAffectsAccountBalance(cost.affectsAccountBalance);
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
      { id: editingCost.id, data: { amount: finalAmount, description: finalDescription, affectsAccountBalance: editAffectsAccountBalance } },
      {
        onSuccess: () => { setEditingCost(null); invalidate(editingCost.projectId); },
        onError: () => Alert.alert('خطأ', 'فشل تعديل المصروف')
      }
    );
  };

  const handleDelete = (cost: CostEntry) => {
    Alert.alert('حذف المصروف', `هل أنت متأكد من حذف "${cost.description}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف', style: 'destructive',
        onPress: () => deleteCostMutation.mutate({ id: cost.id }, { onSuccess: () => invalidate(cost.projectId), onError: () => Alert.alert('خطأ', 'فشل حذف المصروف') })
      }
    ]);
  };

  const isPending = createCostMutation.isPending || uploadPhotoMutation.isPending || analyzePhotoMutation.isPending;
  const confirmationAmount = invoiceAnalysis.length > 0
    ? invoiceAnalysis.reduce((sum, item) => sum + (getLineItemTotal(item) ?? 0), 0)
    : (parseFloat(amount) || 0);
  const balanceConfirmationModal = (
    <Modal
      visible={showBalanceConfirmation}
      animationType="fade"
      transparent
      onRequestClose={() => setShowBalanceConfirmation(false)}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.confirmModal, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.confirmIcon, { backgroundColor: colors.primary + '16' }]}>
            <Feather name="help-circle" size={23} color={colors.primary} />
          </View>
          <Text style={[styles.confirmTitle, { color: colors.foreground }]}>تأكيد تأثير المصروف على الرصيد</Text>
          <Text style={[styles.confirmBody, { color: colors.mutedForeground }]}>
            المصروف {formatJOD(confirmationAmount)} لمشروع {projects?.find((project) => project.id === projectId)?.name ?? ''}.
            {'\n'}هل تريد خصم هذا المبلغ من رصيد المحاسب؟
          </Text>
          <View style={styles.confirmChoices}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="نعم، اخصم المصروف من الرصيد"
              disabled={isPending}
              onPress={() => confirmCreate(true)}
              style={[styles.confirmChoice, { backgroundColor: colors.primary, opacity: isPending ? 0.6 : 1 }]}
            >
              <Feather name="minus-circle" size={17} color={colors.primaryForeground} />
              <Text style={[styles.confirmChoiceText, { color: colors.primaryForeground }]}>نعم، يُخصم</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="لا، لا تخصم المصروف من الرصيد"
              disabled={isPending}
              onPress={() => confirmCreate(false)}
              style={[styles.confirmChoice, { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, opacity: isPending ? 0.6 : 1 }]}
            >
              <Feather name="briefcase" size={17} color={colors.primary} />
              <Text style={[styles.confirmChoiceText, { color: colors.foreground }]}>لا، للمشروع فقط</Text>
            </Pressable>
          </View>
          {isPending ? <ActivityIndicator color={colors.primary} /> : null}
          <Pressable onPress={() => setShowBalanceConfirmation(false)} disabled={isPending} style={styles.confirmCancel}>
            <Text style={[styles.confirmCancelText, { color: colors.mutedForeground }]}>رجوع للتعديل</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
  const costs = report?.costs || [];
  const filteredCosts = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    return costs.filter((cost) => {
      const matchesProject = selectedFilterProjectId === null || cost.projectId === selectedFilterProjectId;
      const itemNames = [
        ...(cost.items ?? []).map((item) => item.itemName),
        ...(cost.invoiceGroups ?? []).flatMap((group) => group.items.map((item) => item.itemName)),
      ];
      const searchableText = [
        cost.description,
        cost.supplierName ?? '',
        cost.projectName,
        ...itemNames,
      ].join(' ').toLocaleLowerCase();
      return matchesProject && (!query || searchableText.includes(query));
    });
  }, [costs, searchQuery, selectedFilterProjectId]);

  if (isAddMode) {
    return (
      <>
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
          <SupplierPicker value={supplierId} onChange={setSupplierId} />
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
          <View style={[styles.balanceNotice, { backgroundColor: colors.primary + '10', borderColor: colors.primary + '35' }]}>
            <Feather name="help-circle" size={18} color={colors.primary} />
            <Text style={[styles.analysisHint, { color: colors.foreground, flex: 1 }]}>
              قبل الحفظ ستختار هل يُخصم هذا المصروف من رصيدك أم يبقى تكلفة على المشروع فقط.
            </Text>
          </View>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>صورة الفاتورة (اختياري)</Text>
            <View style={styles.photoActions}>
              <Pressable
                style={[styles.photoActionButton, { backgroundColor: colors.background, borderColor: colors.border }]}
                onPress={handlePickImage}
                disabled={isPending}
              >
                <Feather name="camera" size={22} color={colors.primary} />
                <Text style={[styles.photoActionText, { color: colors.foreground }]}>التقاط صورة</Text>
              </Pressable>
              <Pressable
                style={[styles.photoActionButton, { backgroundColor: colors.background, borderColor: colors.border }]}
                onPress={handleChooseImage}
                disabled={isPending}
              >
                <Feather name="image" size={22} color={colors.primary} />
                <Text style={[styles.photoActionText, { color: colors.foreground }]}>اختيار من المعرض</Text>
              </Pressable>
            </View>
            {invoiceImage && (
              <View style={styles.selectedPhoto}>
                <Image source={{ uri: invoiceImage.uri }} style={styles.selectedPhotoImage} resizeMode="cover" />
                <View style={styles.selectedPhotoInfo}>
                  <Text style={[styles.selectedPhotoText, { color: colors.primary }]}>تم اختيار صورة الفاتورة</Text>
                  <Pressable
                    style={[styles.analyzeButton, { backgroundColor: colors.primary }]}
                    onPress={handleAnalyzeInvoice}
                    disabled={isPending}
                  >
                    {analyzePhotoMutation.isPending ? (
                      <ActivityIndicator size="small" color={colors.primaryForeground} />
                    ) : (
                      <Feather name="search" size={17} color={colors.primaryForeground} />
                    )}
                    <Text style={[styles.analyzeButtonText, { color: colors.primaryForeground }]}>
                      {analyzePhotoMutation.isPending ? 'جارٍ تحليل الفاتورة...' : 'تحليل الفاتورة'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
            {invoiceAnalysisError && (
              <Text style={[styles.analysisMessage, { color: colors.destructive }]}>{invoiceAnalysisError}</Text>
            )}
            {invoiceAnalysis.length > 0 && (
              <View style={[styles.analysisResult, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <View style={styles.analysisResultHeader}>
                  <Feather name="check-circle" size={18} color={colors.primary} />
                  <Text style={[styles.analysisResultTitle, { color: colors.foreground }]}>نتيجة تحليل الفاتورة</Text>
                </View>
                {invoiceAnalysis.map((item, index) => {
                   const calculatedTotal = getLineItemTotal(item);
                   const printedTotal = item.printedTotal ?? item.totalPrice;
                   const mismatch = calculatedTotal !== null && printedTotal !== null
                     && Math.abs(printedTotal - calculatedTotal) > 0.01;
                  return (
                    <View key={`${item.itemName}-${index}`} style={[styles.analysisItem, { borderBottomColor: colors.border }]}>
                      <Text style={[styles.analysisItemName, { color: colors.foreground }]}>{item.itemName}</Text>
                      <View style={styles.analysisItemDetails}>
                        {item.quantity !== null && (
                          <Text style={[styles.analysisItemValue, { color: colors.mutedForeground }]}>
                            الكمية: {toNumericInput(item.quantity)}
                          </Text>
                        )}
                        {item.unitPrice !== null && (
                          <Text style={[styles.analysisItemValue, { color: colors.mutedForeground }]}>
                            السعر الإفرادي: {formatJOD(item.unitPrice)}
                          </Text>
                        )}
                        <Text style={[styles.analysisItemTotal, { color: mismatch ? colors.destructive : colors.foreground }]}>
                          {printedTotal !== null ? formatJOD(printedTotal) : 'الإجمالي على الفاتورة غير واضح'}
                        </Text>
                      </View>
                       {calculatedTotal !== null && printedTotal !== null ? (
                         <Text style={[styles.analysisHint, { color: mismatch ? colors.destructive : colors.mutedForeground }]}>
                           {mismatch
                             ? `⚠ المطبوع: ${formatJOD(printedTotal)} — المحسوب: ${formatJOD(calculatedTotal)} — يوجد اختلاف`
                             : '✓ الإجمالي المطبوع يطابق الكمية × السعر الإفرادي'}
                         </Text>
                       ) : (
                        <Text style={[styles.analysisHint, { color: colors.mutedForeground }]}>
                           أدخل الكمية والسعر الإفرادي والإجمالي الظاهر على الفاتورة للمقارنة.
                        </Text>
                      )}
                    </View>
                  );
                })}
                <Text style={[styles.analysisHint, { color: colors.mutedForeground }]}>
                  راجع المبلغ والوصف وعدّلهما يدويًا قبل تسجيل المصروف.
                </Text>
              </View>
            )}
          </View>
          {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}
          <Pressable testID="accountant-cost-submit" accessibilityRole="button" accessibilityLabel="تسجيل المصروف" style={[styles.button, { backgroundColor: isPending ? colors.muted : colors.primary }]} onPress={handleCreate} disabled={isPending}>
            {isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل المصروف</Text>}
          </Pressable>
        </View>
      </KeyboardAwareScrollViewCompat>
      {balanceConfirmationModal}
      </>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={filteredCosts}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={{ padding: 16, paddingBottom: 100 }}
        onRefresh={refetch}
        refreshing={isRefetching}
        ListHeaderComponent={
          <View>
            <Pressable style={[styles.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]} onPress={() => setIsAddMode(true)}>
              <Feather name="plus-circle" size={20} color={colors.primary} />
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>إضافة مصروف جديد</Text>
            </Pressable>
            <View style={[styles.filterCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.filterHeader}>
                <Text style={[styles.filterTitle, { color: colors.foreground }]}>تصفية المصاريف</Text>
                {(searchQuery || selectedFilterProjectId !== null) && (
                  <Pressable onPress={() => { setSearchQuery(''); setSelectedFilterProjectId(null); }}>
                    <Text style={[styles.clearFilterText, { color: colors.primary }]}>مسح الفلتر</Text>
                  </Pressable>
                )}
              </View>
              <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Feather name="search" size={17} color={colors.mutedForeground} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="ابحث في وصف المصروف أو البند"
                  placeholderTextColor={colors.mutedForeground}
                  style={[styles.searchInput, { color: colors.foreground }]}
                  textAlign="right"
                />
              </View>
              <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>المشروع</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.projectFilters}>
                <Pressable
                  onPress={() => setSelectedFilterProjectId(null)}
                  style={[styles.filterChip, { backgroundColor: selectedFilterProjectId === null ? colors.primary : colors.background, borderColor: selectedFilterProjectId === null ? colors.primary : colors.border }]}
                >
                  <Text style={[styles.filterChipText, { color: selectedFilterProjectId === null ? colors.primaryForeground : colors.foreground }]}>كل المشاريع</Text>
                </Pressable>
                {(projects ?? []).map((project) => (
                  <Pressable
                    key={project.id}
                    onPress={() => setSelectedFilterProjectId(project.id)}
                    style={[styles.filterChip, { backgroundColor: selectedFilterProjectId === project.id ? colors.primary : colors.background, borderColor: selectedFilterProjectId === project.id ? colors.primary : colors.border }]}
                  >
                    <Text style={[styles.filterChipText, { color: selectedFilterProjectId === project.id ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              <Text style={[styles.filterResultText, { color: colors.mutedForeground }]}>
                {filteredCosts.length} حركة
              </Text>
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => setViewingCostDetails(item)}
            accessibilityLabel="عرض تفاصيل المصروف"
            style={[styles.costCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <View style={styles.costHeader}>
              <Text style={[styles.costTitle, { color: colors.foreground }]} numberOfLines={1}>{costDisplayName(item)}</Text>
              <Text style={[styles.costAmount, { color: item.isReturned ? colors.destructive : colors.primary }]}>
                {item.isReturned ? `−${formatJOD(item.amount)}` : formatJOD(item.amount)}
              </Text>
            </View>
            <View style={styles.costFooter}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.costSub, { color: colors.mutedForeground }]}>
                  {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })}
                </Text>
                {item.projectName && (
                  <Text style={[styles.costSub, { color: colors.mutedForeground }]}>{item.projectName}</Text>
                )}
                {item.isReturned && (
                  <Text style={[styles.costSub, { color: colors.destructive }]}>مرتجع — يُخصم من الإجماليات</Text>
                )}
                <Text style={[styles.costSub, { color: item.affectsAccountBalance ? colors.destructive : colors.accent }]}>
                  {item.affectsAccountBalance
                    ? 'يُخصم من رصيد المحاسب'
                    : 'تكلفة مشروع — لا تخصم من رصيد المحاسب'}
                </Text>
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
            <View style={[styles.inputGroup, styles.quantityToggle, styles.editBalanceToggle, { borderColor: colors.border }]}>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={[styles.label, { color: colors.foreground, marginBottom: 2 }]}>يُخصم من رصيد المحاسب</Text>
                <Text style={[styles.analysisHint, { color: colors.mutedForeground }]}>
                  {editAffectsAccountBalance
                    ? 'نعم، هذا المصروف محسوب ضمن المبالغ الخارجة من الرصيد.'
                    : 'لا، يبقى تكلفة للمشروع ولا يُنقص رصيد المحاسب.'}
                </Text>
              </View>
              <Switch
                value={editAffectsAccountBalance}
                onValueChange={setEditAffectsAccountBalance}
                trackColor={{ false: colors.border, true: colors.primary + '80' }}
                thumbColor={editAffectsAccountBalance ? colors.primary : colors.mutedForeground}
                accessibilityLabel="تغيير خصم المصروف من رصيد المحاسب"
              />
            </View>
            <Pressable style={[styles.button, { backgroundColor: updateCostMutation.isPending ? colors.muted : colors.primary }]} onPress={handleSaveEdit} disabled={updateCostMutation.isPending}>
              {updateCostMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      {balanceConfirmationModal}

      <CostDetailsModal
        cost={viewingCostDetails}
        colors={colors}
        formatJOD={formatJOD}
        visible={viewingCostDetails !== null}
        onClose={() => setViewingCostDetails(null)}
        onViewInvoice={(invoiceIndex, invoicePhotoUrl) => {
          const urls = viewingCostDetails
            ? viewingCostDetails.invoicePhotoUrls?.length
              ? viewingCostDetails.invoicePhotoUrls
              : viewingCostDetails.invoicePhotoUrl
                ? [viewingCostDetails.invoicePhotoUrl]
                : []
            : [];
          if (urls.length === 0) return;
          const matchingIndex = invoicePhotoUrl ? urls.indexOf(invoicePhotoUrl) : -1;
          setInvoiceImageIndex(Math.min(Math.max(matchingIndex >= 0 ? matchingIndex : invoiceIndex, 0), urls.length - 1));
          setViewingInvoiceImages(urls);
        }}
      />

      <InvoiceImageViewer
        visible={viewingInvoiceImages !== null}
        images={viewingInvoiceImages}
        initialIndex={invoiceImageIndex}
        colors={colors}
        onIndexChange={setInvoiceImageIndex}
        onClose={() => setViewingInvoiceImages(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  addHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  addTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  filterCard: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 16 },
  filterHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  filterTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  clearFilterText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  searchBox: { minHeight: 46, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  filterLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 8, textAlign: 'right' },
  projectFilters: { flexDirection: 'row', gap: 8, paddingBottom: 2 },
  filterChip: { borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  filterChipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  filterResultText: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 10, textAlign: 'right' },
  inputGroup: { marginBottom: 20 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, fontSize: 16 },
  photoActions: { flexDirection: 'row', gap: 10 },
  photoActionButton: { flex: 1, minHeight: 86, borderWidth: 1, borderRadius: 10, justifyContent: 'center', alignItems: 'center', gap: 6 },
  photoActionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  selectedPhoto: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  selectedPhotoImage: { width: 72, height: 72, borderRadius: 8 },
  selectedPhotoInfo: { flex: 1, gap: 8 },
  selectedPhotoText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  analyzeButton: { minHeight: 42, borderRadius: 8, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  analyzeButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  analysisMessage: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginTop: 10, textAlign: 'right' },
  analysisResult: { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 12, gap: 8 },
  analysisResultHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  analysisResultTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  analysisItem: { paddingVertical: 8, borderBottomWidth: 1, gap: 4 },
  analysisItemName: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'right' },
  analysisItemDetails: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  analysisItemValue: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  analysisItemTotal: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  analysisTotalRow: { borderTopWidth: 1, paddingTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  analysisTotalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  analysisTotalValue: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  analysisHint: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right' },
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
  balanceNotice: { flexDirection: 'row', alignItems: 'center', gap: 9, borderWidth: 1, borderRadius: 11, padding: 11 },
  editBalanceToggle: { borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 10 },
  confirmModal: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: 18, padding: 20, alignItems: 'center', gap: 10 },
  confirmIcon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  confirmTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17, textAlign: 'center' },
  confirmBody: { fontFamily: 'Cairo_400Regular', fontSize: 13, lineHeight: 21, textAlign: 'center', marginBottom: 3 },
  confirmChoices: { width: '100%', gap: 8, marginTop: 2 },
  confirmChoice: { minHeight: 46, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  confirmChoiceText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  confirmCancel: { paddingVertical: 8, paddingHorizontal: 12 },
  confirmCancelText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  editTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  quantityToggle: { flexDirection: 'row', alignItems: 'center' },
  totalBox: { borderWidth: 1, borderRadius: 8, padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  totalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});
