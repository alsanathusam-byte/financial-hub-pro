import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { format } from 'date-fns';
import { useQueryClient } from '@tanstack/react-query';
import {
  CreateWarehouseIssueRequest,
  CreateWarehouseReceiptRequest,
  UpdateWarehouseIssueRequest,
  UpdateWarehouseReceiptRequest,
  WarehouseMaterial,
  WarehouseMovement,
  useAnalyzeInvoicePhoto,
  useArchiveWarehouseMaterial,
  useCreateWarehouseIssue,
  useCreateWarehouseReceipt,
  useDeleteWarehouseIssue,
  useDeleteWarehouseReceipt,
  useGetWarehouseSummary,
  useListProjects,
  useUpdateWarehouseIssue,
  useUpdateWarehouseReceipt,
  useUploadInvoicePhoto,
  getGetWarehouseSummaryQueryKey,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { LoadingState, ErrorState } from '@/components/ScreenState';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { prepareInvoiceImage } from '@/lib/invoiceImage';
import { MaterialPicker, WarehouseHistory } from '@/components/warehouse/WarehouseHistory';
import { WarehouseBalances } from '@/components/warehouse/WarehouseBalances';
import { SimilarMaterialDecision, SimilarMaterialLine, SimilarMaterialReview } from '@/components/warehouse/SimilarMaterialReview';
import { useAuth } from '@/contexts/AuthContext';

type ReceiptLine = {
  itemName: string;
  quantity: string;
  unitPrice: string;
  printedTotal: string;
};

type IssueLine = {
  materialId: number;
  quantity: string;
};

type EditMovement = {
  movement: WarehouseMovement;
  date: string;
  receiptLines: ReceiptLine[];
  issueLines: IssueLine[];
  projectId: number | null;
};

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');
const imageTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function numberOrNull(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatAmount(value: number): string {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;
}

function lineTotal(line: ReceiptLine): number | null {
  const quantity = numberOrNull(line.quantity);
  const unitPrice = numberOrNull(line.unitPrice);
  return quantity !== null && quantity > 0 && unitPrice !== null && unitPrice >= 0
    ? Math.round(quantity * unitPrice * 1000) / 1000
    : null;
}

function printedTotal(line: ReceiptLine): number | null {
  const value = numberOrNull(line.printedTotal);
  return value !== null && value >= 0 ? value : null;
}

function lineMismatch(line: ReceiptLine): boolean {
  const calculated = lineTotal(line);
  const printed = printedTotal(line);
  return calculated !== null && printed !== null && Math.abs(calculated - printed) > 0.01;
}

function normalizeMaterialSearch(value: string): string {
  return value.trim().toLocaleLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function materialSimilarity(left: string, right: string): number {
  const a = normalizeMaterialSearch(left);
  const b = normalizeMaterialSearch(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = previous[j]!;
      previous[j] = Math.min(previous[j]! + 1, previous[j - 1]! + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  const editScore = 1 - previous[b.length]! / Math.max(a.length, b.length);
  const leftTokens = new Set(a.split(' '));
  const rightTokens = new Set(b.split(' '));
  const common = [...leftTokens].filter((token) => token.length > 2 && rightTokens.has(token)).length;
  const tokenScore = common > 0 ? common / Math.max(leftTokens.size, rightTokens.size) : 0;
  return Math.max(editScore, tokenScore);
}

export default function WarehouseScreen() {
  const colors = useColors();
  const { user } = useAuth();
  const canChangeMaterialPrice = user?.role === 'manager';
  const queryClient = useQueryClient();
  const { data: summary, isLoading, isError, error, refetch, isRefetching } = useGetWarehouseSummary();
  const { data: projects } = useListProjects();
  const analyzeMutation = useAnalyzeInvoicePhoto();
  const uploadMutation = useUploadInvoicePhoto();
  const receiptMutation = useCreateWarehouseReceipt();
  const issueMutation = useCreateWarehouseIssue();
  const archiveMaterialMutation = useArchiveWarehouseMaterial();
  const updateReceiptMutation = useUpdateWarehouseReceipt();
  const deleteReceiptMutation = useDeleteWarehouseReceipt();
  const updateIssueMutation = useUpdateWarehouseIssue();
  const deleteIssueMutation = useDeleteWarehouseIssue();
  const [editingMovement, setEditingMovement] = useState<EditMovement | null>(null);

  const [section, setSection] = useState<'home' | 'inputs' | 'outputs'>('home');
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [showIssueForm, setShowIssueForm] = useState(false);
  const [receiptType, setReceiptType] = useState<'invoice' | 'supplier_order'>('invoice');
  const [supplierName, setSupplierName] = useState('');
  const [receiptNotes, setReceiptNotes] = useState('');
  const [receiptLines, setReceiptLines] = useState<ReceiptLine[]>([
    { itemName: '', quantity: '', unitPrice: '', printedTotal: '' },
  ]);
  const [receiptImage, setReceiptImage] = useState<{ uri: string; base64: string; type: string } | null>(null);
  const [analysisSnapshot, setAnalysisSnapshot] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [similarReviewOpen, setSimilarReviewOpen] = useState(false);
  const [similarDecisions, setSimilarDecisions] = useState<Record<number, SimilarMaterialDecision>>({});

  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [issueLines, setIssueLines] = useState<IssueLine[]>([]);
  const [issueNotes, setIssueNotes] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);

  const materials = summary?.materials ?? [];
  const movements = summary?.movements ?? [];
  const similarMaterialLines = useMemo<SimilarMaterialLine[]>(() => receiptLines.flatMap((line, index) => {
    const name = line.itemName.trim();
    const price = numberOrNull(line.unitPrice);
    if (!name || price === null || price < 0) return [];
    const exactName = normalizeMaterialSearch(name);
    const candidates = materials
      .map((material) => ({ material, score: materialSimilarity(name, material.name) }))
      .filter(({ material, score }) => {
        const exact = normalizeMaterialSearch(material.name) === exactName;
        const priceDiffers = Math.abs(material.unitPrice - price) > 0.001;
        return exact || (!exact && score >= 0.66);
      })
      .sort((left, right) => right.score - left.score)
      .slice(0, 3)
      .map(({ material }) => material);
    return candidates.length ? [{
      index,
      itemName: name,
      unitPrice: price,
      candidates,
      forceMerge: normalizeMaterialSearch(candidates[0]!.name) === exactName,
    }] : [];
  }), [receiptLines, materials]);
  const activeProjects = (projects ?? []).filter((project) => project.status === 'active');
  const projectOptions = useMemo(() => {
    const map = new Map<number, string>();
    (projects ?? []).forEach((project) => map.set(project.id, project.name));
    movements.forEach((movement) => {
      if (movement.type === 'issue' && movement.projectId != null && !map.has(movement.projectId)) {
        map.set(movement.projectId, movement.projectName ?? `مشروع ${movement.projectId}`);
      }
    });
    return Array.from(map, ([id, name]) => ({ id, name }));
  }, [projects, movements]);
  const issueTotal = useMemo(() => issueLines.reduce((total, line) => {
    const material = materials.find((item) => item.id === line.materialId);
    const quantity = numberOrNull(line.quantity);
    return material && quantity !== null && quantity > 0 ? total + quantity * material.unitPrice : total;
  }, 0), [issueLines, materials]);
  const receiptHasMismatch = receiptLines.some(lineMismatch);
  const receiptTotal = receiptLines.reduce((total, line) => total + (lineTotal(line) ?? 0), 0);
  const isBusy = analyzeMutation.isPending || uploadMutation.isPending || receiptMutation.isPending || issueMutation.isPending
    || archiveMaterialMutation.isPending || updateReceiptMutation.isPending || deleteReceiptMutation.isPending
    || updateIssueMutation.isPending || deleteIssueMutation.isPending;

  const invalidateWarehouse = () => {
    queryClient.invalidateQueries({ queryKey: getGetWarehouseSummaryQueryKey() });
    refetch();
  };

  const pickInvoice = async (fromCamera: boolean) => {
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('الإذن مطلوب', fromCamera ? 'اسمح باستخدام الكاميرا لالتقاط الفاتورة.' : 'اسمح بالوصول إلى الصور لاختيار الفاتورة.');
      return;
    }
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, quality: 0.7 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: false, quality: 0.7 });
    if (result.canceled || !result.assets[0]) return;
    try {
      setReceiptImage(await prepareInvoiceImage(result.assets[0].uri));
      setAnalysisSnapshot(null);
      setReceiptError(null);
    } catch {
      setReceiptError('تعذر تجهيز صورة الفاتورة. اختر صورة أخرى.');
    }
  };

  const analyzeInvoice = async () => {
    if (!receiptImage || !imageTypes.has(receiptImage.type)) {
      setReceiptError('اختر صورة بصيغة JPG أو PNG أو WEBP للتحليل.');
      return;
    }
    setReceiptError(null);
    try {
      const result = await analyzeMutation.mutateAsync({
        data: {
          images: [{ imageBase64: receiptImage.base64, mimeType: receiptImage.type as 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp' }],
        },
      });
      const invoice = result.invoices?.[0];
      const analyzed = invoice?.items ?? result.items ?? [];
      const nextLines = analyzed
        .filter((item) => item.itemName.trim())
        .map((item) => ({
          itemName: item.itemName.trim(),
          quantity: item.quantity == null ? '' : String(item.quantity),
          unitPrice: item.unitPrice == null ? '' : String(item.unitPrice),
          printedTotal: item.printedTotal == null ? (item.totalPrice == null ? '' : String(item.totalPrice)) : String(item.printedTotal),
        }));
      if (nextLines.length === 0) {
        setReceiptError('لم يتمكن الذكاء الاصطناعي من قراءة بنود واضحة.');
        return;
      }
      setReceiptLines(nextLines);
      setSimilarDecisions({});
      setAnalysisSnapshot(JSON.stringify(result.invoiceGroups ?? result.items ?? []));
    } catch {
      setReceiptError('فشل تحليل الفاتورة. حاول بصورة أوضح.');
    }
  };

  const saveReceipt = async (confirmed: boolean) => {
    setReceiptError(null);
    const validLines = receiptLines.filter((line) => line.itemName.trim());
    if (validLines.length === 0) {
      setReceiptError('أضف مادة واحدة على الأقل.');
      return;
    }
    if (validLines.some((line) => lineTotal(line) === null)) {
      setReceiptError('أدخل اسم المادة والكمية والسعر الإفرادي لكل بند.');
      return;
    }
    if (receiptHasMismatch && !confirmed) {
      Alert.alert(
        'تأكيد فروقات الفاتورة',
        'يوجد اختلاف بين الإجمالي المطبوع والإجمالي المحسوب. راجع القيم ثم أكد الحفظ.',
        [
          { text: 'مراجعة', style: 'cancel' },
          { text: 'تأكيد وحفظ', onPress: () => saveReceipt(true) },
        ],
      );
      return;
    }
    if (similarMaterialLines.some((line) => !similarDecisions[line.index])) {
      setSimilarReviewOpen(true);
      return;
    }

    let invoicePhotoUrl: string | undefined;
    if (receiptImage) {
      try {
        const uploaded = await uploadMutation.mutateAsync({
          data: { imageBase64: receiptImage.base64, mimeType: receiptImage.type },
        });
        invoicePhotoUrl = uploaded.url;
      } catch {
        setReceiptError('فشل رفع صورة الفاتورة.');
        return;
      }
    }
    const items = validLines.map((line) => {
      const calculated = lineTotal(line)!;
      const printed = printedTotal(line);
      const difference = printed === null ? null : printed - calculated;
      const index = receiptLines.indexOf(line);
      const decision = similarDecisions[index];
      return {
        itemName: line.itemName.trim(),
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        ...(decision?.materialId ? { mergeIntoMaterialId: decision.materialId } : {}),
        updateMaterialPrice: decision?.updateMaterialPrice === true,
        printedTotal: printed,
        calculatedTotal: calculated,
        difference,
        hasMismatch: difference !== null && Math.abs(difference) > 0.01,
      };
    });
    const data: CreateWarehouseReceiptRequest = {
      receiptType,
      date: todayDateOnly(),
      supplierName: supplierName.trim() || null,
      notes: receiptNotes.trim() || null,
      invoicePhotoUrl: invoicePhotoUrl ?? null,
      printedTotal: null,
      analysisSnapshot,
      confirmed,
      items,
    };
    receiptMutation.mutate(
      { data },
      {
        onSuccess: () => {
          setReceiptLines([{ itemName: '', quantity: '', unitPrice: '', printedTotal: '' }]);
          setSupplierName('');
          setReceiptNotes('');
          setReceiptImage(null);
          setAnalysisSnapshot(null);
          setReceiptError(null);
          setSimilarDecisions({});
          setSimilarReviewOpen(false);
          setShowReceiptForm(false);
          invalidateWarehouse();
          Alert.alert('تم الحفظ', 'تمت إضافة المواد إلى رصيد المستودع.');
        },
        onError: (error: any) => setReceiptError(error.message || 'فشل حفظ التوريد.'),
      },
    );
  };

  const addIssueMaterial = (material: WarehouseMaterial) => {
    if (issueLines.some((line) => line.materialId === material.id)) return;
    setIssueLines((current) => [...current, { materialId: material.id, quantity: '' }]);
  };

  const addRestockLine = (material: WarehouseMaterial) => {
    const line: ReceiptLine = { itemName: material.name, quantity: '', unitPrice: String(material.unitPrice), printedTotal: '' };
    const blankDraft = receiptLines.length === 1
      && !receiptLines[0]!.itemName.trim()
      && !receiptLines[0]!.quantity
      && !receiptLines[0]!.unitPrice
      && !receiptLines[0]!.printedTotal;
    const lineIndex = blankDraft ? 0 : receiptLines.length;
    setReceiptLines((current) => blankDraft ? [line] : [...current, line]);
    setSimilarDecisions((current) => ({
      ...current,
      [lineIndex]: { materialId: material.id, updateMaterialPrice: false },
    }));
  };

  const updateReceiptLine = (index: number, key: keyof ReceiptLine, value: string) => {
    setReceiptLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line));
    setSimilarDecisions((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  };

  const restockFromBalance = (material: WarehouseMaterial) => {
    setSection('inputs');
    addRestockLine(material);
    setShowReceiptForm(true);
  };

  const cancelReceipt = () => {
    setReceiptLines([{ itemName: '', quantity: '', unitPrice: '', printedTotal: '' }]);
    setSupplierName('');
    setReceiptNotes('');
    setReceiptImage(null);
    setAnalysisSnapshot(null);
    setReceiptError(null);
    setSimilarDecisions({});
    setSimilarReviewOpen(false);
    setReceiptType('invoice');
    setShowReceiptForm(false);
  };

  const cancelIssue = () => {
    setIssueLines([]);
    setIssueNotes('');
    setSelectedProjectId(null);
    setIssueError(null);
    setShowIssueForm(false);
  };

  const saveIssue = () => {
    setIssueError(null);
    if (!selectedProjectId) {
      setIssueError('اختر المشروع أولًا.');
      return;
    }
    const validLines = issueLines
      .map((line) => ({ materialId: line.materialId, quantity: numberOrNull(line.quantity) }))
      .filter((line): line is { materialId: number; quantity: number } => line.quantity !== null && line.quantity > 0);
    if (validLines.length === 0) {
      setIssueError('أدخل كمية مادة واحدة على الأقل.');
      return;
    }
    const invalid = validLines.find((line) => {
      const material = materials.find((item) => item.id === line.materialId);
      return !material || line.quantity > material.available;
    });
    if (invalid) {
      const material = materials.find((item) => item.id === invalid.materialId);
      setIssueError(`الكمية المطلوبة تتجاوز الرصيد المتاح من ${material?.name ?? 'المادة'}.`);
      return;
    }
    const data: CreateWarehouseIssueRequest = {
      projectId: selectedProjectId,
      date: todayDateOnly(),
      notes: issueNotes.trim() || null,
      items: validLines,
    };
    issueMutation.mutate(
      { data },
      {
        onSuccess: () => {
          setIssueLines([]);
          setIssueNotes('');
          setSelectedProjectId(null);
          setIssueError(null);
          setShowIssueForm(false);
          invalidateWarehouse();
          Alert.alert('تم الصرف', `تم تسجيل صرف بقيمة ${formatAmount(issueTotal)} وإضافته إلى تكلفة المشروع.`);
        },
        onError: (error: any) => setIssueError(error.message || 'فشل تسجيل الصرف.'),
      },
    );
  };

  const beginEditMovement = (movement: WarehouseMovement) => {
    if (movement.type === 'receipt') {
      setEditingMovement({
        movement,
        date: movement.date,
        receiptLines: movement.items.map((item) => ({
          itemName: item.itemName,
          quantity: String(item.quantity),
          unitPrice: String(item.unitPrice),
          printedTotal: '',
        })),
        issueLines: [],
        projectId: null,
      });
    } else {
      setEditingMovement({
        movement,
        date: movement.date,
        receiptLines: [],
        issueLines: movement.items.map((item) => ({
          materialId: materials.find((material) => material.name === item.itemName)?.id ?? -1,
          quantity: String(item.quantity),
        })),
        projectId: movement.projectId,
      });
    }
  };

  const deleteMovement = (movement: WarehouseMovement) => {
    Alert.alert(
      'حذف الحركة',
      movement.type === 'issue'
        ? 'سيحذف هذا الإجراء حركة الصرف وتكلفة المشروع المرتبطة بها.'
        : 'سيُحذف سجل التوريد فقط، وستبقى عمليات الصرف وتكاليف المشاريع السابقة كما هي. لن يسمح النظام بالحذف إذا أصبح رصيد مادة سالبًا.',
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () => {
            const mutation = movement.type === 'receipt' ? deleteReceiptMutation : deleteIssueMutation;
            mutation.mutate({ id: movement.id }, {
              onSuccess: () => {
                invalidateWarehouse();
                Alert.alert('تم الحذف', 'تم تحديث رصيد المستودع.');
              },
              onError: (error: any) => Alert.alert('تعذر الحذف', error?.message || 'فشل حذف الحركة.'),
            });
          },
        },
      ],
    );
  };

  const archiveMaterial = (material: WarehouseMaterial) => {
    Alert.alert(
      'أرشفة المادة',
      `ستختفي «${material.name}» من قائمة المواد النشطة. ستبقى سجلات التوريد والصرف وتكاليف المشاريع السابقة محفوظة، ولا يمكن الأرشفة مع وجود رصيد متبقٍ.`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'أرشفة',
          style: 'destructive',
          onPress: () => archiveMaterialMutation.mutate({ id: material.id }, {
            onSuccess: () => {
              invalidateWarehouse();
              Alert.alert('تمت الأرشفة', 'أُخفيت المادة من قائمة المواد النشطة مع الاحتفاظ بسجلاتها السابقة.');
            },
            onError: (error: any) => Alert.alert('تعذرت الأرشفة', error?.message || 'فشلت أرشفة المادة.'),
          }),
        },
      ],
    );
  };

  const saveEditedMovement = () => {
    if (!editingMovement) return;
    const { movement, date } = editingMovement;
    if (!date) {
      Alert.alert('بيانات ناقصة', 'أدخل تاريخ الحركة.');
      return;
    }
    if (movement.type === 'receipt') {
      const lines = editingMovement.receiptLines.filter((line) => line.itemName.trim());
      if (!lines.length || lines.some((line) => lineTotal(line) === null)) {
        Alert.alert('بيانات ناقصة', 'أدخل اسم المادة والكمية والسعر الإفرادي لكل بند.');
        return;
      }
      const data: UpdateWarehouseReceiptRequest = {
        date,
        receiptType: movement.label === 'طلبية مورد' ? 'supplier_order' : 'invoice',
        supplierName: movement.supplierName,
        items: lines.map((line) => ({
          itemName: line.itemName.trim(),
          quantity: Number(line.quantity),
          unitPrice: Number(line.unitPrice),
          printedTotal: printedTotal(line),
        })),
        confirmed: true,
      };
      updateReceiptMutation.mutate({ id: movement.id, data }, {
        onSuccess: () => {
          setEditingMovement(null);
          invalidateWarehouse();
          Alert.alert('تم التعديل', 'تم تحديث التوريد ورصيد المواد.');
        },
        onError: (error: any) => Alert.alert('تعذر التعديل', error?.message || 'فشل تعديل التوريد.'),
      });
      return;
    }
    const projectId = editingMovement.projectId;
    const items = editingMovement.issueLines
      .filter((line) => line.materialId > 0 && numberOrNull(line.quantity) !== null && Number(line.quantity) > 0)
      .map((line) => ({ materialId: line.materialId, quantity: Number(line.quantity) }));
    if (!projectId || !items.length) {
      Alert.alert('بيانات ناقصة', 'اختر المشروع وأدخل كمية مادة واحدة على الأقل.');
      return;
    }
    const data: UpdateWarehouseIssueRequest = { projectId, date, items };
    updateIssueMutation.mutate({ id: movement.id, data }, {
      onSuccess: () => {
        setEditingMovement(null);
        invalidateWarehouse();
        Alert.alert('تم التعديل', 'تم تحديث الصرف وتكلفة المشروع والرصيد.');
      },
      onError: (error: any) => Alert.alert('تعذر التعديل', error?.message || 'فشل تعديل الصرف.'),
    });
  };

  if (isLoading) {
    return <LoadingState />;
  }

  if (isError && !summary) {
    return <ErrorState error={error} onRetry={() => { void refetch(); }} />;
  }

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      bottomOffset={20}
      refreshControl={undefined}
    >
      <View style={styles.summaryHeader}>
        <View>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>ملخص حركة المستودع</Text>
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>إجمالي قيم الإدخال والإخراج والفرق بينهما</Text>
        </View>
        <Pressable onPress={() => refetch()} style={styles.iconButton} accessibilityLabel="تحديث الحركات">
          <Feather name="refresh-cw" size={20} color={isRefetching ? colors.mutedForeground : colors.primary} />
        </Pressable>
      </View>
      <View style={styles.amountGrid}>
        <AmountCard label="مجموع المدخلات" value={summary?.totalReceivedAmount ?? 0} icon="arrow-down-left" colors={colors} />
        <AmountCard label="مجموع المخرجات" value={summary?.totalIssuedAmount ?? 0} icon="arrow-up-right" colors={colors} danger />
        <AmountCard label="الفرق" value={summary?.differenceAmount ?? 0} icon="bar-chart-2" colors={colors} />
      </View>

      {section === 'home' ? (
        <View style={styles.homeGrid}>
          {[
            { id: 'inputs' as const, label: 'المدخلات', hint: 'التوريدات وسجل المواد الواردة', icon: 'log-in' as const },
            { id: 'outputs' as const, label: 'المخرجات', hint: 'الصرف إلى المشاريع وسجل المسحوب', icon: 'log-out' as const },
          ].map((item) => (
            <Pressable key={item.id} style={[styles.homeButton, { backgroundColor: colors.primary }]} onPress={() => setSection(item.id)}>
              <Feather name={item.icon} size={26} color={colors.primaryForeground} />
              <Text style={[styles.homeLabel, { color: colors.primaryForeground }]}>{item.label}</Text>
              <Text style={[styles.homeHint, { color: colors.primaryForeground }]}>{item.hint}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <>
          <View style={styles.sectionBar}>
            <Pressable onPress={() => setSection('home')} style={[styles.outlineButtonSmall, { borderColor: colors.border }]}>
              <Feather name="arrow-right" size={16} color={colors.foreground} />
              <Text style={[styles.actionText, { color: colors.foreground }]}>رجوع</Text>
            </Pressable>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{section === 'inputs' ? 'المدخلات' : 'المخرجات'}</Text>
          </View>
          {!(section === 'inputs' ? showReceiptForm : showIssueForm) && (
            <Pressable
              style={[styles.primaryButton, { backgroundColor: colors.primary, flexDirection: 'row', gap: 8 }]}
              onPress={() => (section === 'inputs' ? setShowReceiptForm(true) : setShowIssueForm(true))}
            >
              <Feather name="plus" size={18} color={colors.primaryForeground} />
              <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>{section === 'inputs' ? 'إضافة توريد جديد' : 'إنشاء صرف جديد'}</Text>
            </Pressable>
          )}
        </>
      )}

      {section === 'inputs' && showReceiptForm ? (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إدخال توريد جديد</Text>
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>الفاتورة والطلبية يضيفان الكميات إلى الرصيد بعد الحفظ.</Text>
          <View style={styles.chipRow}>
            {[
              { id: 'invoice' as const, label: 'فاتورة مورد' },
              { id: 'supplier_order' as const, label: 'طلبية مورد' },
            ].map((item) => (
              <Pressable
                key={item.id}
                style={[styles.chip, { backgroundColor: receiptType === item.id ? colors.primary : colors.background, borderColor: receiptType === item.id ? colors.primary : colors.border }]}
                onPress={() => setReceiptType(item.id)}
              >
                <Text style={[styles.chipText, { color: receiptType === item.id ? colors.primaryForeground : colors.foreground }]}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
          <Field label="اسم المورد (اختياري)" value={supplierName} onChangeText={setSupplierName} placeholder="اسم المورد" colors={colors} />
          <Text style={[styles.label, { color: colors.foreground }]}>صورة الفاتورة</Text>
          <View style={styles.actionRow}>
            <ActionButton icon="camera" label="التقاط" onPress={() => pickInvoice(true)} colors={colors} />
            <ActionButton icon="image" label="من الهاتف" onPress={() => pickInvoice(false)} colors={colors} />
            {receiptImage && <Image source={{ uri: receiptImage.uri }} style={styles.previewImage} />}
          </View>
          {receiptImage && (
            <Pressable style={[styles.analyzeButton, { backgroundColor: colors.secondary }]} onPress={analyzeInvoice} disabled={isBusy}>
              <Feather name="zap" size={17} color={colors.primary} />
              <Text style={[styles.actionText, { color: colors.primary }]}>تحليل الفاتورة بالذكاء الاصطناعي</Text>
            </Pressable>
          )}
          <View style={styles.divider} />
          <Text style={[styles.label, { color: colors.foreground }]}>إعادة توريد مادة موجودة</Text>
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>يضيف بندًا جديدًا بنفس الاسم والسعر الحالي، ولا يغير الرصيد السابق.</Text>
          <MaterialPicker materials={materials} onPick={addRestockLine} placeholder="ابحث عن مادة لإعادة توريدها" />
          {receiptLines.map((line, index) => {
            const mismatch = lineMismatch(line);
            return (
              <View key={`receipt-line-${index}`} style={[styles.lineCard, { backgroundColor: colors.background, borderColor: mismatch ? colors.destructive : colors.border }]}>
                <View style={styles.lineHeader}>
                  <Text style={[styles.lineTitle, { color: mismatch ? colors.destructive : colors.primary }]}>البند {index + 1}{mismatch ? ' — يحتاج مراجعة' : ''}</Text>
                  {receiptLines.length > 1 && (
                    <Pressable
                      onPress={() => {
                        setReceiptLines((current) => current.filter((_, itemIndex) => itemIndex !== index));
                        setSimilarDecisions({});
                      }}
                      style={styles.iconButton}
                    >
                      <Feather name="trash-2" size={17} color={colors.destructive} />
                    </Pressable>
                  )}
                </View>
                <Field label="اسم المادة" value={line.itemName} onChangeText={(value) => updateReceiptLine(index, 'itemName', value)} placeholder="مثال: إسمنت" colors={colors} />
                <View style={styles.threeFields}>
                  <Field label="الكمية" value={line.quantity} onChangeText={(value) => updateReceiptLine(index, 'quantity', value)} placeholder="0" keyboardType="decimal-pad" colors={colors} compact />
                  <Field label="السعر الإفرادي" value={line.unitPrice} onChangeText={(value) => updateReceiptLine(index, 'unitPrice', value)} placeholder="0" keyboardType="decimal-pad" colors={colors} compact />
                  <Field label="الإجمالي المطبوع" value={line.printedTotal} onChangeText={(value) => updateReceiptLine(index, 'printedTotal', value)} placeholder="اختياري" keyboardType="decimal-pad" colors={colors} compact />
                </View>
                <Text style={[styles.calculated, { color: mismatch ? colors.destructive : colors.mutedForeground }]}>
                  الإجمالي المحسوب: {lineTotal(line) === null ? '—' : formatAmount(lineTotal(line)!)}
                  {mismatch ? ` — المطبوع: ${formatAmount(printedTotal(line)!)} (فرق يحتاج تأكيد)` : ''}
                </Text>
              </View>
            );
          })}
          <Pressable style={[styles.outlineButton, { borderColor: colors.primary }]} onPress={() => setReceiptLines((current) => [...current, { itemName: '', quantity: '', unitPrice: '', printedTotal: '' }])}>
            <Feather name="plus" size={17} color={colors.primary} />
            <Text style={[styles.actionText, { color: colors.primary }]}>إضافة مادة</Text>
          </Pressable>
          <Field label="ملاحظات" value={receiptNotes} onChangeText={setReceiptNotes} placeholder="ملاحظات اختيارية" colors={colors} multiline />
          <Text style={[styles.totalText, { color: colors.primary }]}>إجمالي التوريد المحسوب: {formatAmount(receiptTotal)}</Text>
          {receiptError && <Text style={[styles.error, { color: colors.destructive }]}>{receiptError}</Text>}
          <Pressable style={[styles.primaryButton, { backgroundColor: isBusy ? colors.muted : colors.primary }]} onPress={() => saveReceipt(false)} disabled={isBusy}>
            {isBusy ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>حفظ التوريد</Text>}
          </Pressable>
          <Pressable style={[styles.outlineButton, { borderColor: colors.border }]} onPress={cancelReceipt}>
            <Text style={[styles.actionText, { color: colors.mutedForeground }]}>إلغاء ومسح المسودة</Text>
          </Pressable>
          <Pressable style={styles.hideLink} onPress={() => setShowReceiptForm(false)}>
            <Text style={[styles.actionText, { color: colors.primary }]}>إخفاء النموذج مع حفظ المسودة</Text>
          </Pressable>
        </View>
      ) : section === 'outputs' && showIssueForm ? (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>صرف مواد إلى مشروع</Text>
          <Text style={[styles.helper, { color: colors.mutedForeground }]}>يُخصم الرصيد ويُسجل المبلغ تلقائيًا ضمن تكلفة المشروع.</Text>
          <Text style={[styles.label, { color: colors.foreground }]}>المشروع النشط</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
            {activeProjects.map((project) => (
              <Pressable key={project.id} style={[styles.projectChip, { backgroundColor: selectedProjectId === project.id ? colors.primary : colors.background, borderColor: selectedProjectId === project.id ? colors.primary : colors.border }]} onPress={() => setSelectedProjectId(project.id)}>
                <Text style={[styles.chipText, { color: selectedProjectId === project.id ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {activeProjects.length === 0 && <Text style={[styles.empty, { color: colors.mutedForeground }]}>لا توجد مشاريع نشطة متاحة.</Text>}
          <MaterialPicker
            materials={materials}
            onPick={addIssueMaterial}
            placeholder="ابحث باسم المادة لإضافتها"
            isDisabled={(material) => material.available <= 0 || issueLines.some((line) => line.materialId === material.id)}
            isSelected={(material) => issueLines.some((line) => line.materialId === material.id)}
          />
          {issueLines.map((line) => {
            const material = materials.find((item) => item.id === line.materialId);
            if (!material) return null;
            return (
              <View key={`issue-line-${line.materialId}`} style={[styles.issueLine, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.lineTitle, { color: colors.foreground }]}>{material.name}</Text>
                  <Text style={[styles.materialMeta, { color: colors.mutedForeground }]}>السعر {formatAmount(material.unitPrice)} • المتاح {material.available}</Text>
                </View>
                <TextInput value={line.quantity} onChangeText={(value) => setIssueLines((current) => current.map((item) => item.materialId === line.materialId ? { ...item, quantity: value } : item))} placeholder="الكمية" placeholderTextColor={colors.mutedForeground} keyboardType="decimal-pad" style={[styles.quantityInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]} textAlign="center" />
                <Pressable onPress={() => setIssueLines((current) => current.filter((item) => item.materialId !== line.materialId))} style={styles.iconButton}>
                  <Feather name="x" size={18} color={colors.destructive} />
                </Pressable>
              </View>
            );
          })}
          <Field label="ملاحظات" value={issueNotes} onChangeText={setIssueNotes} placeholder="ملاحظات الصرف" colors={colors} multiline />
          <Text style={[styles.totalText, { color: colors.primary }]}>إجمالي الصرف: {formatAmount(issueTotal)}</Text>
          {issueError && <Text style={[styles.error, { color: colors.destructive }]}>{issueError}</Text>}
          <Pressable style={[styles.primaryButton, { backgroundColor: issueMutation.isPending ? colors.muted : colors.primary }]} onPress={saveIssue} disabled={issueMutation.isPending}>
            {issueMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>تأكيد الصرف وتسجيل تكلفة المشروع</Text>}
          </Pressable>
          <Pressable style={[styles.outlineButton, { borderColor: colors.border }]} onPress={cancelIssue}>
            <Text style={[styles.actionText, { color: colors.mutedForeground }]}>إلغاء ومسح المسودة</Text>
          </Pressable>
          <Pressable style={styles.hideLink} onPress={() => setShowIssueForm(false)}>
            <Text style={[styles.actionText, { color: colors.primary }]}>إخفاء النموذج مع حفظ المسودة</Text>
          </Pressable>
        </View>
      ) : null}

      {section === 'inputs' && (
        <WarehouseHistory mode="receipt" movements={movements} projectOptions={projectOptions} onEdit={beginEditMovement} onDelete={deleteMovement} />
      )}
      {section === 'outputs' && (
        <WarehouseHistory mode="issue" movements={movements} projectOptions={projectOptions} onEdit={beginEditMovement} onDelete={deleteMovement} />
      )}

      <WarehouseBalances
        materials={materials}
        onRestock={restockFromBalance}
        onArchive={canChangeMaterialPrice ? archiveMaterial : undefined}
      />
      <SimilarMaterialReview
        visible={similarReviewOpen}
        lines={similarMaterialLines}
        decisions={similarDecisions}
        canChangePrice={canChangeMaterialPrice}
        onDecision={(lineIndex, decision) => setSimilarDecisions((current) => ({ ...current, [lineIndex]: decision }))}
        onClose={() => setSimilarReviewOpen(false)}
        onConfirm={() => {
          setSimilarReviewOpen(false);
          void saveReceipt(true);
        }}
      />
      <Modal visible={editingMovement !== null} transparent animationType="slide" onRequestClose={() => setEditingMovement(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>تعديل الحركة</Text>
              <Pressable onPress={() => setEditingMovement(null)} style={styles.iconButton}>
                <Feather name="x" size={20} color={colors.mutedForeground} />
              </Pressable>
            </View>
            {editingMovement && (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Field
                  label="التاريخ"
                  value={editingMovement.date}
                  onChangeText={(value) => setEditingMovement((current) => current ? { ...current, date: value } : current)}
                  placeholder="YYYY-MM-DD"
                  colors={colors}
                />
                {editingMovement.movement.type === 'receipt' ? (
                  <>
                    {editingMovement.receiptLines.map((line, index) => (
                      <View key={`edit-receipt-${index}`} style={[styles.lineCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
                        <View style={styles.lineHeader}>
                          <Text style={[styles.lineTitle, { color: colors.primary }]}>البند {index + 1}</Text>
                          <Pressable
                            onPress={() => setEditingMovement((current) => current ? {
                              ...current,
                              receiptLines: current.receiptLines.filter((_, itemIndex) => itemIndex !== index),
                            } : current)}
                            style={styles.iconButton}
                          >
                            <Feather name="trash-2" size={17} color={colors.destructive} />
                          </Pressable>
                        </View>
                        <Field label="اسم المادة" value={line.itemName} onChangeText={(value) => setEditingMovement((current) => current ? { ...current, receiptLines: current.receiptLines.map((item, itemIndex) => itemIndex === index ? { ...item, itemName: value } : item) } : current)} placeholder="اسم المادة" colors={colors} />
                        <View style={styles.threeFields}>
                          <Field label="الكمية" value={line.quantity} onChangeText={(value) => setEditingMovement((current) => current ? { ...current, receiptLines: current.receiptLines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: value } : item) } : current)} placeholder="0" keyboardType="decimal-pad" colors={colors} compact />
                          <Field label="السعر الإفرادي" value={line.unitPrice} onChangeText={(value) => setEditingMovement((current) => current ? { ...current, receiptLines: current.receiptLines.map((item, itemIndex) => itemIndex === index ? { ...item, unitPrice: value } : item) } : current)} placeholder="0" keyboardType="decimal-pad" colors={colors} compact />
                        </View>
                      </View>
                    ))}
                    <Pressable
                      style={[styles.outlineButton, { borderColor: colors.primary }]}
                      onPress={() => setEditingMovement((current) => current ? { ...current, receiptLines: [...current.receiptLines, { itemName: '', quantity: '', unitPrice: '', printedTotal: '' }] } : current)}
                    >
                      <Feather name="plus" size={17} color={colors.primary} />
                      <Text style={[styles.actionText, { color: colors.primary }]}>إضافة مادة</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Text style={[styles.label, { color: colors.foreground }]}>المشروع</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalChips}>
                      {activeProjects.map((project) => (
                        <Pressable key={project.id} style={[styles.projectChip, { backgroundColor: editingMovement.projectId === project.id ? colors.primary : colors.background, borderColor: editingMovement.projectId === project.id ? colors.primary : colors.border }]} onPress={() => setEditingMovement((current) => current ? { ...current, projectId: project.id } : current)}>
                          <Text style={[styles.chipText, { color: editingMovement.projectId === project.id ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                    {editingMovement.issueLines.map((line, index) => {
                      const material = materials.find((item) => item.id === line.materialId);
                      return (
                        <View key={`edit-issue-${index}`} style={[styles.issueLine, { backgroundColor: colors.background, borderColor: colors.border }]}>
                          <Text style={[styles.materialName, { color: colors.foreground, flex: 1 }]}>{material?.name ?? 'مادة غير متاحة'}</Text>
                          <TextInput value={line.quantity} onChangeText={(value) => setEditingMovement((current) => current ? { ...current, issueLines: current.issueLines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: value } : item) } : current)} keyboardType="decimal-pad" placeholder="الكمية" placeholderTextColor={colors.mutedForeground} style={[styles.quantityInput, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]} textAlign="center" />
                          <Pressable onPress={() => setEditingMovement((current) => current ? { ...current, issueLines: current.issueLines.filter((_, itemIndex) => itemIndex !== index) } : current)} style={styles.iconButton}>
                            <Feather name="x" size={18} color={colors.destructive} />
                          </Pressable>
                        </View>
                      );
                    })}
                  </>
                )}
                <Pressable style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={saveEditedMovement} disabled={isBusy}>
                  {isBusy ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>حفظ التعديل</Text>}
                </Pressable>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </KeyboardAwareScrollViewCompat>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  colors,
  keyboardType,
  multiline = false,
  compact = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  colors: ReturnType<typeof useColors>;
  keyboardType?: 'default' | 'decimal-pad';
  multiline?: boolean;
  compact?: boolean;
}) {
  return (
    <View style={[styles.field, compact && styles.compactField]}>
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.mutedForeground} keyboardType={keyboardType} multiline={multiline} style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }, multiline && styles.multilineInput]} textAlign="right" />
    </View>
  );
}

function ActionButton({ icon, label, onPress, colors }: { icon: 'camera' | 'image'; label: string; onPress: () => void; colors: ReturnType<typeof useColors> }) {
  return (
    <Pressable style={[styles.actionButton, { backgroundColor: colors.secondary, borderColor: colors.border }]} onPress={onPress}>
      <Feather name={icon} size={19} color={colors.primary} />
      <Text style={[styles.actionText, { color: colors.foreground }]}>{label}</Text>
    </Pressable>
  );
}

function AmountCard({ label, value, icon, danger, colors }: { label: string; value: number; icon: 'arrow-down-left' | 'arrow-up-right' | 'bar-chart-2'; danger?: boolean; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={[styles.amountCard, { backgroundColor: colors.card, borderColor: danger ? colors.destructive : colors.border }]}>
      <Feather name={icon} size={19} color={danger ? colors.destructive : colors.primary} />
      <Text style={[styles.amountValue, { color: danger ? colors.destructive : colors.foreground }]}>{formatAmount(value)}</Text>
      <Text style={[styles.amountLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, paddingBottom: 36 },
  iconButton: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center' },
  amountGrid: { flexDirection: 'row', gap: 8 },
  amountCard: { flex: 1, minHeight: 96, borderWidth: 1, borderRadius: 15, padding: 9, alignItems: 'center', justifyContent: 'center', gap: 2 },
  amountValue: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'center' },
  amountLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'center' },
  homeGrid: { flexDirection: 'row', gap: 10, marginTop: 18 },
  homeButton: { flex: 1, minHeight: 130, borderRadius: 18, padding: 14, alignItems: 'flex-end', justifyContent: 'space-between' },
  homeLabel: { fontFamily: 'Cairo_700Bold', fontSize: 20, textAlign: 'right' },
  homeHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', opacity: 0.85 },
  sectionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 4 },
  outlineButtonSmall: { minHeight: 36, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6 },
  hideLink: { alignItems: 'center', paddingVertical: 10 },
  segmented: { flexDirection: 'row', borderWidth: 1, borderRadius: 14, padding: 4, marginTop: 16, gap: 4 },
  segment: { flex: 1, minHeight: 44, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  segmentText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, marginTop: 14 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, textAlign: 'right' },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 4, lineHeight: 19 },
  chipRow: { flexDirection: 'row', gap: 8, marginVertical: 14 },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right', marginBottom: 7 },
  field: { marginBottom: 12 },
  compactField: { flex: 1 },
  fieldLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginBottom: 4 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  multilineInput: { minHeight: 72, textAlignVertical: 'top' },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  actionButton: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7 },
  actionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  previewImage: { width: 52, height: 52, borderRadius: 9, marginLeft: 'auto' },
  analyzeButton: { minHeight: 44, borderRadius: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginBottom: 10 },
  divider: { height: 1, marginVertical: 5 },
  lineCard: { borderWidth: 1, borderRadius: 12, padding: 11, marginBottom: 10 },
  lineHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  lineTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  threeFields: { flexDirection: 'row', gap: 7 },
  calculated: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  outlineButton: { minHeight: 44, borderWidth: 1, borderStyle: 'dashed', borderRadius: 10, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 7, marginBottom: 12 },
  totalText: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right', marginVertical: 6 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'right', marginBottom: 10 },
  primaryButton: { minHeight: 50, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  primaryButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  horizontalChips: { gap: 8, paddingBottom: 12 },
  projectChip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  empty: { fontFamily: 'Cairo_400Regular', textAlign: 'center', paddingVertical: 16 },
  searchBox: { minHeight: 46, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, marginBottom: 8 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  materialResult: { minHeight: 58, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  materialIcon: { width: 36, height: 36, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  materialName: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  materialMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 1 },
  issueLine: { borderWidth: 1, borderRadius: 12, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  quantityInput: { width: 84, minHeight: 42, borderWidth: 1, borderRadius: 8, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  summaryHeader: { marginTop: 16, marginBottom: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  movementHeader: { marginTop: 22, marginBottom: 8 },
  movementCard: { borderWidth: 1, borderRadius: 16, padding: 12, marginBottom: 9 },
  movementTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  movementIcon: { width: 36, height: 36, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  movementTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  movementAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  movementItems: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 10, paddingTop: 7 },
  movementItem: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', lineHeight: 19 },
  movementActions: { flexDirection: 'row', justifyContent: 'flex-start', gap: 8, marginTop: 10 },
  movementAction: { minHeight: 32, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  movementActionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  modalCard: { maxHeight: '90%', borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  balanceCard: { borderWidth: 1, borderRadius: 16, padding: 13, marginBottom: 9 },
  balanceTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  available: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  balanceStats: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, marginTop: 10, paddingTop: 9 },
  balanceStat: { flex: 1, alignItems: 'center' },
  balanceStatValue: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  balanceStatLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10 },
});