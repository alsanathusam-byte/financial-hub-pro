import React, { useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import {
  getGetProjectSummaryQueryKey,
  getGetSupplierInvoiceQueryKey,
  getGetSupplierQueryKey,
  getListProjectSupplierInvoicesQueryKey,
  getListProjectsQueryKey,
  useAcceptSupplierInvoiceCounteroffer,
  useApproveSupplierInvoice,
  useGetSupplierInvoice,
  useRequestSupplierInvoicePriceChange,
} from '@workspace/api-client-react';
import type { SupplierInvoice } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { InvoiceImageViewer } from '@/components/InvoiceImageViewer';

export default function SupplierInvoiceReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const invoiceId = Number(id);
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: invoice, isLoading, refetch } = useGetSupplierInvoice(invoiceId);
  const requestPrice = useRequestSupplierInvoicePriceChange();
  const acceptCounteroffer = useAcceptSupplierInvoiceCounteroffer();
  const approveInvoice = useApproveSupplierInvoice();
  const [editingLine, setEditingLine] = useState<{ groupIndex: number; itemIndex: number; price: string } | null>(null);
  const [requestMessage, setRequestMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const photos = invoice?.invoicePhotoUrls ?? [];
  const busy = requestPrice.isPending || acceptCounteroffer.isPending || approveInvoice.isPending;

  const refreshInvoice = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getGetSupplierInvoiceQueryKey(invoiceId) }),
      refetch(),
    ]);
  };

  const submitPriceRequest = async () => {
    if (!invoice || !editingLine) return;
    const requestedUnitPrice = Number(editingLine.price);
    if (!Number.isFinite(requestedUnitPrice) || requestedUnitPrice <= 0 || !requestMessage.trim()) {
      setError('أدخل سعرًا مطلوبًا ورسالة للمورد.');
      return;
    }
    setError(null);
    try {
      await requestPrice.mutateAsync({
        id: invoiceId,
        data: {
          groupIndex: editingLine.groupIndex,
          itemIndex: editingLine.itemIndex,
          requestedUnitPrice,
          message: requestMessage.trim(),
        },
      });
      setEditingLine(null);
      setRequestMessage('');
      await refreshInvoice();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب السعر.');
    }
  };

  const confirmApprove = () => {
    if (!invoice) return;
    Alert.alert(
      'اعتماد الفاتورة',
      `ستُضاف بقيمة ${formatJOD(currentTotal(invoice))} إلى مصاريف المشروع مرة واحدة.`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'اعتماد',
          onPress: () => {
            approveInvoice.mutate({ id: invoiceId }, {
              onSuccess: async () => {
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: getGetSupplierInvoiceQueryKey(invoiceId) }),
                  queryClient.invalidateQueries({ queryKey: getGetSupplierQueryKey(invoice.supplierId) }),
                  queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(invoice.projectId) }),
                  queryClient.invalidateQueries({ queryKey: getListProjectSupplierInvoicesQueryKey(invoice.projectId) }),
                  queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() }),
                ]);
                router.back();
              },
              onError: (err) => Alert.alert('تعذر الاعتماد', err.message || 'حاول مرة أخرى.'),
            });
          },
        },
      ],
    );
  };

  if (isLoading) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }
  if (!invoice) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={[styles.muted, { color: colors.mutedForeground }]}>الفاتورة غير موجودة.</Text>
        <Pressable onPress={() => router.back()}><Text style={[styles.link, { color: colors.primary }]}>رجوع</Text></Pressable>
      </View>
    );
  }

  const allNegotiationsAgreed = invoice.negotiations.every((entry) => entry.status === 'agreed');

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button"><Feather name="arrow-right" size={22} color={colors.foreground} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>مراجعة فاتورة المورد</Text>
          <Text style={[styles.headerMeta, { color: colors.mutedForeground }]}>{invoice.supplierName} • {invoice.projectName}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.summaryTop}>
            <Text style={[styles.invoiceTitle, { color: colors.foreground }]}>{invoice.description}</Text>
            <View style={[styles.statusBadge, { backgroundColor: invoice.status === 'approved' ? '#10B9811A' : '#F59E0B1A' }]}>
              <Text style={[styles.statusText, { color: invoice.status === 'approved' ? '#10B981' : '#D97706' }]}>
                {invoice.status === 'approved' ? 'معتمدة' : 'بانتظار الاعتماد'}
              </Text>
            </View>
          </View>
          <Text style={[styles.invoiceMeta, { color: colors.mutedForeground }]}>{invoice.date}</Text>
          <Text style={[styles.amount, { color: colors.primary }]}>{formatJOD(invoice.amount)}</Text>
          {invoice.status === 'pending' && invoice.managerActionCount > 0 && (
            <Text style={[styles.note, { color: colors.accent }]}>
              {invoice.negotiations.some((entry) => entry.status === 'awaiting_manager')
                ? 'عرض سعر بديل من المورد ينتظر قرارك.'
                : 'الفاتورة جاهزة للمراجعة والاعتماد.'}
            </Text>
          )}
          {invoice.status === 'pending' && invoice.supplierActionCount > 0 && (
            <Text style={[styles.note, { color: colors.mutedForeground }]}>
              {invoice.supplierActionCount} طلب سعر بانتظار رد المورد.
            </Text>
          )}
          <Text style={[styles.note, { color: colors.mutedForeground }]}>
            {invoice.status === 'approved'
              ? `أُضيفت إلى مصاريف المشروع (رقم السجل ${invoice.costId ?? '—'}).`
              : `الإجمالي بعد الأسعار المتفق عليها: ${formatJOD(currentTotal(invoice))}. لن يظهر في المصاريف قبل الاعتماد.`}
          </Text>
        </View>

        {photos.length ? (
          <View style={styles.photoSection}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>صور الفاتورة</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoRow}>
              {photos.map((url, index) => (
                <Pressable key={`${url}-${index}`} onPress={() => { setPhotoIndex(index); setViewingPhotos(true); }}>
                  <Image source={{ uri: url }} style={[styles.photoThumb, { backgroundColor: colors.card }]} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {(invoice.invoiceGroups ?? []).map((group, groupIndex) => (
          <View key={`${group.invoiceIndex}-${groupIndex}`} style={[styles.groupCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>بنود الفاتورة</Text>
            {group.items.map((item, itemIndex) => {
              const negotiation = invoice.negotiations.find((entry) => entry.groupIndex === groupIndex && entry.itemIndex === itemIndex);
              const quantity = item.quantity ?? 0;
              const originalUnitPrice = item.unitPrice ?? 0;
              const effectivePrice = negotiation?.agreedUnitPrice ?? originalUnitPrice;
              const effectiveTotal = Math.round((quantity * effectivePrice + Number.EPSILON) * 100) / 100;
              return (
                <View key={`${item.itemName}-${itemIndex}`} style={[styles.item, { borderColor: colors.border }]}>
                  <View style={styles.itemTitleRow}>
                    <Text style={[styles.itemName, { color: colors.foreground }]}>{item.itemName}</Text>
                    {invoice.status === 'pending' ? (
                      <Pressable
                        onPress={() => {
                          setEditingLine({ groupIndex, itemIndex, price: String(negotiation?.requestedUnitPrice ?? originalUnitPrice) });
                          setRequestMessage('');
                          setError(null);
                        }}
                        style={[styles.requestButton, { borderColor: colors.accent }]}
                      >
                        <Feather name="message-circle" size={14} color={colors.accent} />
                        <Text style={[styles.requestButtonText, { color: colors.accent }]}>طلب تعديل السعر</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  <Text style={[styles.itemMeta, { color: colors.mutedForeground }]}>
                    {quantity} × {formatJOD(originalUnitPrice)} = {formatJOD(item.totalPrice ?? quantity * originalUnitPrice)}
                  </Text>
                  {negotiation ? (
                    <View style={[styles.negotiationBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                      <Text style={[styles.negotiationStatus, { color: negotiation.status === 'agreed' ? '#10B981' : negotiation.status === 'awaiting_manager' ? colors.accent : '#D97706' }]}>
                        {negotiation.status === 'agreed'
                          ? `السعر المتفق عليه: ${formatJOD(negotiation.agreedUnitPrice ?? effectivePrice)}`
                          : negotiation.status === 'awaiting_supplier'
                            ? `بانتظار المورد على ${formatJOD(negotiation.requestedUnitPrice ?? originalUnitPrice)}`
                            : `عرض المورد ${formatJOD(negotiation.proposedUnitPrice ?? originalUnitPrice)} — بانتظار قرارك`}
                      </Text>
                      {negotiation.messages.map((entry) => (
                        <View key={entry.id} style={styles.messageRow}>
                          <Text style={[styles.messageAuthor, { color: colors.foreground }]}>{entry.senderName}</Text>
                          <Text style={[styles.messageText, { color: colors.mutedForeground }]}>{entry.body}</Text>
                          {entry.unitPrice !== null ? <Text style={[styles.messagePrice, { color: colors.primary }]}>{formatJOD(entry.unitPrice)}</Text> : null}
                        </View>
                      ))}
                      {negotiation.status === 'awaiting_manager' && invoice.status === 'pending' ? (
                        <Pressable
                          onPress={() => acceptCounteroffer.mutate(
                            { id: negotiation.id, data: { message: 'تم قبول السعر البديل.' } },
                            { onSuccess: () => void refreshInvoice(), onError: (err) => Alert.alert('تعذر قبول السعر', err.message) },
                          )}
                          disabled={acceptCounteroffer.isPending}
                          style={[styles.acceptButton, { backgroundColor: colors.primary }]}
                        >
                          <Text style={[styles.acceptText, { color: colors.primaryForeground }]}>قبول السعر البديل</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                  {negotiation?.status === 'agreed' ? (
                    <Text style={[styles.agreedAmount, { color: colors.primary }]}>
                      الإجمالي بعد التعديل: {formatJOD(effectiveTotal)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            <View style={styles.groupTotal}>
              <Text style={[styles.itemMeta, { color: colors.mutedForeground }]}>
                {group.invoiceTotal != null ? `الإجمالي المطبوع: ${formatJOD(group.invoiceTotal)}` : 'إجمالي البنود'}
              </Text>
              <Text style={[styles.groupAmount, { color: colors.primary }]}>
                {formatJOD(group.items.reduce((sum, item, itemIndex) => {
                  const negotiation = invoice.negotiations.find((entry) => entry.groupIndex === groupIndex && entry.itemIndex === itemIndex);
                  return sum + (item.quantity ?? 0) * (negotiation?.agreedUnitPrice ?? item.unitPrice ?? 0);
                }, 0))}
              </Text>
            </View>
          </View>
        ))}

        {invoice.status === 'pending' ? (
          <View style={[styles.approvalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.approvalTitle, { color: colors.foreground }]}>اعتماد المشروع</Text>
            <Text style={[styles.note, { color: colors.mutedForeground }]}>
              {allNegotiationsAgreed
                ? 'بعد الاعتماد ستضاف الفاتورة مرة واحدة إلى قائمة المصاريف والفواتير.'
                : 'أكمل كل طلبات تعديل الأسعار أو اقبل العروض البديلة قبل اعتماد الفاتورة.'}
            </Text>
            <Pressable
              onPress={confirmApprove}
              disabled={!allNegotiationsAgreed || busy}
              style={[styles.approveButton, { backgroundColor: !allNegotiationsAgreed || busy ? colors.muted : colors.primary }]}
            >
              {approveInvoice.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.approveText, { color: colors.primaryForeground }]}>اعتماد وإضافة للمصاريف</Text>}
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      <Modal visible={editingLine !== null} transparent animationType="slide" onRequestClose={() => setEditingLine(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>طلب تعديل السعر</Text>
              <Pressable onPress={() => setEditingLine(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <Text style={[styles.label, { color: colors.foreground }]}>السعر الإفرادي المطلوب (د.أ)</Text>
            <TextInput
              value={editingLine?.price ?? ''}
              onChangeText={(price) => setEditingLine((current) => current ? { ...current, price } : current)}
              keyboardType="decimal-pad"
              textAlign="right"
              style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
            />
            <Text style={[styles.label, { color: colors.foreground, marginTop: 12 }]}>رسالة للمورد</Text>
            <TextInput
              value={requestMessage}
              onChangeText={setRequestMessage}
              multiline
              textAlign="right"
              placeholder="اذكر السعر أو التوضيح المطلوب"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, styles.messageInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
            />
            {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
            <Pressable
              onPress={submitPriceRequest}
              disabled={busy}
              style={[styles.approveButton, { backgroundColor: busy ? colors.muted : colors.primary, marginTop: 14 }]}
            >
              {requestPrice.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.approveText, { color: colors.primaryForeground }]}>إرسال الطلب للمورد</Text>}
            </Pressable>
          </View>
        </View>
      </Modal>

      <InvoiceImageViewer
        visible={viewingPhotos}
        images={photos}
        initialIndex={photoIndex}
        colors={colors}
        onIndexChange={setPhotoIndex}
        onClose={() => setViewingPhotos(false)}
      />
    </View>
  );
}

function currentTotal(invoice: SupplierInvoice) {
  return invoice.invoiceGroups.reduce((sum, group, groupIndex) => sum + group.items.reduce((groupSum, item, itemIndex) => {
    const negotiation = invoice.negotiations.find((entry) => entry.groupIndex === groupIndex && entry.itemIndex === itemIndex);
    return groupSum + (item.quantity ?? 0) * (negotiation?.agreedUnitPrice ?? item.unitPrice ?? 0);
  }, 0), 0);
}

function formatJOD(amount: number) {
  return `${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  header: { minHeight: 69, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderBottomWidth: 1 },
  headerTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, textAlign: 'right' },
  headerMeta: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', marginTop: 2 },
  content: { padding: 15, paddingBottom: 38 },
  summaryCard: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 16 },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  invoiceTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'right' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  invoiceMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 5 },
  amount: { fontFamily: 'Cairo_700Bold', fontSize: 22, textAlign: 'right', marginTop: 8 },
  note: { fontFamily: 'Cairo_400Regular', fontSize: 11, lineHeight: 18, textAlign: 'right', marginTop: 4 },
  photoSection: { marginBottom: 15 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right', marginBottom: 8 },
  photoRow: { gap: 9 },
  photoThumb: { width: 78, height: 78, borderRadius: 10 },
  groupCard: { borderWidth: 1, borderRadius: 14, padding: 13, marginBottom: 12 },
  item: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 11 },
  itemTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  itemName: { fontFamily: 'Cairo_700Bold', fontSize: 13, flex: 1, textAlign: 'right' },
  itemMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 3 },
  requestButton: { minHeight: 32, borderWidth: 1, borderRadius: 8, paddingHorizontal: 7, flexDirection: 'row', alignItems: 'center', gap: 4 },
  requestButtonText: { fontFamily: 'Cairo_600SemiBold', fontSize: 9 },
  negotiationBox: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 9 },
  negotiationStatus: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right' },
  messageRow: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#00000015', paddingTop: 6, marginTop: 6 },
  messageAuthor: { fontFamily: 'Cairo_600SemiBold', fontSize: 10, textAlign: 'right' },
  messageText: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  messagePrice: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right', marginTop: 2 },
  acceptButton: { minHeight: 39, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginTop: 9 },
  acceptText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  agreedAmount: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right', marginTop: 8 },
  groupTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  groupAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  approvalCard: { borderWidth: 1, borderRadius: 14, padding: 13, marginTop: 3 },
  approvalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right' },
  approveButton: { minHeight: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 11 },
  approveText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  muted: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  link: { fontFamily: 'Cairo_700Bold', fontSize: 14, marginTop: 8 },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' },
  modal: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, paddingBottom: 28 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 17 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right', marginBottom: 6 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 9, paddingHorizontal: 11, fontFamily: 'Cairo_400Regular', fontSize: 13 },
  messageInput: { minHeight: 75, textAlignVertical: 'top', paddingTop: 10 },
  error: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 7 },
});
