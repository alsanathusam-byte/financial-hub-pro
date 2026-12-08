import React, { useState, useMemo, useEffect } from 'react';
import {
  View, Text, StyleSheet, Pressable, ScrollView,
  TextInput, ActivityIndicator, Alert, Modal, Linking, Switch, Image,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import { dimensionSummary, formatQty, methodInfo, unitLabel } from '@/lib/siteMeasurements';
import {
  useGetProjectSummary, useCreateCost, useUploadInvoicePhoto, useAnalyzeInvoicePhoto,
  useUpdateCost, useDeleteCost,
  useTransferProjectCost,
  useExportReport, useListCraftsmen, useListUsers, useUpdateUser, useUpdateProject,
  useListCostInquiries, useCreateCostInquiry,
  useListProjectSupplierInvoices,
  useListSiteMeasurements,
  CostEntry, CostInvoiceGroup, CostItem, FormworkEntry, PourEntry, SupplierPayment,
  SupplierInvoiceSummary,
  ExportRequestReportType, ExportRequestFormat,
} from '@workspace/api-client-react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import * as ImagePicker from 'expo-image-picker';
import { prepareInvoiceImage } from '@/lib/invoiceImage';
import { useQueryClient } from '@tanstack/react-query';
import { getGetProjectSummaryQueryKey, getListProjectsQueryKey, getListUsersQueryKey, getListCostInquiriesQueryKey } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { CostDetailsModal } from '@/components/CostDetailsModal';
import { InvoiceImageViewer } from '@/components/InvoiceImageViewer';
import { SupplierPicker } from '@/components/SupplierPicker';
import { CostInquiryThread } from '@/components/CostInquiryThread';
import { WarehouseIssueModal } from '@/components/WarehouseIssueModal';

const todayDateOnly = () => format(new Date(), 'yyyy-MM-dd');

type InvoiceImage = {
  uri: string;
  base64: string;
  type: string;
};

type InvoiceLineItem = {
  id: string;
  invoiceIndex: number;
  invoiceTotal: number | null;
  itemName: string;
  quantity: string;
  unitPrice: string;
  totalPrice: string;
  printedTotal: string;
  calculatedTotal: number | null;
  difference: number | null;
  hasMismatch: boolean;
};

const INVOICE_MISMATCH_TOLERANCE = 0.01;
const MAX_INVOICE_IMAGES = 20;

const ANALYZABLE_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function toNumericInput(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

function getCalculatedLineItemTotal(item: Pick<InvoiceLineItem, 'quantity' | 'unitPrice'>): number | null {
  const quantity = parseFloat(item.quantity);
  const unitPrice = parseFloat(item.unitPrice);
  return !isNaN(quantity) && quantity >= 0 && !isNaN(unitPrice) && unitPrice >= 0
    ? quantity * unitPrice
    : null;
}

function getLineItemTotal(item: Pick<InvoiceLineItem, 'quantity' | 'unitPrice' | 'totalPrice'>): number | null {
  return getCalculatedLineItemTotal(item);
}

function getCostItemTotal(item: Pick<CostItem, 'quantity' | 'unitPrice' | 'totalPrice'>): number | null {
  if (item.quantity !== null && item.quantity >= 0 && item.unitPrice !== null && item.unitPrice >= 0) {
    return Math.round((item.quantity * item.unitPrice + Number.EPSILON) * 100) / 100;
  }
  return item.totalPrice !== null && item.totalPrice >= 0 ? item.totalPrice : null;
}

function getDeclaredLineItemTotal(item: Pick<InvoiceLineItem, 'printedTotal'>): number | null {
  const total = parseFloat(item.printedTotal);
  return !isNaN(total) && total >= 0 ? total : null;
}

function isInvoiceMismatch(actual: number, expected: number | null): boolean {
  return expected !== null && Math.abs(actual - expected) > INVOICE_MISMATCH_TOLERANCE;
}

const ROLE_LABELS: Record<string, string> = {
  formwork_supervisor: 'مسؤول الطوبار',
  pour_supervisor:     'مسؤول الصب',
  accountant:          'المحاسب',
  owner:               'المالك',
};
const MANAGED_ROLES = ['formwork_supervisor', 'pour_supervisor', 'accountant', 'owner'];
const PROJECT_STATUS_OPTIONS = [
  { value: 'active', label: 'نشط' },
  { value: 'completed', label: 'منتهي' },
  { value: 'suspended', label: 'معلّق' },
] as const;

type EditableProjectStatus = (typeof PROJECT_STATUS_OPTIONS)[number]['value'];

function projectStatusLabel(status: string): string {
  switch (status) {
    case 'active': return 'نشط';
    case 'completed': return 'منتهي';
    case 'suspended': return 'معلّق';
    case 'archived': return 'مؤرشف';
    default: return status;
  }
}

// ─── Main screen ──────────────────────────────────────────────────────
export default function ManagerProjectDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const queryClient = useQueryClient();
  const router = useRouter();
  const projectId = Number(id);

  const { data: summary, isLoading, refetch } = useGetProjectSummary(projectId);
  const { data: pendingSupplierInvoices = [] } = useListProjectSupplierInvoices(projectId);
  const { data: siteMeasurements = [], isLoading: isLoadingSiteMeasurements } = useListSiteMeasurements(projectId);
  const { data: allCraftsmen } = useListCraftsmen();
  const { data: allUsers }     = useListUsers();
  const { data: inquiries, refetch: refetchInquiries } = useListCostInquiries(projectId);

  const createCostMutation  = useCreateCost();
  const uploadPhotoMutation = useUploadInvoicePhoto();
  const analyzePhotoMutation = useAnalyzeInvoicePhoto();
  const updateCostMutation  = useUpdateCost();
  const deleteCostMutation  = useDeleteCost();
  const transferCostMutation = useTransferProjectCost();
  const updateUserMutation  = useUpdateUser();
  const updateProjectMutation = useUpdateProject();
  const exportMutation      = useExportReport();
  const createInquiryMutation = useCreateCostInquiry();

  type TabId = 'overview' | 'costs' | 'labor';
  type LaborSection = 'formworkEntries' | 'formworkCosts' | 'pourEntries' | 'manualCosts';
  const [activeTab, setActiveTab]     = useState<TabId>('overview');
  const [isAddCostMode, setIsAddCostMode] = useState(false);
  const [isAddLaborMode, setIsAddLaborMode] = useState(false);
  const [warehouseIssueModalVisible, setWarehouseIssueModalVisible] = useState(false);
  const [expandedLaborSections, setExpandedLaborSections] = useState<Record<LaborSection, boolean>>({
    formworkEntries: false,
    formworkCosts: false,
    pourEntries: false,
    manualCosts: false,
  });

  // ── Add cost form ──────────────────────────────────────────
  const [costAmount, setCostAmount]   = useState('');
  const [costDesc, setCostDesc]       = useState('');
  const [costSupplierId, setCostSupplierId] = useState<number | null>(null);
  const [costCategory, setCostCategory] = useState<'materials' | 'craftsman'>('materials');
  const [selectedCraftsmanId, setSelectedCraftsmanId] = useState<number | null>(null);
  const [costIsReturned, setCostIsReturned] = useState(false);
  const [invoiceImages, setInvoiceImages] = useState<InvoiceImage[]>([]);
  const [invoiceAnalysis, setInvoiceAnalysis] = useState<InvoiceLineItem[]>([]);
  const [invoiceAnalysisError, setInvoiceAnalysisError] = useState<string | null>(null);
  const [viewingInvoiceImages, setViewingInvoiceImages] = useState<string[] | null>(null);
  const [viewingCostDetails, setViewingCostDetails] = useState<CostEntry | null>(null);
  const [invoiceImageIndex, setInvoiceImageIndex] = useState(0);
  // qty × unit price for cost form
  const [costHasQty, setCostHasQty]       = useState(false);
  const [costQty, setCostQty]             = useState('');
  const [costUnitPrice, setCostUnitPrice] = useState('');

  // ── Add labor form ──────────────────────────────────────────
  const [laborDesc, setLaborDesc]         = useState('');
  const [laborHasQty, setLaborHasQty]     = useState(false);
  const [laborQty, setLaborQty]           = useState('');
  const [laborUnitPrice, setLaborUnitPrice] = useState('');
  const [laborAmount, setLaborAmount]     = useState('');
  const [laborIsReturned, setLaborIsReturned] = useState(false);
  const [laborError, setLaborError]       = useState<string | null>(null);

  // ── Edit cost modal ─────────────────────────────────────────
  const [editingCost, setEditingCost]       = useState<CostEntry | null>(null);
  const [editCostAmount, setEditCostAmount] = useState('');
  const [editCostDesc, setEditCostDesc]     = useState('');
  const [editCostHasQty, setEditCostHasQty] = useState(false);
  const [editCostQty, setEditCostQty]       = useState('');
  const [editCostUnitPrice, setEditCostUnitPrice] = useState('');
  const [editSupplierId, setEditSupplierId] = useState<number | null>(null);
  const [editSupplierName, setEditSupplierName] = useState('');
  const [editInvoiceGroups, setEditInvoiceGroups] = useState<CostInvoiceGroup[]>([]);
  const [editIsReturned, setEditIsReturned] = useState(false);

  // ── Visibility modal ────────────────────────────────────────
  const [visModalOpen, setVisModalOpen]     = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  // localAssigned: userId → true/false (pending save)
  const [localAssigned, setLocalAssigned]   = useState<Record<number, boolean>>({});
  const [visSaving, setVisSaving]           = useState(false);
  const [inquiryCost, setInquiryCost]       = useState<CostEntry | null>(null);
  const [inquiryMessage, setInquiryMessage] = useState('');
  const [inquiryError, setInquiryError]     = useState<string | null>(null);

  const formatJOD = (n: number) =>
    `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

  const toggleLaborSection = (section: LaborSection) => {
    setExpandedLaborSections(current => ({ ...current, [section]: !current[section] }));
  };

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(projectId) });

  const handleCreateInquiry = () => {
    if (!inquiryCost || !inquiryMessage.trim() || createInquiryMutation.isPending) return;
    setInquiryError(null);
    createInquiryMutation.mutate(
      { id: projectId, data: { costId: inquiryCost.id, message: inquiryMessage.trim() } },
      {
        onSuccess: () => {
          setInquiryCost(null);
          setInquiryMessage('');
          queryClient.invalidateQueries({ queryKey: getListCostInquiriesQueryKey(projectId) });
          refetchInquiries();
        },
        onError: (err: any) => setInquiryError(err.message || 'تعذر إرسال الاستفسار'),
      },
    );
  };

  // Other craftsmen (not طوبار or صب)
  const otherCraftsmen = useMemo(
    () => (allCraftsmen ?? []).filter(c => c.category !== 'طوبار' && c.category !== 'صب'),
    [allCraftsmen]
  );

  // Users whose visibility we manage (supervisors + accountant)
  const managedUsers = useMemo(
    () => (allUsers ?? []).filter(u => MANAGED_ROLES.includes(u.role) && u.active),
    [allUsers]
  );

  // Labor costs = costs with category 'labor'
  const laborCosts = useMemo(
    () => (summary?.costs ?? []).filter(c => c.category === 'labor'),
    [summary?.costs]
  );
  const formworkSupervisorIds = useMemo(
    () => new Set((allUsers ?? []).filter(u => u.role === 'formwork_supervisor').map(u => u.id)),
    [allUsers]
  );
  const formworkSupervisorCosts = useMemo(
    () => (summary?.costs ?? []).filter(c => formworkSupervisorIds.has(c.createdBy) && !c.movedToCosts),
    [summary?.costs, formworkSupervisorIds]
  );
  const manualLaborCosts = useMemo(
    () => laborCosts.filter(c => !formworkSupervisorIds.has(c.createdBy) && !c.movedToCosts),
    [laborCosts, formworkSupervisorIds]
  );
  const otherCosts = useMemo(
    () => (summary?.costs ?? []).filter(c =>
      c.movedToCosts || (c.category !== 'labor' && !formworkSupervisorIds.has(c.createdBy))
    ),
    [summary?.costs, formworkSupervisorIds]
  );
  const totalFormworkEntries = useMemo(
    () => (summary?.formworkEntries ?? []).filter(entry => !entry.movedToCosts).reduce(
      (total, entry) => total + entry.days * entry.dailyWage + entry.extraAmount,
      0,
    ),
    [summary?.formworkEntries]
  );
  const signedCost = (cost: CostEntry) => cost.isReturned ? -cost.amount : cost.amount;
  const totalFormworkSupervisorCosts = formworkSupervisorCosts.reduce((s, c) => s + signedCost(c), 0);
  const totalPourEntries = useMemo(
    () => (summary?.pourEntries ?? []).filter(entry => !entry.movedToCosts).reduce((total, entry) => total + entry.cost, 0),
    [summary?.pourEntries]
  );
  const totalManualLabor = manualLaborCosts.reduce((s, c) => s + signedCost(c), 0);
  const totalOtherCosts = otherCosts.reduce((s, c) => s + signedCost(c), 0);
  const totalFormworkWork = totalFormworkEntries + totalFormworkSupervisorCosts;
  const totalLabor = totalFormworkWork + totalPourEntries + totalManualLabor;

  // Computed labor total when quantity mode is on
  const computedLaborTotal = useMemo(() => {
    const q = parseFloat(laborQty);
    const u = parseFloat(laborUnitPrice);
    if (!isNaN(q) && !isNaN(u)) return q * u;
    return null;
  }, [laborQty, laborUnitPrice]);

  // Computed cost total when quantity mode is on
  const computedCostTotal = useMemo(() => {
    const q = parseFloat(costQty);
    const u = parseFloat(costUnitPrice);
    if (!isNaN(q) && q > 0 && !isNaN(u) && u > 0) return q * u;
    return null;
  }, [costQty, costUnitPrice]);

  // Computed edit cost total when edit quantity mode is on
  const computedEditCostTotal = useMemo(() => {
    const q = parseFloat(editCostQty);
    const u = parseFloat(editCostUnitPrice);
    if (!isNaN(q) && q > 0 && !isNaN(u) && u > 0) return q * u;
    return null;
  }, [editCostQty, editCostUnitPrice]);

  // ── Open visibility modal ───────────────────────────────────
  const openVisModal = () => {
    // Init local state from current user.projectIds
    const init: Record<number, boolean> = {};
    for (const u of managedUsers) {
      init[u.id] = (u.projectIds ?? []).includes(projectId);
    }
    setLocalAssigned(init);
    setVisModalOpen(true);
  };

  // ── Save visibility ─────────────────────────────────────────
  const handleSaveVisibility = async () => {
    setVisSaving(true);
    try {
      for (const u of managedUsers) {
        const currentIds: number[] = u.projectIds ?? [];
        const shouldHave = localAssigned[u.id] ?? currentIds.includes(projectId);
        const hasNow     = currentIds.includes(projectId);
        if (shouldHave === hasNow) continue; // no change

        const newIds = shouldHave
          ? [...currentIds, projectId]
          : currentIds.filter(pid => pid !== projectId);

        await updateUserMutation.mutateAsync({ id: u.id, data: { projectIds: newIds } });
      }
      queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
      setVisModalOpen(false);
    } catch {
      Alert.alert('خطأ', 'فشل حفظ التغييرات');
    } finally {
      setVisSaving(false);
    }
  };

  // ── Export ──────────────────────────────────────────────────
  const handleExport = (fmt: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'project' as ExportRequestReportType, format: fmt, projectId } },
      { onSuccess: (res) => Linking.openURL(res.url) }
    );
  };
  const handleCostExport = (fmt: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'project_costs' as ExportRequestReportType, format: fmt, projectId } },
      { onSuccess: (res) => Linking.openURL(res.url) }
    );
  };

  // ── Invoice image and AI analysis ───────────────────────────
  const addPickedInvoiceImages = async (assets: ImagePicker.ImagePickerAsset[]) => {
    const pickedImages: InvoiceImage[] = [];
    for (const asset of assets) {
      try {
        pickedImages.push(await prepareInvoiceImage(asset.uri));
      } catch {
        // Keep processing the remaining selected images.
      }
    }
    if (pickedImages.length === 0) {
      Alert.alert('تعذر تجهيز الصورة', 'اختر صورة أخرى وحاول مجددًا.');
      return;
    }
    const availableSlots = MAX_INVOICE_IMAGES - invoiceImages.length;
    if (availableSlots <= 0) {
      Alert.alert('الحد الأقصى للصور', `يمكن إدخال ${MAX_INVOICE_IMAGES} صورة فاتورة كحد أقصى.`);
      return;
    }
    if (pickedImages.length > availableSlots) {
      Alert.alert('تم بلوغ الحد الأقصى', `تمت إضافة أول ${availableSlots} صور فقط. الحد الأقصى هو ${MAX_INVOICE_IMAGES} صورة.`);
    }
    setInvoiceImages((current) => [...current, ...pickedImages.slice(0, availableSlots)].slice(0, MAX_INVOICE_IMAGES));
    setInvoiceAnalysis([]);
    setInvoiceAnalysisError(null);
  };

  const handleTakeInvoicePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('إذن الكاميرا مطلوب', 'اسمح للتطبيق باستخدام الكاميرا لالتقاط صورة الفاتورة.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true, quality: 1, base64: true,
    });
    if (!result.canceled) {
      await addPickedInvoiceImages(result.assets);
    }
  };

  const handleChooseInvoicePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('إذن الصور مطلوب', 'اسمح للتطبيق بالوصول إلى الصور لاختيار صورة الفاتورة.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      allowsMultipleSelection: true,
      selectionLimit: MAX_INVOICE_IMAGES,
      quality: 1,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (!result.canceled) {
      await addPickedInvoiceImages(result.assets);
    }
  };

  const handleAnalyzeInvoice = async () => {
    if (invoiceImages.length === 0) return;
    const unsupportedImage = invoiceImages.find((image) => !ANALYZABLE_IMAGE_TYPES.has(image.type));
    if (unsupportedImage) {
      setInvoiceAnalysisError('إحدى الصور بصيغة غير مدعومة للتحليل. اخترها بصيغة JPG أو PNG أو WEBP.');
      return;
    }
    setInvoiceAnalysisError(null);
    try {
      const result = await analyzePhotoMutation.mutateAsync({
        data: {
          images: invoiceImages.map((image) => ({
            imageBase64: image.base64,
            mimeType: image.type as 'image/jpeg' | 'image/jpg' | 'image/png' | 'image/webp',
          })),
        },
      });
      const analyzedInvoices = result.invoices?.length
        ? result.invoices
        : (result.invoiceGroups ?? []).map((group) => ({
            imageIndex: group.invoiceIndex,
            invoiceTotal: null,
            items: group.items,
          }));
       const lineItems = analyzedInvoices.flatMap((invoice) => invoice.items.map((item, index) => {
         const calculatedTotal = item.quantity !== null && item.unitPrice !== null
           ? Math.round((item.quantity * item.unitPrice + Number.EPSILON) * 100) / 100
           : null;
         const printedTotal = item.printedTotal ?? item.totalPrice;
         const difference = calculatedTotal !== null && printedTotal !== null
           ? Math.round((printedTotal - calculatedTotal + Number.EPSILON) * 100) / 100
           : null;
         return {
        id: `${Date.now()}_${invoice.imageIndex}_${index}`,
        invoiceIndex: invoice.imageIndex,
         invoiceTotal: invoice.invoiceTotal ?? null,
        itemName: item.itemName,
        quantity: item.quantity !== null ? toNumericInput(item.quantity) : '',
        unitPrice: item.unitPrice !== null ? toNumericInput(item.unitPrice) : '',
         totalPrice: calculatedTotal !== null ? toNumericInput(calculatedTotal) : '',
         printedTotal: printedTotal !== null ? toNumericInput(printedTotal) : '',
         calculatedTotal,
         difference,
         hasMismatch: difference !== null && Math.abs(difference) > INVOICE_MISMATCH_TOLERANCE,
       };
       }));
      setInvoiceAnalysis(lineItems);
      setCostHasQty(false);
      setCostQty('');
      setCostUnitPrice('');
      setCostDesc(lineItems.map((item) => item.itemName).join('، '));
    } catch {
      setInvoiceAnalysis([]);
      setInvoiceAnalysisError('تعذر تحليل الفاتورة. تأكد من وضوح الصور وحاول مرة أخرى.');
    }
  };

  const updateInvoiceLineItem = (
    id: string,
    field: keyof Omit<InvoiceLineItem, 'id'>,
    value: string,
  ) => {
    setInvoiceAnalysis((items) => items.map((item) => {
      if (item.id !== id) return item;
      const updated = { ...item, [field]: value };
       if (field === 'quantity' || field === 'unitPrice' || field === 'printedTotal') {
        const calculatedTotal = getCalculatedLineItemTotal(updated);
         const declaredTotal = getDeclaredLineItemTotal(updated);
        updated.calculatedTotal = calculatedTotal;
        updated.totalPrice = calculatedTotal === null ? '' : toNumericInput(calculatedTotal);
         updated.difference = calculatedTotal !== null && declaredTotal !== null
           ? Math.round((declaredTotal - calculatedTotal + Number.EPSILON) * 100) / 100
           : null;
         updated.hasMismatch = updated.difference !== null
           && Math.abs(updated.difference) > INVOICE_MISMATCH_TOLERANCE;
      }
      return updated;
    }));
  };

  const removeInvoiceLineItem = (id: string) => {
    setInvoiceAnalysis((items) => items.filter((item) => item.id !== id));
  };

  const addEmptyInvoiceLineItem = () => {
    setInvoiceAnalysis((items) => [...items, {
      id: `${Date.now()}_${items.length}`,
      invoiceIndex: 0,
       invoiceTotal: null,
      itemName: '',
      quantity: '',
      unitPrice: '',
      totalPrice: '',
       printedTotal: '',
      calculatedTotal: null,
      difference: null,
      hasMismatch: false,
    }]);
  };

  const invoiceItemsTotal = useMemo(() => {
    if (invoiceAnalysis.length === 0) return null;
    const validItems = invoiceAnalysis.filter((item) => item.itemName.trim());
    if (validItems.length === 0) return null;
    let total = 0;
    for (const item of validItems) {
      const itemTotal = getLineItemTotal(item);
      if (itemTotal === null) return null;
      total += itemTotal;
    }
    return total;
  }, [invoiceAnalysis]);

  const isLineItemMismatch = (item: InvoiceLineItem) => {
    const calculatedTotal = getCalculatedLineItemTotal(item);
    const declaredTotal = getDeclaredLineItemTotal(item);
    return calculatedTotal !== null && declaredTotal !== null
      && isInvoiceMismatch(calculatedTotal, declaredTotal);
  };

  // ── Add cost (materials / craftsman) ───────────────────────
  const handleAddCost = async () => {
    const validInvoiceItems = invoiceAnalysis.filter((item) => item.itemName.trim());
    if (!costDesc.trim() && validInvoiceItems.length === 0) return;
    // Determine final amount
    let finalCostAmount: number;
    if (validInvoiceItems.length > 0) {
      if (validInvoiceItems.some((item) => getLineItemTotal(item) === null)) {
        Alert.alert('بيانات ناقصة', 'أدخل الكمية والسعر الإفرادي لكل بند حتى يُحسب الإجمالي تلقائيًا.');
        return;
      }
      if (invoiceItemsTotal === null || invoiceItemsTotal <= 0) return;
      finalCostAmount = invoiceItemsTotal;
    } else if (costHasQty) {
      if (computedCostTotal === null) return; // qty/price not filled
      finalCostAmount = computedCostTotal;
    } else {
      if (!costAmount) return;
      finalCostAmount = parseFloat(costAmount);
      if (isNaN(finalCostAmount) || finalCostAmount <= 0) return;
    }

    const photoUrls: string[] = [];
    for (const image of invoiceImages) {
      try {
        const res = await uploadPhotoMutation.mutateAsync({ data: { imageBase64: image.base64, mimeType: image.type } });
        photoUrls.push(res.url);
      } catch {
        Alert.alert('فشل رفع الصور', 'تعذر رفع إحدى صور الفاتورة. حاول مرة أخرى.');
        return;
      }
    }
    // Build description — embed qty info when applicable
    const invoiceItemsDescription = validInvoiceItems.map((item) => {
      const quantityText = item.quantity && item.unitPrice ? ` (${item.quantity} × ${item.unitPrice} د.أ)` : '';
      return `${item.itemName.trim()}${quantityText}`;
    }).join('، ');
    let baseDesc = validInvoiceItems.length > 0
      ? (costDesc.trim() || invoiceItemsDescription)
      : costHasQty && computedCostTotal !== null
      ? `${costDesc.trim()} (${costQty} × ${costUnitPrice} د.أ)`
      : costDesc.trim();
    const desc = costCategory === 'craftsman' && selectedCraftsmanId
      ? `${otherCraftsmen.find(c => c.id === selectedCraftsmanId)?.name ?? ''} — ${baseDesc}`
      : baseDesc;
    const costItems = validInvoiceItems.length > 0
      ? validInvoiceItems.map((item) => {
          const quantity = parseFloat(item.quantity);
          const unitPrice = parseFloat(item.unitPrice);
          const totalPrice = getLineItemTotal(item);
          return {
            itemName: item.itemName.trim(),
            quantity: !isNaN(quantity) && quantity >= 0 ? quantity : null,
            unitPrice: !isNaN(unitPrice) && unitPrice >= 0 ? unitPrice : null,
            totalPrice,
             printedTotal: getDeclaredLineItemTotal(item),
            calculatedTotal: item.calculatedTotal,
            difference: item.difference,
            hasMismatch: item.hasMismatch,
            invoiceIndex: item.invoiceIndex,
          };
        })
      : costHasQty && computedCostTotal !== null
        ? [{
            itemName: costDesc.trim(),
            quantity: parseFloat(costQty),
            unitPrice: parseFloat(costUnitPrice),
            totalPrice: computedCostTotal,
            invoiceIndex: 0,
          }]
        : [];
    const invoiceGroups = (invoiceImages.length > 0 || costItems.length > 0)
      ? (invoiceImages.length > 0 ? invoiceImages.map((_, invoiceIndex) => {
          const items = costItems
            .filter((item) => item.invoiceIndex === invoiceIndex)
            .map(({ invoiceIndex: _index, ...item }) => item);
           const invoiceItemsTotal = items.reduce((sum, item) => sum + (item.totalPrice ?? 0), 0);
           const printedInvoiceTotal = validInvoiceItems.find((item) => item.invoiceIndex === invoiceIndex)?.invoiceTotal ?? null;
          return {
            invoiceIndex,
            invoicePhotoUrl: photoUrls[invoiceIndex] ?? null,
              invoiceTotal: printedInvoiceTotal,
            items,
              subtotal: invoiceItemsTotal,
          };
        }) : [{
          invoiceIndex: 0,
          invoicePhotoUrl: null,
           invoiceTotal: null,
          items: costItems.map(({ invoiceIndex: _index, ...item }) => item),
          subtotal: costItems.reduce((sum, item) => sum + (item.totalPrice ?? 0), 0),
        }])
      : undefined;

    createCostMutation.mutate(
      { data: {
        projectId,
        amount: finalCostAmount,
        description: desc,
        category: costCategory === 'craftsman' ? 'other_craftsman' : 'materials',
        date: todayDateOnly(),
        supplierId: costSupplierId ?? undefined,
        items: costItems.length > 0 ? costItems.map(({ invoiceIndex: _index, ...item }) => item) : undefined,
        invoiceGroups,
        invoicePhotoUrls: photoUrls.length > 0 ? photoUrls : undefined,
         isReturned: costIsReturned,
      } },
      {
        onSuccess: () => {
          setIsAddCostMode(false);
           setCostAmount(''); setCostDesc(''); setCostSupplierId(null); setCostHasQty(false); setCostIsReturned(false);
          setCostQty(''); setCostUnitPrice('');
           setInvoiceImages([]); setInvoiceAnalysis([]); setInvoiceAnalysisError(null);
          setSelectedCraftsmanId(null);
          invalidate();
        }
      }
    );
  };

  // ── Add labor cost ──────────────────────────────────────────
  const handleAddLabor = () => {
    setLaborError(null);
    if (!laborDesc.trim()) { setLaborError('الرجاء إدخال وصف البند'); return; }

    let finalAmount: number;
    if (laborHasQty) {
      if (computedLaborTotal === null) { setLaborError('الرجاء إدخال الكمية والسعر الإفرادي'); return; }
      finalAmount = computedLaborTotal;
    } else {
      finalAmount = parseFloat(laborAmount);
      if (isNaN(finalAmount) || finalAmount <= 0) { setLaborError('الرجاء إدخال مبلغ صحيح'); return; }
    }

    // Build description with qty info embedded if needed
    const desc = laborHasQty && computedLaborTotal !== null
      ? `${laborDesc.trim()} (${laborQty} × ${laborUnitPrice} د.أ)`
      : laborDesc.trim();

    createCostMutation.mutate(
      { data: { projectId, amount: finalAmount, description: desc, category: 'labor', date: todayDateOnly(), isReturned: laborIsReturned } },
      {
        onSuccess: () => {
          setIsAddLaborMode(false);
          setLaborDesc(''); setLaborHasQty(false);
           setLaborQty(''); setLaborUnitPrice(''); setLaborAmount(''); setLaborIsReturned(false);
          setLaborError(null);
          invalidate();
        },
        onError: () => setLaborError('فشل حفظ البند'),
      }
    );
  };

  // ── Edit cost ───────────────────────────────────────────────
  const openEditCost = (cost: CostEntry) => {
    setEditingCost(cost);
    setEditCostAmount(cost.amount.toString());
    setEditIsReturned(cost.isReturned);
    setEditSupplierId(cost.supplierId ?? null);
    setEditSupplierName(cost.supplierName ?? '');
    const groups = cost.invoiceGroups?.length
      ? cost.invoiceGroups
      : cost.items?.length
        ? [{
            invoiceIndex: 0,
            invoicePhotoUrl: cost.invoicePhotoUrl ?? null,
            invoiceTotal: null,
            items: cost.items,
            subtotal: cost.amount,
          }]
        : [];
    setEditInvoiceGroups(groups.map((group) => ({
      ...group,
      items: group.items.map((item) => ({ ...item })),
    })));
    // Try to parse "desc (X × Y د.أ)" pattern
    const qtyMatch = cost.description.match(/^(.*?)\s*\((\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)\s*د\.أ\)\s*$/);
    if (qtyMatch) {
      setEditCostDesc(qtyMatch[1].trim());
      setEditCostHasQty(true);
      setEditCostQty(qtyMatch[2]);
      setEditCostUnitPrice(qtyMatch[3]);
    } else {
      setEditCostDesc(cost.description);
      setEditCostHasQty(false);
      setEditCostQty('');
      setEditCostUnitPrice('');
    }
  };

  const updateEditInvoiceItem = (
    invoiceIndex: number,
    itemIndex: number,
    field: 'itemName' | 'quantity' | 'unitPrice',
    value: string,
  ) => {
    setEditInvoiceGroups((groups) => groups.map((group) => {
      if (group.invoiceIndex !== invoiceIndex) return group;
      return {
        ...group,
        items: group.items.map((item, index) => {
          if (index !== itemIndex) return item;
          if (field === 'itemName') return { ...item, itemName: value };
          const numericValue = value.trim() === '' ? null : Number(value);
          const updated = {
            ...item,
            [field]: Number.isFinite(numericValue) ? numericValue : null,
          };
           const totalPrice = updated.quantity !== null && updated.quantity >= 0
             && updated.unitPrice !== null && updated.unitPrice >= 0
             ? Math.round((updated.quantity * updated.unitPrice + Number.EPSILON) * 100) / 100
             : null;
           return { ...updated, totalPrice };
        }),
      };
    }));
  };

  const removeEditInvoiceItem = (invoiceIndex: number, itemIndex: number) => {
    setEditInvoiceGroups((groups) => groups.map((group) => (
      group.invoiceIndex === invoiceIndex
        ? { ...group, items: group.items.filter((_, index) => index !== itemIndex) }
        : group
    )));
  };

  const addEditInvoiceItem = (invoiceIndex: number) => {
    setEditInvoiceGroups((groups) => groups.map((group) => (
      group.invoiceIndex === invoiceIndex
        ? {
            ...group,
            items: [...group.items, { itemName: '', quantity: null, unitPrice: null, totalPrice: null, printedTotal: null }],
          }
        : group
    )));
  };

  const editInvoiceItemsTotal = useMemo(() => editInvoiceGroups.reduce((sum, group) => (
    sum + group.items.reduce((groupSum, item) => {
      return groupSum + (getCostItemTotal(item) ?? 0);
    }, 0)
  ), 0), [editInvoiceGroups]);

  const handleSaveCost = () => {
    if (!editingCost) return;
    const hasIncompleteInvoiceItem = editInvoiceGroups.some((group) =>
      group.items.some((item) => item.itemName.trim() && getCostItemTotal(item) === null)
    );
    if (hasIncompleteInvoiceItem) {
      Alert.alert('بيانات ناقصة', 'أدخل الكمية والسعر الإفرادي لكل بند حتى يُحسب الإجمالي تلقائيًا.');
      return;
    }
    let finalAmount: number;
    let finalDesc: string;
    if (editCostHasQty) {
      if (computedEditCostTotal === null) return;
      finalAmount = computedEditCostTotal;
      finalDesc = `${editCostDesc.trim()} (${editCostQty} × ${editCostUnitPrice} د.أ)`;
    } else {
      finalAmount = parseFloat(editCostAmount);
      if (isNaN(finalAmount) || finalAmount <= 0) return;
      finalDesc = editCostDesc.trim();
    }
     const normalizedGroups = editInvoiceGroups.length > 0
       ? editInvoiceGroups.map((group) => {
           const items = group.items
             .filter((item) => item.itemName.trim())
             .map((item) => ({
               itemName: item.itemName.trim(),
               quantity: item.quantity,
               unitPrice: item.unitPrice,
               totalPrice: getCostItemTotal(item),
               printedTotal: item.printedTotal ?? null,
             }));
           const subtotal = items.reduce((sum, item) => sum + (item.totalPrice ?? 0), 0);
           return {
             ...group,
              invoiceTotal: group.invoiceTotal ?? null,
             items,
             subtotal,
           };
         })
       : undefined;
     if (normalizedGroups?.some((group) => group.items.length > 0)) {
       finalAmount = normalizedGroups.reduce((sum, group) => sum + group.subtotal, 0);
    }
    updateCostMutation.mutate(
      {
        id: editingCost.id,
        data: {
          amount: finalAmount,
          description: finalDesc,
          supplierId: editSupplierId,
          supplierName: editSupplierName.trim() || null,
          invoiceGroups: normalizedGroups,
           isReturned: editIsReturned,
        },
      },
      { onSuccess: () => { setEditingCost(null); invalidate(); } }
    );
  };
  const handleDeleteCost = (cost: CostEntry) => {
    Alert.alert('حذف البند', `هل أنت متأكد من حذف "${cost.description}"؟`, [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'حذف', style: 'destructive', onPress: () => deleteCostMutation.mutate({ id: cost.id }, { onSuccess: invalidate }) },
    ]);
  };
  const handleTransferCost = (
    sourceType: 'formwork_entry' | 'pour_entry' | 'cost',
    sourceId: number,
    sourceLabel: string,
  ) => {
    Alert.alert(
      'نقل إلى المصاريف والفواتير',
      `سيتم نقل ${sourceLabel} إلى قائمة المصاريف والفواتير وإخراجه من إجمالي الطوبار والصب. يبقى السجل الأصلي محفوظًا للتدقيق.`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'نقل',
          onPress: () => transferCostMutation.mutate(
            { id: projectId, data: { sourceType, sourceId } },
            {
              onSuccess: () => {
                invalidate();
                setActiveTab('costs');
                Alert.alert('تم النقل', 'تمت إضافة البند إلى قائمة المصاريف والفواتير.');
              },
              onError: () => Alert.alert('خطأ', 'تعذر نقل البند. قد يكون قد نُقل بالفعل.'),
            },
          ),
        },
      ],
    );
  };

  const handleChangeProjectStatus = (status: EditableProjectStatus) => {
    if (summary?.project.status === status) {
      setStatusModalOpen(false);
      return;
    }
    updateProjectMutation.mutate(
      { id: projectId, data: { status } },
      {
        onSuccess: () => {
          setStatusModalOpen(false);
          invalidate();
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
        },
        onError: () => Alert.alert('خطأ', 'فشل تحديث حالة المشروع'),
      },
    );
  };

  if (isLoading || !summary) {
    return <View style={[s.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }

  // ── Add labor form view ─────────────────────────────────────
  if (isAddLaborMode) {
    return (
      <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={s.addContainer} bottomOffset={20}>
        <View style={s.addHeader}>
          <Text style={[s.addTitle, { color: colors.foreground }]}>إضافة بند طوبار / صب</Text>
          <Pressable onPress={() => { setIsAddLaborMode(false); setLaborError(null); }}>
            <Feather name="x" size={24} color={colors.foreground} />
          </Pressable>
        </View>

        <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {/* Description */}
          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>وصف البند *</Text>
            <TextInput
              style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
              value={laborDesc} onChangeText={setLaborDesc}
              placeholder="مثال: أعمال طوبار الدور الأول" placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          {/* Quantity toggle */}
          <View style={[s.inputGroup, s.row]}>
            <Text style={[s.label, { color: colors.foreground, marginBottom: 0, flex: 1 }]}>يتضمن كمية وسعر إفرادي؟</Text>
            <Switch
              value={laborHasQty}
              onValueChange={setLaborHasQty}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.primaryForeground}
            />
          </View>

          {laborHasQty ? (
            <>
              <View style={s.inputGroup}>
                <Text style={[s.label, { color: colors.foreground }]}>الكمية</Text>
                <TextInput
                  style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={laborQty} onChangeText={setLaborQty}
                  placeholder="مثال: 120" placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad" textAlign="right"
                />
              </View>
              <View style={s.inputGroup}>
                <Text style={[s.label, { color: colors.foreground }]}>السعر الإفرادي (د.أ)</Text>
                <TextInput
                  style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={laborUnitPrice} onChangeText={setLaborUnitPrice}
                  placeholder="مثال: 3.5" placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad" textAlign="right"
                />
              </View>
              {/* Total display */}
              <View style={[s.totalBox, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
                <Text style={[s.totalLabel, { color: colors.mutedForeground }]}>السعر الإجمالي</Text>
                <Text style={[s.totalValue, { color: colors.primary }]}>
                  {computedLaborTotal !== null ? formatJOD(computedLaborTotal) : '—'}
                </Text>
              </View>
            </>
          ) : (
            <View style={s.inputGroup}>
              <Text style={[s.label, { color: colors.foreground }]}>المبلغ المستحق (د.أ) *</Text>
              <TextInput
                style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={laborAmount} onChangeText={setLaborAmount}
                placeholder="مثال: 850" placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad" textAlign="right"
              />
            </View>
          )}

          <View style={[s.inputGroup, s.row]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.label, { color: colors.foreground, marginBottom: 0 }]}>هذا البند مرتجع</Text>
              <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: colors.mutedForeground, textAlign: 'right' }}>
                سيُخصم المبلغ من إجماليات المشروع
              </Text>
            </View>
            <Switch
              value={laborIsReturned}
              onValueChange={setLaborIsReturned}
              trackColor={{ false: colors.border, true: colors.destructive }}
              thumbColor={colors.primaryForeground}
            />
          </View>

          {laborError && <Text style={[s.errorText, { color: colors.destructive }]}>{laborError}</Text>}

          <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
            <Pressable style={[s.btn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, flex: 1 }]}
              onPress={() => { setIsAddLaborMode(false); setLaborError(null); }}>
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.foreground }}>إلغاء</Text>
            </Pressable>
            <Pressable style={[s.btn, { backgroundColor: colors.primary, flex: 2 }]}
              onPress={handleAddLabor} disabled={createCostMutation.isPending}>
              {createCostMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ البند</Text>}
            </Pressable>
          </View>
        </View>
      </KeyboardAwareScrollViewCompat>
    );
  }

  // ── Add cost form view ──────────────────────────────────────
  if (isAddCostMode) {
    return (
      <>
      <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={s.addContainer} bottomOffset={20}>
        <View style={s.addHeader}>
          <Text style={[s.addTitle, { color: colors.foreground }]}>إضافة مصروف / فاتورة</Text>
          <Pressable onPress={() => setIsAddCostMode(false)}>
            <Feather name="x" size={24} color={colors.foreground} />
          </Pressable>
        </View>

        <View style={[s.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>نوع المصروف</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[{ id: 'materials', label: 'مواد / مشتريات' }, { id: 'craftsman', label: 'أجرة صنايعي' }].map(opt => (
                <Pressable key={opt.id}
                  style={[s.chip, { flex: 1, backgroundColor: costCategory === opt.id ? colors.primary : colors.card, borderColor: costCategory === opt.id ? colors.primary : colors.border }]}
                  onPress={() => { setCostCategory(opt.id as any); setSelectedCraftsmanId(null); }}>
                  <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 14, color: costCategory === opt.id ? colors.primaryForeground : colors.foreground, textAlign: 'center' }}>{opt.label}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              style={[s.warehouseButton, { backgroundColor: colors.secondary, borderColor: colors.primary }]}
              onPress={() => setWarehouseIssueModalVisible(true)}
            >
              <Feather name="archive" size={18} color={colors.primary} />
              <Text style={[s.warehouseButtonText, { color: colors.primary }]}>توريد من المستودع</Text>
            </Pressable>
          </View>

          {costCategory === 'craftsman' && (
            <View style={s.inputGroup}>
              <Text style={[s.label, { color: colors.foreground }]}>الصنايعي</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {otherCraftsmen.map(c => (
                    <Pressable key={c.id}
                      style={[s.craftsmanChip, { backgroundColor: selectedCraftsmanId === c.id ? colors.primary : colors.card, borderColor: selectedCraftsmanId === c.id ? colors.primary : colors.border }]}
                      onPress={() => setSelectedCraftsmanId(c.id)}>
                      <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 13, color: selectedCraftsmanId === c.id ? colors.primaryForeground : colors.foreground }}>{c.name}</Text>
                      <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: selectedCraftsmanId === c.id ? colors.primaryForeground + 'CC' : colors.mutedForeground }}>{c.category}</Text>
                    </Pressable>
                  ))}
                  {otherCraftsmen.length === 0 && (
                    <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, fontSize: 13 }}>لا يوجد صنايعية. أضفهم من شاشة الصنايعية.</Text>
                  )}
                </View>
              </ScrollView>
            </View>
          )}

          <SupplierPicker value={costSupplierId} onChange={setCostSupplierId} />

          <View style={[s.inputGroup, s.row]}>
            <View style={{ flex: 1 }}>
              <Text style={[s.label, { color: colors.foreground, marginBottom: 0 }]}>هذا المصروف مرتجع</Text>
              <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: colors.mutedForeground, textAlign: 'right' }}>
                سيُخصم المبلغ من إجماليات المشروع
              </Text>
            </View>
            <Switch
              value={costIsReturned}
              onValueChange={setCostIsReturned}
              trackColor={{ false: colors.border, true: colors.destructive }}
              thumbColor={colors.primaryForeground}
            />
          </View>

          {/* Quantity toggle */}
          <View style={[s.inputGroup, s.row]}>
            <Text style={[s.label, { color: colors.foreground, marginBottom: 0, flex: 1 }]}>يتضمن كمية وسعر إفرادي؟</Text>
            <Switch
              value={costHasQty}
              onValueChange={v => { setCostHasQty(v); setCostQty(''); setCostUnitPrice(''); setCostAmount(''); }}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.primaryForeground}
            />
          </View>

          {costHasQty ? (
            <>
              <View style={s.inputGroup}>
                <Text style={[s.label, { color: colors.foreground }]}>الكمية</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={costQty} onChangeText={setCostQty}
                  placeholder="مثال: 50" placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad" textAlign="right" />
              </View>
              <View style={s.inputGroup}>
                <Text style={[s.label, { color: colors.foreground }]}>السعر الإفرادي (د.أ)</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={costUnitPrice} onChangeText={setCostUnitPrice}
                  placeholder="مثال: 12.5" placeholderTextColor={colors.mutedForeground}
                  keyboardType="decimal-pad" textAlign="right" />
              </View>
              <View style={[s.totalBox, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
                <Text style={[s.totalLabel, { color: colors.mutedForeground }]}>السعر الإجمالي</Text>
                <Text style={[s.totalValue, { color: colors.primary }]}>
                  {computedCostTotal !== null ? formatJOD(computedCostTotal) : '—'}
                </Text>
              </View>
            </>
          ) : (
            <View style={s.inputGroup}>
              <Text style={[s.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
              <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                value={costAmount} onChangeText={setCostAmount} keyboardType="decimal-pad" textAlign="right" />
            </View>
          )}

          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>الوصف / الملاحظة</Text>
            <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
              value={costDesc} onChangeText={setCostDesc} textAlign="right" />
          </View>
          <View style={s.inputGroup}>
            <Text style={[s.label, { color: colors.foreground }]}>صورة الفاتورة</Text>
            <View style={s.photoActions}>
              <Pressable
                style={[s.photoActionButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                onPress={handleTakeInvoicePhoto}
              >
                <Feather name="camera" size={22} color={colors.primary} />
                <Text style={[s.photoActionText, { color: colors.foreground }]}>التقاط صورة</Text>
              </Pressable>
              <Pressable
                style={[s.photoActionButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                onPress={handleChooseInvoicePhoto}
              >
                <Feather name="image" size={22} color={colors.primary} />
                <Text style={[s.photoActionText, { color: colors.foreground }]}>تحميل من الهاتف</Text>
              </Pressable>
            </View>
            {invoiceImages.length > 0 && (
              <>
                <Text style={[s.selectedPhotoText, { color: colors.primary }]}>
                   تم اختيار {invoiceImages.length} {invoiceImages.length === 1 ? 'صورة' : 'صور'} من أصل {MAX_INVOICE_IMAGES}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.invoiceThumbnailList}>
                  {invoiceImages.map((image, index) => (
                    <View key={`${image.uri}_${index}`} style={s.invoiceThumbnailWrap}>
                      <Pressable onPress={() => { setInvoiceImageIndex(index); setViewingInvoiceImages(invoiceImages.map((item) => item.uri)); }}>
                        <Image source={{ uri: image.uri }} style={s.invoiceThumbnail} />
                      </Pressable>
                      <Pressable
                        accessibilityLabel={`حذف الصورة ${index + 1}`}
                        style={[s.removeThumbnailButton, { backgroundColor: colors.destructive }]}
                        onPress={() => {
                          setInvoiceImages((items) => items.filter((_, itemIndex) => itemIndex !== index));
                          setInvoiceAnalysis([]);
                          setInvoiceAnalysisError(null);
                        }}
                      >
                        <Feather name="x" size={12} color={colors.primaryForeground} />
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
                <Pressable
                  style={[s.analysisButton, { backgroundColor: colors.primary }]}
                  onPress={handleAnalyzeInvoice}
                  disabled={analyzePhotoMutation.isPending}
                >
                  {analyzePhotoMutation.isPending
                    ? <ActivityIndicator color={colors.primaryForeground} />
                    : <>
                        <Feather name="zap" size={18} color={colors.primaryForeground} />
                        <Text style={[s.analysisButtonText, { color: colors.primaryForeground }]}>تحليل الفاتورة بالذكاء الاصطناعي</Text>
                      </>}
                </Pressable>
              </>
            )}
            {invoiceAnalysisError && (
              <Text style={[s.analysisMessage, { color: colors.destructive }]}>{invoiceAnalysisError}</Text>
            )}
            {invoiceAnalysis.length > 0 && (
              <View style={[s.analysisResult, { backgroundColor: colors.background, borderColor: colors.border }]}>
                <Text style={[s.analysisResultTitle, { color: colors.foreground }]}>نتيجة تحليل Gemini</Text>
                {invoiceAnalysis.map((item, index) => (
                  <React.Fragment key={item.id}>
                    {(index === 0 || invoiceAnalysis[index - 1].invoiceIndex !== item.invoiceIndex) && (
                      <View style={{ marginTop: 8, marginBottom: 2 }}>
                        <Text style={[s.invoiceGroupLabel, { color: colors.primary }]}>
                          فاتورة {item.invoiceIndex + 1}
                        </Text>
                         <Text style={[s.analysisHint, { color: colors.foreground }]}>
                           الإجمالي الظاهر على الفاتورة: {item.invoiceTotal !== null ? formatJOD(item.invoiceTotal) : 'غير واضح'}
                         </Text>
                         {(() => {
                           const groupItems = invoiceAnalysis.filter((line) => line.invoiceIndex === item.invoiceIndex);
                           const calculatedGroupTotal = groupItems.every((line) => getCalculatedLineItemTotal(line) !== null)
                             ? groupItems.reduce((sum, line) => sum + (getCalculatedLineItemTotal(line) ?? 0), 0)
                             : null;
                           const invoiceMismatch = item.invoiceTotal !== null
                             && calculatedGroupTotal !== null
                             && isInvoiceMismatch(calculatedGroupTotal, item.invoiceTotal);
                           return invoiceMismatch ? (
                             <Text style={[s.analysisHint, { color: colors.destructive }]}>
                               ⚠ مجموع البنود المحسوب {formatJOD(calculatedGroupTotal)} لا يطابق إجمالي الفاتورة.
                             </Text>
                           ) : null;
                         })()}
                      </View>
                    )}
                    <View style={[
                      s.invoiceLineItem,
                      {
                        borderColor: isLineItemMismatch(item) ? colors.destructive : colors.border,
                        backgroundColor: isLineItemMismatch(item) ? colors.destructive + '12' : 'transparent',
                        borderWidth: isLineItemMismatch(item) ? 1 : 0,
                        borderRadius: isLineItemMismatch(item) ? 8 : 0,
                        padding: isLineItemMismatch(item) ? 8 : 0,
                      },
                    ]}>
                      <View style={s.invoiceLineItemHeader}>
                        <Text style={[s.invoiceLineItemNumber, { color: isLineItemMismatch(item) ? colors.destructive : colors.primary }]}>
                          البند {index + 1}{isLineItemMismatch(item) ? ' — يحتاج مراجعة' : ''}
                        </Text>
                        <Pressable onPress={() => removeInvoiceLineItem(item.id)}>
                          <Feather name="trash-2" size={16} color={colors.destructive} />
                        </Pressable>
                      </View>
                      <TextInput
                        style={[s.input, s.invoiceLineItemName, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                        value={item.itemName}
                        onChangeText={(value) => updateInvoiceLineItem(item.id, 'itemName', value)}
                        placeholder="وصف البند"
                        placeholderTextColor={colors.mutedForeground}
                        textAlign="right"
                      />
                      <View style={s.invoiceLineItemFields}>
                        <TextInput
                          style={[s.input, s.invoiceLineItemField, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                          value={item.quantity}
                          onChangeText={(value) => updateInvoiceLineItem(item.id, 'quantity', value)}
                          placeholder="الكمية"
                          placeholderTextColor={colors.mutedForeground}
                          keyboardType="decimal-pad"
                          textAlign="right"
                        />
                        <TextInput
                          style={[s.input, s.invoiceLineItemField, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                          value={item.unitPrice}
                          onChangeText={(value) => updateInvoiceLineItem(item.id, 'unitPrice', value)}
                          placeholder="السعر الإفرادي"
                          placeholderTextColor={colors.mutedForeground}
                          keyboardType="decimal-pad"
                          textAlign="right"
                        />
                         <TextInput
                           style={[s.input, s.invoiceLineItemField, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                           value={item.printedTotal}
                           onChangeText={(value) => updateInvoiceLineItem(item.id, 'printedTotal', value)}
                           placeholder="الإجمالي على الفاتورة"
                           placeholderTextColor={colors.mutedForeground}
                           keyboardType="decimal-pad"
                           textAlign="right"
                         />
                      </View>
                      {(() => {
                        const calculatedTotal = getCalculatedLineItemTotal(item);
                         const printedTotal = getDeclaredLineItemTotal(item);
                         if (calculatedTotal === null || printedTotal === null) {
                          return (
                            <Text style={[s.analysisHint, { color: colors.mutedForeground }]}>
                               أدخل الكمية والسعر الإفرادي والإجمالي الظاهر على الفاتورة للمقارنة.
                            </Text>
                          );
                        }
                         const mismatch = isInvoiceMismatch(calculatedTotal, printedTotal);
                        return (
                           <Text style={[s.analysisHint, { color: mismatch ? colors.destructive : colors.mutedForeground }]}>
                             {mismatch
                               ? `⚠ المطبوع: ${formatJOD(printedTotal)} — المحسوب: ${formatJOD(calculatedTotal)} — يوجد اختلاف`
                               : '✓ الإجمالي المطبوع يطابق الكمية × السعر الإفرادي'}
                          </Text>
                        );
                      })()}
                    </View>
                  </React.Fragment>
                ))}
                <Pressable style={[s.addInvoiceItemButton, { borderColor: colors.primary }]} onPress={addEmptyInvoiceLineItem}>
                  <Feather name="plus" size={16} color={colors.primary} />
                  <Text style={[s.addInvoiceItemText, { color: colors.primary }]}>إضافة بند</Text>
                </Pressable>
                <Text style={[s.analysisHint, { color: colors.mutedForeground }]}>راجع القيم المعبأة قبل الحفظ.</Text>
              </View>
            )}
          </View>

          <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
            <Pressable style={[s.btn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, flex: 1 }]} onPress={() => setIsAddCostMode(false)}>
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.foreground }}>إلغاء</Text>
            </Pressable>
            <Pressable style={[s.btn, { backgroundColor: colors.primary, flex: 2 }]} onPress={handleAddCost}
              disabled={createCostMutation.isPending || uploadPhotoMutation.isPending || analyzePhotoMutation.isPending}>
              {createCostMutation.isPending || uploadPhotoMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>}
            </Pressable>
          </View>
        </View>
      </KeyboardAwareScrollViewCompat>
      <WarehouseIssueModal
        visible={warehouseIssueModalVisible}
        projectId={projectId}
        onClose={() => setWarehouseIssueModalVisible(false)}
        onSuccess={() => {
          setWarehouseIssueModalVisible(false);
          setIsAddCostMode(false);
          invalidate();
        }}
      />
      </>
    );
  }

  // ── Main view ───────────────────────────────────────────────
  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>

      {/* Header */}
      <View style={[s.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={{ flex: 1 }}>
          <Text style={[s.projectTitle, { color: colors.foreground }]}>{summary.project.name}</Text>
          <Text style={[s.projectLocation, { color: colors.mutedForeground }]}>{summary.project.location || 'لا يوجد موقع'}</Text>
          <Pressable
            style={[s.statusBtn, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}
            onPress={() => setStatusModalOpen(true)}
          >
            <Feather name="edit-3" size={12} color={colors.primary} />
            <Text style={[s.statusBtnText, { color: colors.primary }]}>الحالة: {projectStatusLabel(summary.project.status)}</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          {/* Visibility settings */}
          <Pressable style={[s.iconBtn, { borderColor: colors.border, backgroundColor: colors.background }]} onPress={openVisModal}>
            <Feather name="users" size={16} color={colors.foreground} />
          </Pressable>
          {/* Export */}
          <Pressable style={[s.exportBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="file-text" size={14} color={colors.primary} />
            <Text style={[s.exportBtnText, { color: colors.primary }]}>PDF</Text>
          </Pressable>
          <Pressable style={[s.exportBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="grid" size={14} color={colors.primary} />
            <Text style={[s.exportBtnText, { color: colors.primary }]}>Excel</Text>
          </Pressable>
        </View>
      </View>

      {/* Tabs */}
      <View style={[s.tabsContainer, { borderBottomColor: colors.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabsScroll}>
          {[
            { id: 'overview', label: 'نظرة عامة' },
            { id: 'costs',    label: 'المصاريف والفواتير' },
            { id: 'labor',    label: 'الطوبار والصب' },
          ].map(tab => (
            <Pressable key={tab.id}
              style={[s.tab, activeTab === tab.id && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
              onPress={() => setActiveTab(tab.id as TabId)}>
              <Text style={[s.tabText, { color: activeTab === tab.id ? colors.primary : colors.mutedForeground }]}>{tab.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <View style={[s.costExportBar, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[s.costExportTitle, { color: colors.foreground }]}>تصدير المصاريف والفواتير فقط</Text>
        <View style={s.costExportButtons}>
          <Pressable style={[s.exportBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={() => handleCostExport('pdf' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="file-text" size={14} color={colors.accent} />
            <Text style={[s.exportBtnText, { color: colors.accent }]}>PDF</Text>
          </Pressable>
          <Pressable style={[s.exportBtn, { borderColor: colors.border, backgroundColor: colors.background }]}
            onPress={() => handleCostExport('xlsx' as ExportRequestFormat)} disabled={exportMutation.isPending}>
            <Feather name="grid" size={14} color={colors.accent} />
            <Text style={[s.exportBtnText, { color: colors.accent }]}>Excel</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView style={s.content} contentContainerStyle={{ paddingBottom: 80 }}>

        {/* ── Overview ── */}
        {activeTab === 'overview' && (
          <View>
            <View style={s.overviewGrid}>
              {[
                { label: 'إجمالي التكاليف',       value: summary.totalCosts,     color: colors.primary },
                { label: 'أعمال مسؤول الطوبار',    value: totalFormworkWork,      color: colors.foreground },
                { label: 'أعمال مسؤول الصب',       value: totalPourEntries,       color: colors.foreground },
                { label: 'البنود اليدوية',         value: totalManualLabor,       color: colors.accent },
                { label: 'المصاريف والفواتير',     value: totalOtherCosts,        color: colors.foreground },
                { label: 'الدفعات المسددة',        value: summary.totalPayments,  color: colors.foreground },
              ].map(card => (
                <View key={card.label} style={[s.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[s.summaryLabel, { color: colors.mutedForeground }]}>{card.label}</Text>
                  <Text style={[s.summaryValue, { color: card.color }]}>{formatJOD(card.value)}</Text>
                </View>
              ))}
            </View>
            <View style={[s.projectPaymentsHeader, { borderBottomColor: colors.border }]}>
              <View>
                <Text style={[s.laborSectionTitle, { color: colors.foreground }]}>دفعات الموردين المرتبطة بالمشروع</Text>
                <Text style={[s.costsHint, { color: colors.mutedForeground }]}>
                  تظهر هنا الدفعات المصنفة على هذا المشروع فقط.
                </Text>
              </View>
              <Text style={[s.projectPaymentsTotal, { color: colors.primary }]}>
                {formatJOD((summary.supplierPayments ?? []).reduce((total, payment) => total + payment.amount, 0))}
              </Text>
            </View>
            {(summary.supplierPayments ?? []).map((payment) => (
              <ProjectSupplierPaymentRow key={payment.id} payment={payment} colors={colors} formatJOD={formatJOD} />
            ))}
            {(summary.supplierPayments ?? []).length === 0 && (
              <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد دفعات موردين مرتبطة بهذا المشروع</Text>
            )}
            <Text style={[s.laborSectionTitle, { color: colors.foreground, marginTop: 24 }]}>استفسارات المصاريف</Text>
            {(inquiries ?? []).map((inquiry) => (
              <CostInquiryThread
                key={inquiry.id}
                inquiry={inquiry}
                colors={colors}
                canReply
                onUpdated={() => refetchInquiries()}
              />
            ))}
            {(inquiries ?? []).length === 0 && (
              <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد استفسارات على المصاريف</Text>
            )}
          </View>
        )}

        {/* ── Costs (materials + craftsman) ── */}
        {activeTab === 'costs' && (
          <View>
            <Pressable style={[s.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]}
              onPress={() => setIsAddCostMode(true)}>
              <Feather name="plus-circle" size={20} color={colors.primary} />
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>إضافة مصروف / أجرة صنايعي</Text>
            </Pressable>
            <Text style={[s.costsHint, { color: colors.mutedForeground }]}>
              مصاريف مسؤول الطوبار الإضافية معروضة في تبويب الطوبار والصب مع يومياته.
            </Text>
            <View style={[s.expensesTotal, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}>
              <Text style={[s.laborTotalLabel, { color: colors.mutedForeground }]}>مجموع المصاريف والفواتير</Text>
              <Text style={[s.laborTotalValue, { color: colors.primary }]}>{formatJOD(totalOtherCosts)}</Text>
            </View>
            <View style={[s.pendingSupplierInvoices, { backgroundColor: colors.card, borderColor: colors.border, marginTop: 14 }]}>
              <View style={s.pendingSupplierHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.pendingSupplierTitle, { color: colors.foreground }]}>أكيال مهندس الموقع</Text>
                  <Text style={[s.pendingSupplierHint, { color: colors.mutedForeground }]}>
                    الكميات والأسعار المحسوبة، مع بيان الأكيال المرحّلة للمصاريف وحسابات الصنايعية.
                  </Text>
                </View>
                <Feather name="grid" size={18} color={colors.primary} />
              </View>
              {isLoadingSiteMeasurements ? (
                <ActivityIndicator color={colors.primary} />
              ) : siteMeasurements.map((measurement) => (
                <View key={measurement.id} style={[s.pendingSupplierRow, { borderColor: colors.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.pendingSupplierName, { color: colors.foreground }]}>{measurement.trade} · {measurement.title}</Text>
                    <Text style={[s.pendingSupplierHint, { color: colors.mutedForeground }]}>
                      {measurement.date}{measurement.craftsmanName ? ` · الصنايعي: ${measurement.craftsmanName}` : ''}
                    </Text>
                    {measurement.items.map((item, index) => (
                      <Text key={`${measurement.id}-${index}`} style={[s.pendingSupplierHint, { color: colors.mutedForeground }]}>
                        {item.name} ({methodInfo(item.method).short}): {dimensionSummary(item)} = {formatQty(item.calculatedQuantity)} {unitLabel(item.unit)} × {formatJOD(item.unitPrice)}
                      </Text>
                    ))}
                    {measurement.extrasTotal > 0 && (
                      <Text style={[s.pendingSupplierHint, { color: colors.mutedForeground }]}>إضافات: {formatJOD(measurement.extrasTotal)}</Text>
                    )}
                    <Text style={[s.pendingSupplierHint, { color: measurement.costId !== null ? colors.accent : colors.mutedForeground }]}>
                      {measurement.costId !== null
                        ? (measurement.craftsmanName ? 'مرحّل إلى حساب الصنايعي ومصاريف المشروع' : 'مرحّل إلى مصاريف المشروع')
                        : 'غير مرحّل'}
                    </Text>
                  </View>
                  <Text style={[s.pendingSupplierAmount, { color: colors.primary }]}>{formatJOD(measurement.total)}</Text>
                </View>
              ))}
              {!isLoadingSiteMeasurements && siteMeasurements.length === 0 && (
                <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد أكيال مدخلة لهذا المشروع.</Text>
              )}
            </View>
            {pendingSupplierInvoices.length > 0 ? (
              <View style={[s.pendingSupplierInvoices, { backgroundColor: colors.accent + '0D', borderColor: colors.accent + '55' }]}>
                <View style={s.pendingSupplierHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.pendingSupplierTitle, { color: colors.foreground }]}>
                      فواتير الموردين بانتظار المراجعة ({pendingSupplierInvoices.length})
                    </Text>
                    <Text style={[s.pendingSupplierHint, { color: colors.mutedForeground }]}>
                      لا تدخل هذه المبالغ في إجمالي مصاريف المشروع قبل اعتمادها.
                    </Text>
                  </View>
                  <Feather name="clock" size={18} color={colors.accent} />
                </View>
                {pendingSupplierInvoices.map((invoice: SupplierInvoiceSummary) => (
                  <Pressable
                    key={invoice.id}
                    onPress={() => router.push({ pathname: '/(manager)/supplier-invoice-review', params: { id: String(invoice.id) } })}
                    style={[s.pendingSupplierRow, { borderColor: colors.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[s.pendingSupplierName, { color: colors.foreground }]} numberOfLines={1}>{invoice.description}</Text>
                      <Text style={[s.pendingSupplierHint, { color: colors.mutedForeground }]}>{invoice.supplierName} • {invoice.date}</Text>
                    </View>
                    <Text style={[s.pendingSupplierAmount, { color: colors.accent }]}>{formatJOD(invoice.amount)}</Text>
                    <Feather name="chevron-left" size={17} color={colors.mutedForeground} />
                  </Pressable>
                ))}
              </View>
            ) : null}
            {otherCosts.map(cost => (
              <CostCard key={cost.id} cost={cost} colors={colors} formatJOD={formatJOD}
                onPress={() => setViewingCostDetails(cost)}
                onEdit={() => openEditCost(cost)} onDelete={() => handleDeleteCost(cost)}
                onAskInquiry={() => { setInquiryCost(cost); setInquiryMessage(''); setInquiryError(null); }}
                onViewInvoice={() => { setInvoiceImageIndex(0); setViewingInvoiceImages(invoiceUrlsForCost(cost)); }}
                editable={cost.transferSourceType !== 'formwork_entry' && cost.transferSourceType !== 'pour_entry' && cost.transferSourceType !== 'site_measurement'} />
            ))}
            {otherCosts.length === 0 && (
              <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingVertical: 32 }}>لا يوجد مصاريف</Text>
            )}
          </View>
        )}

        {/* ── Labor (طوبار & صب) ── */}
        {activeTab === 'labor' && (
          <View>
            <Pressable style={[s.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]}
              onPress={() => setIsAddLaborMode(true)}>
              <Feather name="plus-circle" size={20} color={colors.primary} />
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>إضافة بند طوبار / صب</Text>
            </Pressable>

            {/* Each source has its own total; none is included in another source. */}
            <View style={s.laborSummaryGrid}>
              {[
                { label: 'أعمال الطوبار', value: totalFormworkWork, color: colors.primary },
                { label: 'أعمال الصب', value: totalPourEntries, color: colors.accent },
                { label: 'بنود يدوية', value: totalManualLabor, color: colors.foreground },
              ].map(item => (
                <View key={item.label} style={[s.laborSummaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[s.laborSummaryLabel, { color: colors.mutedForeground }]}>{item.label}</Text>
                  <Text style={[s.laborSummaryValue, { color: item.color }]}>{formatJOD(item.value)}</Text>
                </View>
              ))}
            </View>

            <View style={[s.totalLaborStrip, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}>
              <Text style={[s.laborTotalLabel, { color: colors.mutedForeground }]}>إجمالي الطوبار والصب والبنود اليدوية</Text>
              <Text style={[s.laborTotalValue, { color: colors.primary }]}>{formatJOD(totalLabor)}</Text>
            </View>

            <Pressable
              style={[s.laborSectionHeader, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => toggleLaborSection('formworkEntries')}
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedLaborSections.formworkEntries }}
            >
              <Text style={[s.laborSectionTitle, { color: colors.foreground }]}>يوميات مسؤول الطوبار</Text>
              <Feather
                name={expandedLaborSections.formworkEntries ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={colors.mutedForeground}
              />
            </Pressable>
            {expandedLaborSections.formworkEntries && (
              <>
                {summary.formworkEntries.map(entry => (
                  <FormworkEntryCard
                    key={`formwork_${entry.id}`}
                    entry={entry}
                    colors={colors}
                    formatJOD={formatJOD}
                    onTransfer={entry.movedToCosts ? undefined : () => handleTransferCost('formwork_entry', entry.id, 'يومية الطوبار')}
                  />
                ))}
                {summary.formworkEntries.length === 0 && (
                  <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد يوميات طوبار لهذا المشروع</Text>
                )}
              </>
            )}

            <Pressable
              style={[s.laborSectionHeader, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => toggleLaborSection('formworkCosts')}
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedLaborSections.formworkCosts }}
            >
              <Text style={[s.laborSectionTitle, { color: colors.foreground }]}>مصاريف مسؤول الطوبار الإضافية</Text>
              <Feather
                name={expandedLaborSections.formworkCosts ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={colors.mutedForeground}
              />
            </Pressable>
            {expandedLaborSections.formworkCosts && (
              <>
                {formworkSupervisorCosts.map(cost => (
                  <CostCard
                    key={`supervisor_cost_${cost.id}`}
                    cost={cost}
                    colors={colors}
                    formatJOD={formatJOD}
                    onPress={() => setViewingCostDetails(cost)}
                    editable={false}
                    onTransfer={() => handleTransferCost('cost', cost.id, 'مصروف مسؤول الطوبار')}
                    onViewInvoice={() => { setInvoiceImageIndex(0); setViewingInvoiceImages(invoiceUrlsForCost(cost)); }}
                  />
                ))}
                {formworkSupervisorCosts.length === 0 && (
                  <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد مصاريف إضافية لمسؤول الطوبار</Text>
                )}
              </>
            )}

            <Pressable
              style={[s.laborSectionHeader, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => toggleLaborSection('pourEntries')}
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedLaborSections.pourEntries }}
            >
              <Text style={[s.laborSectionTitle, { color: colors.foreground }]}>أعمال مسؤول الصب</Text>
              <Feather
                name={expandedLaborSections.pourEntries ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={colors.mutedForeground}
              />
            </Pressable>
            {expandedLaborSections.pourEntries && (
              <>
                {summary.pourEntries.map(entry => (
                  <PourEntryCard
                    key={`pour_${entry.id}`}
                    entry={entry}
                    colors={colors}
                    formatJOD={formatJOD}
                    onTransfer={entry.movedToCosts ? undefined : () => handleTransferCost('pour_entry', entry.id, 'إدخال الصب')}
                  />
                ))}
                {summary.pourEntries.length === 0 && (
                  <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد إدخالات صب لهذا المشروع</Text>
                )}
              </>
            )}

            <Pressable
              style={[s.laborSectionHeader, { backgroundColor: colors.card, borderColor: colors.border }]}
              onPress={() => toggleLaborSection('manualCosts')}
              accessibilityRole="button"
              accessibilityState={{ expanded: expandedLaborSections.manualCosts }}
            >
              <Text style={[s.laborSectionTitle, { color: colors.foreground }]}>بنود يدوية أضافها المدير</Text>
              <Feather
                name={expandedLaborSections.manualCosts ? 'chevron-up' : 'chevron-down'}
                size={20}
                color={colors.mutedForeground}
              />
            </Pressable>
            {expandedLaborSections.manualCosts && (
              <>
                {manualLaborCosts.map(cost => (
                  <CostCard key={`manual_labor_${cost.id}`} cost={cost} colors={colors} formatJOD={formatJOD}
                    onPress={() => setViewingCostDetails(cost)}
                    onEdit={() => openEditCost(cost)} onDelete={() => handleDeleteCost(cost)}
                    onViewInvoice={() => { setInvoiceImageIndex(0); setViewingInvoiceImages(invoiceUrlsForCost(cost)); }}
                    onTransfer={() => handleTransferCost('cost', cost.id, 'بند يدوي')} />
                ))}
                {manualLaborCosts.length === 0 && (
                  <Text style={[s.emptyLaborText, { color: colors.mutedForeground }]}>لا توجد بنود يدوية لهذا المشروع</Text>
                )}
              </>
            )}
          </View>
        )}

      </ScrollView>

      {/* ── Edit Cost Modal ── */}
      <Modal visible={inquiryCost !== null} animationType="fade" transparent onRequestClose={() => setInquiryCost(null)}>
        <View style={s.modalOverlay}>
          <View style={[s.editModal, { backgroundColor: colors.card }]}>
            <View style={s.editModalHeader}>
              <Text style={[s.editModalTitle, { color: colors.foreground }]}>استفسار عن المصروف</Text>
              <Pressable onPress={() => setInquiryCost(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <Text style={[s.costsHint, { color: colors.mutedForeground, marginBottom: 12 }]}>
              {inquiryCost ? `${costDisplayName(inquiryCost)} — ${formatJOD(inquiryCost.amount)}` : ''}
            </Text>
            <TextInput
              value={inquiryMessage}
              onChangeText={setInquiryMessage}
              placeholder="اكتب استفسارك للمالك..."
              placeholderTextColor={colors.mutedForeground}
              multiline
              textAlign="right"
              style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border, minHeight: 110, textAlignVertical: 'top' }]}
            />
            {inquiryError && <Text style={[s.errorText, { color: colors.destructive }]}>{inquiryError}</Text>}
            <Pressable
              onPress={handleCreateInquiry}
              disabled={!inquiryMessage.trim() || createInquiryMutation.isPending}
              style={[s.btn, { backgroundColor: !inquiryMessage.trim() ? colors.muted : colors.primary, marginTop: 16 }]}
            >
              {createInquiryMutation.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>إرسال الاستفسار</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Edit Cost Modal ── */}
      <Modal visible={editingCost !== null} animationType="fade" transparent onRequestClose={() => setEditingCost(null)}>
        <View style={s.modalOverlay}>
          <View style={[s.editModal, { backgroundColor: colors.card }]}>
            <View style={s.editModalHeader}>
              <Text style={[s.editModalTitle, { color: colors.foreground }]}>تعديل البند</Text>
              <Pressable onPress={() => setEditingCost(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <ScrollView style={{ maxHeight: '82%' }} keyboardShouldPersistTaps="handled">
              <SupplierPicker
                value={editSupplierId}
                onChange={setEditSupplierId}
                label="المورد المرتبط (اختياري)"
              />
              <View style={s.inputGroup}>
                <Text style={[s.label, { color: colors.foreground }]}>اسم المورد الظاهر على المصروف</Text>
                <TextInput
                  style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editSupplierName}
                  onChangeText={(value) => {
                    setEditSupplierName(value);
                    if (editSupplierId !== null) setEditSupplierId(null);
                  }}
                  placeholder="اكتب اسم المورد"
                  placeholderTextColor={colors.mutedForeground}
                  textAlign="right"
                />
              </View>

              <View style={[s.inputGroup, s.row]}>
                <View style={{ flex: 1 }}>
                  <Text style={[s.label, { color: colors.foreground, marginBottom: 0 }]}>هذا المصروف مرتجع</Text>
                  <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 11, color: colors.mutedForeground, textAlign: 'right' }}>
                    سيُخصم المبلغ من الإجماليات
                  </Text>
                </View>
                <Switch
                  value={editIsReturned}
                  onValueChange={setEditIsReturned}
                  trackColor={{ false: colors.border, true: colors.destructive }}
                  thumbColor={colors.primaryForeground}
                />
              </View>

              {editInvoiceGroups.length === 0 && (
                <>
                  {/* Quantity toggle */}
                  <View style={[s.inputGroup, s.row]}>
                    <Text style={[s.label, { color: colors.foreground, marginBottom: 0, flex: 1 }]}>يتضمن كمية وسعر إفرادي؟</Text>
                    <Switch
                      value={editCostHasQty}
                      onValueChange={v => {
                        setEditCostHasQty(v);
                        setEditCostQty('');
                        setEditCostUnitPrice('');
                        if (v) {
                          setEditCostAmount('');
                        } else if (computedEditCostTotal !== null) {
                          setEditCostAmount(computedEditCostTotal.toString());
                        }
                      }}
                      trackColor={{ false: colors.border, true: colors.primary }}
                      thumbColor={colors.primaryForeground}
                    />
                  </View>

                  {editCostHasQty ? (
                    <>
                      <View style={s.inputGroup}>
                        <Text style={[s.label, { color: colors.foreground }]}>الكمية</Text>
                        <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                          value={editCostQty} onChangeText={setEditCostQty}
                          placeholder="مثال: 50" placeholderTextColor={colors.mutedForeground}
                          keyboardType="decimal-pad" textAlign="right" />
                      </View>
                      <View style={s.inputGroup}>
                        <Text style={[s.label, { color: colors.foreground }]}>السعر الإفرادي (د.أ)</Text>
                        <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                          value={editCostUnitPrice} onChangeText={setEditCostUnitPrice}
                          placeholder="مثال: 12.5" placeholderTextColor={colors.mutedForeground}
                          keyboardType="decimal-pad" textAlign="right" />
                      </View>
                      <View style={[s.totalBox, { backgroundColor: colors.primary + '15', borderColor: colors.primary + '40' }]}>
                        <Text style={[s.totalLabel, { color: colors.mutedForeground }]}>السعر الإجمالي</Text>
                        <Text style={[s.totalValue, { color: colors.primary }]}>
                          {computedEditCostTotal !== null ? formatJOD(computedEditCostTotal) : '—'}
                        </Text>
                      </View>
                    </>
                  ) : (
                    <View style={s.inputGroup}>
                      <Text style={[s.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
                      <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                        value={editCostAmount} onChangeText={setEditCostAmount} keyboardType="decimal-pad" textAlign="right" />
                    </View>
                  )}
                </>
              )}

              <View style={s.inputGroup}>
                <Text style={[s.label, { color: colors.foreground }]}>الوصف</Text>
                <TextInput style={[s.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
                  value={editCostDesc} onChangeText={setEditCostDesc} textAlign="right" />
              </View>

              {editInvoiceGroups.length > 0 && (
                <View style={[s.analysisResult, { backgroundColor: colors.background, borderColor: colors.border }]}>
                  <Text style={[s.analysisResultTitle, { color: colors.foreground }]}>بنود الفاتورة</Text>
                  {editInvoiceGroups.map((group) => (
                    <View key={group.invoiceIndex} style={{ marginTop: 8 }}>
                      <Text style={[s.invoiceGroupLabel, { color: colors.primary }]}>فاتورة {group.invoiceIndex + 1}</Text>
                      <Text style={[s.analysisHint, { color: colors.primary, marginBottom: 8 }]}>
                        إجمالي الفاتورة يُحسب تلقائيًا من مجموع بنودها
                      </Text>
                      {group.items.map((item, itemIndex) => (
                        <View key={`${group.invoiceIndex}_${itemIndex}`} style={[s.invoiceLineItem, { borderColor: colors.border }]}>
                          <View style={s.invoiceLineItemHeader}>
                            <Text style={[s.invoiceLineItemNumber, { color: colors.primary }]}>البند {itemIndex + 1}</Text>
                            <Pressable onPress={() => removeEditInvoiceItem(group.invoiceIndex, itemIndex)}>
                              <Feather name="trash-2" size={16} color={colors.destructive} />
                            </Pressable>
                          </View>
                          <TextInput
                            style={[s.input, s.invoiceLineItemName, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                            value={item.itemName}
                            onChangeText={(value) => updateEditInvoiceItem(group.invoiceIndex, itemIndex, 'itemName', value)}
                            placeholder="وصف البند"
                            placeholderTextColor={colors.mutedForeground}
                            textAlign="right"
                          />
                          <View style={s.invoiceLineItemFields}>
                            {(['quantity', 'unitPrice'] as const).map((field) => (
                              <TextInput
                                key={field}
                                style={[s.input, s.invoiceLineItemField, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                                value={item[field] === null || item[field] === undefined ? '' : String(item[field])}
                                onChangeText={(value) => updateEditInvoiceItem(group.invoiceIndex, itemIndex, field, value)}
                                placeholder={field === 'quantity' ? 'الكمية' : field === 'unitPrice' ? 'السعر الإفرادي' : 'الإجمالي'}
                                placeholderTextColor={colors.mutedForeground}
                                keyboardType="decimal-pad"
                                textAlign="right"
                              />
                            ))}
                            <View style={[s.input, s.invoiceLineItemField, { backgroundColor: colors.card, borderColor: colors.border, justifyContent: 'center' }]}>
                              <Text style={{ color: colors.primary, fontFamily: 'Cairo_700Bold', textAlign: 'right' }}>
                                {item.quantity !== null && item.quantity >= 0 && item.unitPrice !== null && item.unitPrice >= 0
                                  ? formatJOD(getCostItemTotal(item)!)
                                  : item.totalPrice !== null
                                    ? `محفوظ سابقًا: ${formatJOD(item.totalPrice)}`
                                    : 'يُحسب تلقائيًا'}
                              </Text>
                            </View>
                          </View>
                        </View>
                      ))}
                      <Pressable style={[s.addInvoiceItemButton, { borderColor: colors.primary }]} onPress={() => addEditInvoiceItem(group.invoiceIndex)}>
                        <Feather name="plus" size={16} color={colors.primary} />
                        <Text style={[s.addInvoiceItemText, { color: colors.primary }]}>إضافة بند</Text>
                      </Pressable>
                      <View style={[s.invoiceTotalRow, { borderTopColor: colors.border }]}>
                        <Text style={[s.analysisResultText, { color: colors.mutedForeground }]}>إجمالي الفاتورة</Text>
                        <Text style={[s.analysisResultText, { color: colors.primary }]}>
                          {formatJOD(group.items.reduce((sum, item) => sum + (getCostItemTotal(item) ?? 0), 0))}
                        </Text>
                      </View>
                    </View>
                  ))}
                  <View style={[s.invoiceTotalRow, { borderTopColor: colors.border }]}>
                    <Text style={[s.analysisResultText, { color: colors.mutedForeground }]}>المبلغ المحسوب من البنود</Text>
                    <Text style={[s.analysisResultText, { color: colors.primary }]}>{formatJOD(editInvoiceItemsTotal)}</Text>
                  </View>
                </View>
              )}

              <Pressable style={[s.btn, { backgroundColor: colors.primary, marginTop: 12 }]} onPress={handleSaveCost} disabled={updateCostMutation.isPending}>
                {updateCostMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <CostDetailsModal
        cost={viewingCostDetails}
        colors={colors}
        formatJOD={formatJOD}
        visible={viewingCostDetails !== null}
        onClose={() => setViewingCostDetails(null)}
        onEdit={viewingCostDetails?.transferSourceType === 'site_measurement' ? undefined : () => {
          if (!viewingCostDetails) return;
          const costToEdit = viewingCostDetails;
          setViewingCostDetails(null);
          openEditCost(costToEdit);
        }}
        onViewInvoice={(invoiceIndex, invoicePhotoUrl) => {
          const urls = viewingCostDetails ? invoiceUrlsForCost(viewingCostDetails) : [];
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

      {/* ── Project Status Modal ── */}
      <Modal visible={statusModalOpen} animationType="fade" transparent onRequestClose={() => setStatusModalOpen(false)}>
        <View style={s.modalOverlay}>
          <View style={[s.editModal, { backgroundColor: colors.card }]}>
            <View style={s.editModalHeader}>
              <Text style={[s.editModalTitle, { color: colors.foreground }]}>تغيير حالة المشروع</Text>
              <Pressable onPress={() => setStatusModalOpen(false)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            <Text style={[s.statusHint, { color: colors.mutedForeground }]}>اختر وضع المشروع الحالي</Text>
            {PROJECT_STATUS_OPTIONS.map(option => {
              const selected = summary.project.status === option.value;
              return (
                <Pressable
                  key={option.value}
                  style={[
                    s.statusOption,
                    {
                      backgroundColor: selected ? colors.primary + '12' : colors.background,
                      borderColor: selected ? colors.primary : colors.border,
                    },
                  ]}
                  onPress={() => handleChangeProjectStatus(option.value)}
                  disabled={updateProjectMutation.isPending}
                >
                  <Text style={[s.statusOptionText, { color: selected ? colors.primary : colors.foreground }]}>{option.label}</Text>
                  {selected ? (
                    <Feather name="check-circle" size={18} color={colors.primary} />
                  ) : (
                    <Feather name="circle" size={18} color={colors.mutedForeground} />
                  )}
                </Pressable>
              );
            })}
            {updateProjectMutation.isPending && <ActivityIndicator color={colors.primary} style={{ marginTop: 8 }} />}
          </View>
        </View>
      </Modal>

      {/* ── Visibility Modal ── */}
      <Modal visible={visModalOpen} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setVisModalOpen(false)}>
        <View style={[s.visModal, { backgroundColor: colors.background }]}>
          <View style={[s.visHeader, { borderBottomColor: colors.border }]}>
            <Text style={[s.visTitle, { color: colors.foreground }]}>تحكم في رؤية المشروع</Text>
            <Pressable onPress={() => setVisModalOpen(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <Text style={[s.visSubtitle, { color: colors.mutedForeground }]}>
            اختر من يستطيع رؤية مشروع "{summary.project.name}" على شاشته الخاصة
          </Text>

          <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}>
            {managedUsers.map(user => (
              <View key={user.id} style={[s.visRow, { borderBottomColor: colors.border }]}>
                <View style={[s.visAvatar, { backgroundColor: colors.primary + '20' }]}>
                  <Feather name="user" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.visName, { color: colors.foreground }]}>{user.name}</Text>
                  <Text style={[s.visRole, { color: colors.mutedForeground }]}>{ROLE_LABELS[user.role] ?? user.role}</Text>
                </View>
                <Switch
                  value={localAssigned[user.id] ?? (user.projectIds ?? []).includes(projectId)}
                  onValueChange={(val) => setLocalAssigned(prev => ({ ...prev, [user.id]: val }))}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.primaryForeground}
                />
              </View>
            ))}
            {managedUsers.length === 0 && (
              <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, textAlign: 'center', paddingVertical: 32 }}>
                لا يوجد مستخدمون لإدارة صلاحياتهم
              </Text>
            )}
          </ScrollView>

          <View style={{ padding: 16 }}>
            <Pressable style={[s.btn, { backgroundColor: visSaving ? colors.muted : colors.primary }]}
              onPress={handleSaveVisibility} disabled={visSaving}>
              {visSaving ? <ActivityIndicator color={colors.primaryForeground} /> : <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ التغييرات</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function invoiceUrlsForCost(cost: CostEntry): string[] {
  if (cost.invoicePhotoUrls && cost.invoicePhotoUrls.length > 0) return cost.invoicePhotoUrls;
  return cost.invoicePhotoUrl ? [cost.invoicePhotoUrl] : [];
}

// ─── Shared cost card component ───────────────────────────────────────
function transferSourceLabel(sourceType?: string | null, warehouseIssueId?: number | null): string | null {
  if (warehouseIssueId != null) return 'من صرف المستودع';
  switch (sourceType) {
    case 'formwork_entry': return 'منقول من يومية طوبار';
    case 'pour_entry': return 'منقول من إدخال صب';
    case 'cost': return 'منقول من الطوبار والصب';
    default: return null;
  }
}

function costDisplayName(cost: CostEntry): string {
  return cost.description?.trim()
    || cost.items?.find((item) => item.itemName.trim())?.itemName
    || cost.supplierName?.trim()
    || 'مصروف';
}

function costAmountLabel(cost: CostEntry, formatJOD: (n: number) => string): string {
  return cost.isReturned ? `−${formatJOD(cost.amount)}` : formatJOD(cost.amount);
}

function CostCard({ cost, colors, formatJOD, onPress, onEdit, onDelete, onTransfer, onViewInvoice, onAskInquiry, editable = true }: {
  cost: CostEntry; colors: any; formatJOD: (n: number) => string;
  onPress?: () => void; onEdit?: () => void; onDelete?: () => void; onTransfer?: () => void; onViewInvoice?: () => void; onAskInquiry?: () => void; editable?: boolean;
}) {
  const sourceLabel = cost.movedToCosts
    ? transferSourceLabel(cost.transferSourceType, cost.warehouseIssueId)
    : null;
  const invoiceUrls = invoiceUrlsForCost(cost);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={[s.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}
      accessibilityLabel="عرض تفاصيل المصروف"
    >
      <View style={s.listItemHeader}>
        <Pressable
          disabled={invoiceUrls.length === 0 || !onViewInvoice}
          onPress={onViewInvoice}
          style={{ flex: 1 }}
          accessibilityLabel={invoiceUrls.length > 0 ? 'فتح صورة الفاتورة من العنوان' : undefined}
        >
          <Text style={[s.listItemTitle, { color: colors.foreground }]} numberOfLines={1}>{costDisplayName(cost)}</Text>
        </Pressable>
        <Text style={[s.listItemAmount, { color: cost.isReturned ? colors.destructive : colors.primary }]}>
          {costAmountLabel(cost, formatJOD)}
        </Text>
      </View>
      <View style={s.listItemFooter}>
        <View style={s.costMeta}>
          <Text style={[s.listItemDate, { color: colors.mutedForeground }]}>
            {format(new Date(cost.date), 'dd MMM yyyy', { locale: ar })}
          </Text>
          {cost.supplierName?.trim() && (
            <Text style={[s.listItemSupplier, { color: colors.mutedForeground }]} numberOfLines={1}>
              {cost.supplierName.trim()}
            </Text>
          )}
        </View>
        <View style={s.costActions}>
          {sourceLabel && (
            <View style={[s.movedBadge, { backgroundColor: colors.primary + '16' }]}>
              <Feather name="check" size={12} color={colors.primary} />
              <Text style={[s.movedBadgeText, { color: colors.primary }]}>{sourceLabel}</Text>
            </View>
          )}
          {cost.isReturned && (
            <View style={[s.movedBadge, { backgroundColor: colors.destructive + '16' }]}>
              <Feather name="corner-left-up" size={12} color={colors.destructive} />
              <Text style={[s.movedBadgeText, { color: colors.destructive }]}>مرتجع — يُخصم</Text>
            </View>
          )}
          {onTransfer && !cost.movedToCosts && (
            <Pressable onPress={onTransfer} style={[s.transferBtn, { backgroundColor: colors.primary + '14', borderColor: colors.primary + '35' }]}>
              <Feather name="corner-down-left" size={14} color={colors.primary} />
              <Text style={[s.transferBtnText, { color: colors.primary }]}>نقل</Text>
            </Pressable>
          )}
          {invoiceUrlsForCost(cost).length > 0 && onViewInvoice && (
            <Pressable
              accessibilityLabel="عرض صور الفاتورة"
              onPress={onViewInvoice}
              style={[s.actionBtn, { backgroundColor: colors.primary + '1A' }]}
            >
              <Feather name="image" size={14} color={colors.primary} />
            </Pressable>
          )}
          {onAskInquiry && (
            <Pressable
              accessibilityLabel="إرسال استفسار عن المصروف"
              onPress={onAskInquiry}
              style={[s.actionBtn, { backgroundColor: colors.primary + '1A' }]}
            >
              <Feather name="message-circle" size={14} color={colors.primary} />
            </Pressable>
          )}
          {editable && (
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Pressable onPress={onEdit} style={[s.actionBtn, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="edit-2" size={14} color={colors.accent} />
            </Pressable>
            <Pressable onPress={onDelete} style={[s.actionBtn, { backgroundColor: colors.destructive + '1A' }]}>
              <Feather name="trash-2" size={14} color={colors.destructive} />
            </Pressable>
          </View>
          )}
        </View>
      </View>
        {!cost.affectsAccountBalance && (
          <View style={[s.projectOnlyBadge, { backgroundColor: colors.accent + '16' }]}>
            <Feather name="briefcase" size={12} color={colors.accent} />
            <Text style={[s.projectOnlyBadgeText, { color: colors.accent }]} numberOfLines={1}>
              على المشروع فقط · لا يخصم من رصيد المحاسب
            </Text>
          </View>
        )}
    </Pressable>
  );
}

function FormworkEntryCard({ entry, colors, formatJOD, onTransfer }: {
  entry: FormworkEntry; colors: any; formatJOD: (n: number) => string; onTransfer?: () => void;
}) {
  const total = entry.days * entry.dailyWage + entry.extraAmount;
  return (
    <View style={[s.workItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[s.workIcon, { backgroundColor: colors.primary + '18' }]}>
        <Feather name="users" size={18} color={colors.primary} />
      </View>
      <View style={s.workContent}>
        <View style={s.workHeader}>
          <Text style={[s.workTitle, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
          <Text style={[s.workAmount, { color: colors.primary }]}>{formatJOD(total)}</Text>
        </View>
        <Text style={[s.workMeta, { color: colors.mutedForeground }]}>
          {format(new Date(entry.date), 'dd MMM yyyy', { locale: ar })} • {entry.days} {entry.days === 1 ? 'يوم' : 'أيام'}
        </Text>
        <Text style={[s.workMeta, { color: colors.mutedForeground }]}>
          اليومية: {formatJOD(entry.dailyWage)}
          {entry.extraAmount > 0 ? ` • إضافي: ${formatJOD(entry.extraAmount)}` : ''}
        </Text>
        {entry.notes && <Text style={[s.workNotes, { color: colors.mutedForeground }]}>{entry.notes}</Text>}
        {entry.movedToCosts ? (
          <View style={[s.movedBadge, { backgroundColor: colors.primary + '16', alignSelf: 'flex-start', marginTop: 8 }]}>
            <Feather name="check" size={12} color={colors.primary} />
            <Text style={[s.movedBadgeText, { color: colors.primary }]}>تم النقل إلى المصاريف والفواتير</Text>
          </View>
        ) : onTransfer ? (
          <Pressable onPress={onTransfer} style={[s.workTransferBtn, { borderColor: colors.primary + '45' }]}>
            <Feather name="corner-down-left" size={14} color={colors.primary} />
            <Text style={[s.transferBtnText, { color: colors.primary }]}>نقل إلى المصاريف والفواتير</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function PourEntryCard({ entry, colors, formatJOD, onTransfer }: {
  entry: PourEntry; colors: any; formatJOD: (n: number) => string; onTransfer?: () => void;
}) {
  return (
    <View style={[s.workItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[s.workIcon, { backgroundColor: colors.accent + '18' }]}>
        <Feather name="droplet" size={18} color={colors.accent} />
      </View>
      <View style={s.workContent}>
        <View style={s.workHeader}>
          <Text style={[s.workTitle, { color: colors.foreground }]}>{entry.description}</Text>
          <Text style={[s.workAmount, { color: colors.accent }]}>{formatJOD(entry.cost)}</Text>
        </View>
        <Text style={[s.workMeta, { color: colors.mutedForeground }]}>
          {format(new Date(entry.date), 'dd MMM yyyy', { locale: ar })} • {entry.numWorkers} {entry.numWorkers === 1 ? 'عامل' : 'عمال'} • {entry.numDays} {entry.numDays === 1 ? 'يوم' : 'أيام'}
        </Text>
        {entry.movedToCosts ? (
          <View style={[s.movedBadge, { backgroundColor: colors.primary + '16', alignSelf: 'flex-start', marginTop: 8 }]}>
            <Feather name="check" size={12} color={colors.primary} />
            <Text style={[s.movedBadgeText, { color: colors.primary }]}>تم النقل إلى المصاريف والفواتير</Text>
          </View>
        ) : onTransfer ? (
          <Pressable onPress={onTransfer} style={[s.workTransferBtn, { borderColor: colors.primary + '45' }]}>
            <Feather name="corner-down-left" size={14} color={colors.primary} />
            <Text style={[s.transferBtnText, { color: colors.primary }]}>نقل إلى المصاريف والفواتير</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function ProjectSupplierPaymentRow({ payment, colors, formatJOD }: {
  payment: SupplierPayment;
  colors: any;
  formatJOD: (n: number) => string;
}) {
  return (
    <View style={[s.projectPaymentRow, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={[s.workIcon, { backgroundColor: colors.primary + '18' }]}>
        <Feather name="credit-card" size={17} color={colors.primary} />
      </View>
      <View style={s.workContent}>
        <View style={s.workHeader}>
          <Text style={[s.workTitle, { color: colors.foreground }]}>{payment.supplierName}</Text>
          <Text style={[s.workAmount, { color: colors.primary }]}>{formatJOD(payment.amount)}</Text>
        </View>
        <Text style={[s.workMeta, { color: colors.mutedForeground }]}>
          {format(new Date(`${payment.date}T12:00:00`), 'dd MMM yyyy', { locale: ar })}
          {payment.createdByName ? ` • سجّلها ${payment.createdByName}` : ''}
        </Text>
        {payment.notes ? <Text style={[s.workNotes, { color: colors.mutedForeground }]}>{payment.notes}</Text> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  center:           { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container:        { flex: 1 },
  header:           { padding: 16, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center' },
  projectTitle:     { fontFamily: 'Cairo_700Bold', fontSize: 20, marginBottom: 2 },
  projectLocation:  { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  statusBtn:        { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 4, marginTop: 8 },
  statusBtnText:    { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  iconBtn:          { width: 34, height: 34, borderRadius: 8, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  exportBtn:        { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderRadius: 8 },
  exportBtnText:    { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  costExportBar:    { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  costExportTitle:  { fontFamily: 'Cairo_600SemiBold', fontSize: 13, flex: 1 },
  costExportButtons: { flexDirection: 'row', gap: 8 },
  tabsContainer:    { borderBottomWidth: 1 },
  tabsScroll:       { paddingHorizontal: 16 },
  tab:              { paddingVertical: 14, paddingHorizontal: 12, marginRight: 8 },
  tabText:          { fontFamily: 'Cairo_600SemiBold', fontSize: 15 },
  content:          { flex: 1, padding: 16 },
  overviewGrid:     { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  summaryCard:      { width: '48%', padding: 16, borderRadius: 12, borderWidth: 1 },
  summaryLabel:     { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 8 },
  summaryValue:     { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  addBtn:           { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  warehouseButton:  { minHeight: 46, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 },
  warehouseButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  costsHint:        { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center', marginTop: -6, marginBottom: 14 },
  laborSummaryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  laborSummaryCard: { flex: 1, minWidth: '30%', padding: 12, borderRadius: 10, borderWidth: 1 },
  laborSummaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 11, marginBottom: 5 },
  laborSummaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  totalLaborStrip:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 18 },
  expensesTotal:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 16 },
  pendingSupplierInvoices: { borderWidth: 1, borderRadius: 13, padding: 12, marginBottom: 14 },
  pendingSupplierHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 7 },
  pendingSupplierTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  pendingSupplierHint: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', marginTop: 2 },
  pendingSupplierRow: { minHeight: 54, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7 },
  pendingSupplierName: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  pendingSupplierAmount: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  laborTotalLabel:  { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  laborTotalValue:  { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  laborSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, marginTop: 10 },
  laborSectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, marginTop: 8, marginBottom: 10 },
  emptyLaborText:  { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', paddingVertical: 16 },
  projectPaymentsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', borderBottomWidth: 1, paddingBottom: 8, marginTop: 24, marginBottom: 10 },
  projectPaymentsTotal: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  projectPaymentRow: { flexDirection: 'row', alignItems: 'flex-start', padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  workItem:        { flexDirection: 'row', alignItems: 'flex-start', padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 10 },
  workIcon:        { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center', marginRight: 10 },
  workContent:     { flex: 1 },
  workHeader:      { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  workTitle:       { fontFamily: 'Cairo_700Bold', fontSize: 14, flex: 1 },
  workAmount:      { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  workMeta:        { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 3 },
  workNotes:       { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 4 },
  listItem:         { padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  listItemHeader:   { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  listItemTitle:    { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, marginRight: 8 },
  listItemAmount:   { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  listItemFooter:   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  costMeta:         { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 },
  listItemDate:     { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  listItemSupplier: { fontFamily: 'Cairo_400Regular', fontSize: 13, flexShrink: 1 },
  actionBtn:        { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  costActions:      { flexDirection: 'row', alignItems: 'center', gap: 8 },
  transferBtn:      { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, borderWidth: 1 },
  workTransferBtn:  { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, marginTop: 9, paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  transferBtnText:  { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  movedBadge:       { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
  movedBadgeText:   { fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  projectOnlyBadge: { alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 4, marginTop: 7, borderRadius: 8 },
  projectOnlyBadgeText: { flexShrink: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  // Add forms
  addContainer:     { padding: 16 },
  addHeader:        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  addTitle:         { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  card:             { borderWidth: 1, borderRadius: 16, padding: 16 },
  inputGroup:       { marginBottom: 16 },
  row:              { flexDirection: 'row', alignItems: 'center' },
  label:            { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input:            { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  chip:             { borderWidth: 1, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
  craftsmanChip:    { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10, alignItems: 'center', minWidth: 80 },
  photoActions:     { flexDirection: 'row', gap: 10 },
  photoActionButton: { flex: 1, minHeight: 82, borderWidth: 1, borderRadius: 10, justifyContent: 'center', alignItems: 'center', gap: 7 },
  photoActionText:  { fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'center' },
  selectedPhoto:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderRadius: 9, padding: 10, marginTop: 10 },
  selectedPhotoText: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  invoiceThumbnailList: { gap: 10, paddingVertical: 10 },
  invoiceThumbnailWrap: { position: 'relative' },
  invoiceThumbnail: { width: 76, height: 76, borderRadius: 8, backgroundColor: '#00000012' },
  removeThumbnailButton: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  analysisButton:   { minHeight: 48, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10 },
  analysisButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  analysisMessage: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center', marginTop: 8 },
  analysisResult:  { borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 10, gap: 4 },
  analysisResultTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginBottom: 2 },
  analysisResultText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'left' },
  invoiceGroupLabel: { fontFamily: 'Cairo_700Bold', fontSize: 13, marginTop: 8, marginBottom: 2 },
  analysisHint:    { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 3, textAlign: 'left' },
  invoiceLineItem: { borderBottomWidth: 1, paddingBottom: 10, marginBottom: 8, gap: 8 },
  invoiceLineItemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  invoiceLineItemNumber: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  invoiceLineItemName: { height: 42, fontSize: 13 },
  invoiceLineItemFields: { flexDirection: 'row', gap: 6 },
  invoiceLineItemField: { flex: 1, height: 42, paddingHorizontal: 8, fontSize: 12 },
  addInvoiceItemButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderRadius: 8, borderStyle: 'dashed', paddingVertical: 9, marginTop: 2 },
  addInvoiceItemText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  invoiceTotalRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, paddingTop: 10, marginTop: 8 },
  btn:              { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  totalBox:         { borderWidth: 1, borderRadius: 10, padding: 14, marginBottom: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel:       { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  totalValue:       { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  errorText:        { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', marginBottom: 12 },
  // Edit modal
  modalOverlay:     { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 20 },
  editModal:        { width: '100%', maxWidth: 480, borderRadius: 16, padding: 20 },
  editModalHeader:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  editModalTitle:   { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  statusHint:       { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 12 },
  statusOption:     { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 13, marginBottom: 8 },
  statusOptionText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  // Visibility modal
  visModal:         { flex: 1 },
  visHeader:        { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  visTitle:         { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  visSubtitle:      { fontFamily: 'Cairo_400Regular', fontSize: 13, paddingHorizontal: 16, paddingVertical: 12 },
  visRow:           { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  visAvatar:        { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  visName:          { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  visRole:          { fontFamily: 'Cairo_400Regular', fontSize: 12 },
});
