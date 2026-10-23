import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListSupplierPortalInvoicesQueryKey,
  useCreateSupplierPortalInvoice,
  useListSupplierPortalInvoices,
  useListSupplierPortalProjects,
  useUploadInvoicePhoto,
} from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { prepareInvoiceImage } from '@/lib/invoiceImage';

const MAX_INVOICE_IMAGES = 10;
type PreparedImage = Awaited<ReturnType<typeof prepareInvoiceImage>>;
type DraftItem = { id: string; name: string; quantity: string; unitPrice: string; printedTotal: string };

function todayDateOnly() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function SupplierPortalScreen() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const { data: projects, isLoading: projectsLoading, isError: projectsError, refetch: refetchProjects } = useListSupplierPortalProjects();
  const { data: invoices, isLoading: invoicesLoading, isError: invoicesError, refetch: refetchInvoices } = useListSupplierPortalInvoices();
  const createInvoice = useCreateSupplierPortalInvoice();
  const uploadPhoto = useUploadInvoicePhoto();
  const [formOpen, setFormOpen] = useState(false);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [date, setDate] = useState(todayDateOnly());
  const [description, setDescription] = useState('');
  const [printedInvoiceTotal, setPrintedInvoiceTotal] = useState('');
  const [items, setItems] = useState<DraftItem[]>([{ id: 'line-0', name: '', quantity: '1', unitPrice: '', printedTotal: '' }]);
  const [images, setImages] = useState<PreparedImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const saving = createInvoice.isPending || uploadPhoto.isPending;
  const supplierActions = (invoices ?? []).reduce((sum, invoice) => sum + invoice.supplierActionCount, 0);

  const previewTotal = useMemo(() => items.reduce((sum, item) => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    return item.name.trim() && quantity > 0 && unitPrice >= 0 && Number.isFinite(quantity * unitPrice)
      ? sum + quantity * unitPrice
      : sum;
  }, 0), [items]);

  const resetForm = () => {
    setProjectId(null);
    setDate(todayDateOnly());
    setDescription('');
    setPrintedInvoiceTotal('');
    setItems([{ id: `line-${Date.now()}`, name: '', quantity: '1', unitPrice: '', printedTotal: '' }]);
    setImages([]);
    setError(null);
  };

  const openForm = () => {
    resetForm();
    setFormOpen(true);
  };

  const pickImages = async (camera = false) => {
    let permission: ImagePicker.PermissionResponse;
    try {
      permission = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر طلب إذن الصور. يمكنك متابعة إدخال الفاتورة دون صورة.');
      return;
    }
    if (!permission.granted) {
      const capability = camera ? 'الكاميرا' : 'الصور';
      Alert.alert(
        `إذن ${capability} غير متاح`,
        `يمكنك متابعة الفاتورة الحالية دون صورة. ولإرفاق صورة، فعّل إذن ${capability} من إعدادات التطبيق.`,
        [
          { text: 'متابعة دون صورة', style: 'cancel' },
          { text: 'فتح الإعدادات', onPress: () => { void Linking.openSettings(); } },
        ],
      );
      return;
    }
    try {
      const result = camera
        ? await ImagePicker.launchCameraAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: true,
            quality: 1,
          })
        : await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: false,
            allowsMultipleSelection: true,
            selectionLimit: Math.max(1, MAX_INVOICE_IMAGES - images.length),
            quality: 1,
            preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
          });
      if (result.canceled) return;
      const remaining = MAX_INVOICE_IMAGES - images.length;
      const prepared = await Promise.all(result.assets.slice(0, remaining).map((asset) => prepareInvoiceImage(asset.uri)));
      setImages((current) => [...current, ...prepared].slice(0, MAX_INVOICE_IMAGES));
    } catch (err) {
      setError(err instanceof Error ? `تعذر إرفاق الصورة: ${err.message}` : 'تعذر إرفاق الصورة. بيانات الفاتورة الحالية ما زالت محفوظة.');
    }
  };

  const updateItem = (id: string, key: keyof Omit<DraftItem, 'id'>, value: string) => {
    setItems((current) => current.map((item) => item.id === id ? { ...item, [key]: value } : item));
  };

  const submitInvoice = async () => {
    setError(null);
    if (!projectId) {
      setError('اختر المشروع الذي تخصه الفاتورة.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !description.trim()) {
      setError('أدخل تاريخ الفاتورة ووصفها.');
      return;
    }
    const validItems = items.filter((item) => item.name.trim());
    if (!validItems.length || validItems.some((item) => {
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.unitPrice);
      return !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPrice) || unitPrice < 0;
    })) {
      setError('أدخل اسمًا وكمية وسعرًا صحيحًا لكل بند.');
      return;
    }
    if (previewTotal <= 0) {
      setError('يجب أن يكون إجمالي بنود الفاتورة أكبر من صفر.');
      return;
    }
    try {
      const photoUrls: string[] = [];
      for (const image of images) {
        const uploaded = await uploadPhoto.mutateAsync({
          data: { imageBase64: image.base64, mimeType: image.type },
        });
        photoUrls.push(uploaded.url);
      }
      await createInvoice.mutateAsync({
        data: {
          projectId,
          date,
          description: description.trim(),
          invoicePhotoUrls: photoUrls,
          invoiceGroups: [{
            invoiceTotal: printedInvoiceTotal.trim() ? Number(printedInvoiceTotal) : null,
            items: validItems.map((item) => ({
              itemName: item.name.trim(),
              quantity: Number(item.quantity),
              unitPrice: Number(item.unitPrice),
              ...(item.printedTotal.trim() ? { printedTotal: Number(item.printedTotal) } : {}),
            })),
          }],
        },
      });
      await queryClient.invalidateQueries({ queryKey: getListSupplierPortalInvoicesQueryKey() });
      setFormOpen(false);
      resetForm();
      Alert.alert('تم الإرسال', 'أُرسلت الفاتورة للمدير، ولن تدخل مصاريف المشروع قبل اعتمادها.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الفاتورة.');
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/login');
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={styles.headerIdentity}>
          <View style={[styles.avatar, { backgroundColor: colors.primary + '1A' }]}>
            <Feather name="truck" size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.greeting, { color: colors.mutedForeground }]}>بوابة المورد</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>{user?.name ?? 'المورد'}</Text>
          </View>
        </View>
        <Pressable onPress={handleLogout} accessibilityRole="button" accessibilityLabel="تسجيل الخروج">
          <Feather name="log-out" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      <KeyboardAwareScrollViewCompat contentContainerStyle={styles.content} bottomOffset={16}>
        <View style={[styles.introCard, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '35' }]}>
          <Text style={[styles.introTitle, { color: colors.foreground }]}>فواتير مشاريعك</Text>
          <Text style={[styles.introText, { color: colors.mutedForeground }]}>
            أرسل الفاتورة للمراجعة. تظهر في حساب المشروع بعد اعتماد المدير فقط.
          </Text>
        </View>

        <Pressable
          style={[styles.primaryButton, { backgroundColor: colors.primary }]}
          onPress={openForm}
          disabled={!projects?.length}
        >
          <Feather name="plus-circle" size={20} color={colors.primaryForeground} />
          <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>إضافة فاتورة</Text>
        </Pressable>

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>فواتيري</Text>
          <Text style={[styles.sectionCount, { color: colors.mutedForeground }]}>{invoices?.length ?? 0}</Text>
        </View>
        {supplierActions > 0 && (
          <View style={[styles.actionBanner, { backgroundColor: colors.accent + '18', borderColor: colors.accent }]}>
            <Feather name="bell" size={18} color={colors.accent} />
            <Text style={[styles.actionBannerText, { color: colors.foreground }]}>
              لديك {supplierActions} طلب سعر يحتاج إلى ردك
            </Text>
          </View>
        )}
        {invoicesLoading || projectsLoading ? (
          <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 28 }} />
        ) : (projectsError && !projects) || (invoicesError && !invoices) ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.destructive }]}>
            <Feather name="wifi-off" size={24} color={colors.destructive} />
            <Text style={[styles.emptyText, { color: colors.foreground }]}>تعذر تحميل الفواتير. تحقق من الاتصال.</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => { void refetchProjects(); void refetchInvoices(); }}
              style={{ minHeight: 44, paddingHorizontal: 20, borderRadius: 10, justifyContent: 'center', backgroundColor: colors.primary, marginTop: 8 }}
            >
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>إعادة المحاولة</Text>
            </Pressable>
          </View>
        ) : !projects?.length ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="briefcase" size={24} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>لم يخصص المدير مشاريع نشطة لحسابك بعد.</Text>
          </View>
        ) : !invoices?.length ? (
          <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="file-text" size={24} color={colors.mutedForeground} />
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>لم ترسل فواتير بعد.</Text>
          </View>
        ) : invoices.map((invoice) => (
          <Pressable
            key={invoice.id}
            onPress={() => router.push({ pathname: '/(supplier)/invoice/[id]', params: { id: String(invoice.id) } })}
            style={[styles.invoiceCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <View style={[styles.statusIcon, { backgroundColor: invoice.status === 'approved' ? '#10B9811A' : '#F59E0B1A' }]}>
              <Feather name={invoice.status === 'approved' ? 'check' : 'clock'} size={17} color={invoice.status === 'approved' ? '#10B981' : '#D97706'} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.invoiceTitle, { color: colors.foreground }]} numberOfLines={1}>{invoice.description}</Text>
              <Text style={[styles.invoiceMeta, { color: colors.mutedForeground }]}>{invoice.projectName} • {invoice.date}</Text>
              <Text style={[styles.invoiceStatus, { color: invoice.supplierActionCount > 0 ? colors.accent : invoice.status === 'approved' ? '#10B981' : colors.mutedForeground }]}>
                {invoice.status === 'approved'
                  ? 'معتمدة في المصاريف'
                  : invoice.supplierActionCount > 0
                    ? `${invoice.supplierActionCount} طلب تعديل سعر — مطلوب ردك`
                    : invoice.managerActionCount > 0
                      ? 'بانتظار مراجعة المدير'
                      : 'بانتظار قرار المدير على السعر البديل'}
              </Text>
            </View>
            <Text style={[styles.amount, { color: colors.primary }]}>{formatJOD(invoice.amount)}</Text>
          </Pressable>
        ))}
      </KeyboardAwareScrollViewCompat>

      <Modal visible={formOpen} transparent animationType="slide" onRequestClose={() => !saving && setFormOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: colors.background }]}>
            <View style={[styles.modalHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>إضافة فاتورة</Text>
              <Pressable onPress={() => !saving && setFormOpen(false)} disabled={saving} accessibilityRole="button">
                <Feather name="x" size={23} color={colors.foreground} />
              </Pressable>
            </View>
            <KeyboardAwareScrollViewCompat contentContainerStyle={styles.formContent} bottomOffset={24}>
              <Text style={[styles.label, { color: colors.foreground }]}>المشروع *</Text>
              <View style={styles.projectChoices}>
                {(projects ?? []).map((project) => {
                  const selected = project.id === projectId;
                  return (
                    <Pressable
                      key={project.id}
                      onPress={() => setProjectId(project.id)}
                      style={[styles.projectChoice, {
                        borderColor: selected ? colors.primary : colors.border,
                        backgroundColor: selected ? colors.primary + '12' : colors.card,
                      }]}
                    >
                      <Text style={[styles.projectChoiceText, { color: selected ? colors.primary : colors.foreground }]}>{project.name}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Field label="تاريخ الفاتورة * (YYYY-MM-DD)" value={date} onChangeText={setDate} colors={colors} />
              <Field label="الوصف *" value={description} onChangeText={setDescription} colors={colors} placeholder="مثال: فاتورة مواد بناء" />
              <Field
                label="الإجمالي المطبوع في الفاتورة (اختياري)"
                value={printedInvoiceTotal}
                onChangeText={setPrintedInvoiceTotal}
                colors={colors}
                keyboardType="decimal-pad"
              />

              <View style={styles.lineHeader}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>بنود الفاتورة</Text>
                <Pressable onPress={() => setItems((current) => [...current, {
                  id: `line-${Date.now()}-${current.length}`,
                  name: '',
                  quantity: '1',
                  unitPrice: '',
                  printedTotal: '',
                }])} style={[styles.addLineButton, { borderColor: colors.primary }]}>
                  <Feather name="plus" size={16} color={colors.primary} />
                  <Text style={[styles.addLineText, { color: colors.primary }]}>بند</Text>
                </Pressable>
              </View>
              {items.map((item, index) => (
                <View key={item.id} style={[styles.itemCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.lineHeader}>
                    <Text style={[styles.itemNumber, { color: colors.mutedForeground }]}>البند {index + 1}</Text>
                    {items.length > 1 ? (
                      <Pressable onPress={() => setItems((current) => current.filter((line) => line.id !== item.id))}>
                        <Feather name="trash-2" size={16} color={colors.destructive} />
                      </Pressable>
                    ) : null}
                  </View>
                  <Field label="اسم البند *" value={item.name} onChangeText={(value: string) => updateItem(item.id, 'name', value)} colors={colors} />
                  <View style={styles.numericRow}>
                    <View style={{ flex: 1 }}>
                      <Field label="الكمية *" value={item.quantity} onChangeText={(value: string) => updateItem(item.id, 'quantity', value)} colors={colors} keyboardType="decimal-pad" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field label="السعر الإفرادي *" value={item.unitPrice} onChangeText={(value: string) => updateItem(item.id, 'unitPrice', value)} colors={colors} keyboardType="decimal-pad" />
                    </View>
                  </View>
                  <Field label="الإجمالي المطبوع لهذا البند (اختياري)" value={item.printedTotal} onChangeText={(value: string) => updateItem(item.id, 'printedTotal', value)} colors={colors} keyboardType="decimal-pad" />
                </View>
              ))}

              <View style={[styles.totalCard, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '35' }]}>
                <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>الإجمالي المحسوب</Text>
                <Text style={[styles.totalAmount, { color: colors.primary }]}>{formatJOD(previewTotal)}</Text>
              </View>

              <View style={styles.photoButtons}>
                <Pressable onPress={() => pickImages(false)} style={[styles.secondaryButton, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Feather name="image" size={17} color={colors.primary} />
                  <Text style={[styles.secondaryText, { color: colors.foreground }]}>اختيار صور</Text>
                </Pressable>
                <Pressable onPress={() => pickImages(true)} style={[styles.secondaryButton, { borderColor: colors.border, backgroundColor: colors.card }]}>
                  <Feather name="camera" size={17} color={colors.primary} />
                  <Text style={[styles.secondaryText, { color: colors.foreground }]}>تصوير</Text>
                </Pressable>
              </View>
              <View style={styles.photoList}>
                {images.map((image, index) => (
                  <View key={`${image.uri}-${index}`} style={styles.photoWrap}>
                    <Image source={{ uri: image.uri }} style={styles.photoThumb} />
                    <Pressable
                      onPress={() => setImages((current) => current.filter((_, imageIndex) => imageIndex !== index))}
                      style={[styles.removePhoto, { backgroundColor: colors.destructive }]}
                    >
                      <Feather name="x" size={12} color="#fff" />
                    </Pressable>
                  </View>
                ))}
                {images.length === 0 ? (
                  <Text style={[styles.photoHint, { color: colors.mutedForeground }]}>إرفاق صور الفاتورة اختياري</Text>
                ) : null}
              </View>

              {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
              <Pressable
                onPress={submitInvoice}
                disabled={saving}
                style={[styles.submitButton, { backgroundColor: saving ? colors.muted : colors.primary }]}
              >
                {saving
                  ? <ActivityIndicator color={colors.primaryForeground} />
                  : <Text style={[styles.submitText, { color: colors.primaryForeground }]}>إرسال للمدير للمراجعة</Text>}
              </Pressable>
            </KeyboardAwareScrollViewCompat>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Field({ label, value, onChangeText, colors, keyboardType, placeholder }: any) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        textAlign="right"
        style={[styles.input, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.border }]}
      />
    </View>
  );
}

function formatJOD(amount: number) {
  return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { minHeight: 70, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 17, borderBottomWidth: 1 },
  headerIdentity: { flexDirection: 'row', alignItems: 'center', gap: 11, flex: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  greeting: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 17, textAlign: 'right' },
  content: { padding: 16, paddingBottom: 36 },
  introCard: { borderWidth: 1, borderRadius: 15, padding: 15, marginBottom: 13 },
  introTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right' },
  introText: { fontFamily: 'Cairo_400Regular', fontSize: 12, lineHeight: 20, textAlign: 'right', marginTop: 3 },
  primaryButton: { minHeight: 51, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 12, marginBottom: 23 },
  primaryButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17, textAlign: 'right' },
  sectionCount: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  actionBanner: { minHeight: 50, borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 8 },
  actionBannerText: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right', flex: 1 },
  emptyCard: { minHeight: 132, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', padding: 18, gap: 8 },
  emptyText: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center' },
  invoiceCard: { borderWidth: 1, borderRadius: 14, minHeight: 83, marginBottom: 9, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  statusIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  invoiceTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  invoiceMeta: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', marginTop: 2 },
  invoiceStatus: { fontFamily: 'Cairo_600SemiBold', fontSize: 10, textAlign: 'right', marginTop: 3 },
  amount: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  modalSheet: { height: '92%', borderTopLeftRadius: 22, borderTopRightRadius: 22, overflow: 'hidden' },
  modalHeader: { minHeight: 57, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  formContent: { padding: 16, paddingBottom: 42 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right', marginBottom: 5 },
  projectChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  projectChoice: { minHeight: 39, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, justifyContent: 'center' },
  projectChoiceText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  field: { marginBottom: 11 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 9, paddingHorizontal: 11, fontFamily: 'Cairo_400Regular', fontSize: 13 },
  lineHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 7 },
  addLineButton: { minHeight: 31, borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', gap: 4 },
  addLineText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  itemCard: { borderWidth: 1, borderRadius: 12, padding: 11, marginBottom: 8 },
  itemNumber: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  numericRow: { flexDirection: 'row', gap: 9 },
  totalCard: { borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 5 },
  totalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  totalAmount: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  photoButtons: { flexDirection: 'row', gap: 8, marginTop: 13 },
  secondaryButton: { flex: 1, minHeight: 42, borderWidth: 1, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  secondaryText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  photoList: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, minHeight: 55, paddingTop: 10 },
  photoWrap: { position: 'relative' },
  photoThumb: { width: 58, height: 58, borderRadius: 8 },
  removePhoto: { position: 'absolute', top: -5, right: -5, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  photoHint: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', paddingTop: 9 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 5 },
  submitButton: { minHeight: 49, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginTop: 13 },
  submitText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
});
