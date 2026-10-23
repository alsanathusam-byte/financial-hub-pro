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
  getGetSupplierInvoiceQueryKey,
  useGetSupplierInvoice,
  useRespondToSupplierInvoicePriceChange,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { InvoiceImageViewer } from '@/components/InvoiceImageViewer';

export default function SupplierInvoiceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const invoiceId = Number(id);
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: invoice, isLoading, refetch } = useGetSupplierInvoice(invoiceId);
  const respond = useRespondToSupplierInvoicePriceChange();
  const [respondingTo, setRespondingTo] = useState<number | null>(null);
  const [proposedPrice, setProposedPrice] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [viewingPhotos, setViewingPhotos] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const photos = invoice?.invoicePhotoUrls ?? [];

  const sendResponse = async (
    negotiationId: number,
    action: 'accept' | 'counteroffer',
    price?: number,
    immediateMessage?: string,
  ) => {
    if (action === 'counteroffer' && (!price || !Number.isFinite(price) || price <= 0)) {
      setError('أدخل سعرًا بديلًا أكبر من صفر.');
      return;
    }
    const responseMessage = immediateMessage ?? message;
    if (!responseMessage.trim()) {
      setError('أضف رسالة قصيرة للمورد.');
      return;
    }
    setError(null);
    try {
      await respond.mutateAsync({
        id: negotiationId,
        data: {
          action,
          message: responseMessage.trim(),
          ...(price !== undefined ? { proposedUnitPrice: price } : {}),
        },
      });
      setRespondingTo(null);
      setMessage('');
      setProposedPrice('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: getGetSupplierInvoiceQueryKey(invoiceId) }),
        refetch(),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الرد.');
    }
  };

  const acceptRequestedPrice = (negotiationId: number, price: number) => {
    Alert.alert('قبول السعر', `هل توافق على السعر الإفرادي ${formatJOD(price)}؟`, [
      { text: 'رجوع', style: 'cancel' },
      {
        text: 'موافقة',
        onPress: () => {
          void sendResponse(negotiationId, 'accept', price, 'تم قبول السعر المطلوب.');
        },
      },
    ]);
  };

  if (isLoading) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator size="large" color={colors.primary} /></View>;
  }
  if (!invoice) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <Text style={[styles.muted, { color: colors.mutedForeground }]}>تعذر تحميل الفاتورة.</Text>
        <Pressable onPress={() => router.back()}><Text style={[styles.link, { color: colors.primary }]}>رجوع</Text></Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button"><Feather name="arrow-right" size={22} color={colors.foreground} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.foreground }]}>تفاصيل الفاتورة</Text>
          <Text style={[styles.headerMeta, { color: colors.mutedForeground }]}>{invoice.projectName} • {invoice.date}</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.summaryTop}>
            <Text style={[styles.invoiceTitle, { color: colors.foreground }]}>{invoice.description}</Text>
            <View style={[styles.statusBadge, { backgroundColor: invoice.status === 'approved' ? '#10B9811A' : '#F59E0B1A' }]}>
              <Text style={[styles.statusText, { color: invoice.status === 'approved' ? '#10B981' : '#D97706' }]}>
                {invoice.status === 'approved' ? 'معتمدة' : 'بانتظار اعتماد المدير'}
              </Text>
            </View>
          </View>
          <Text style={[styles.amount, { color: colors.primary }]}>{formatJOD(invoice.amount)}</Text>
          {invoice.supplierActionCount > 0 && (
            <Text style={[styles.note, { color: colors.accent }]}>
              {invoice.supplierActionCount} طلب تعديل سعر ينتظر ردك.
            </Text>
          )}
          {invoice.managerActionCount > 0 && invoice.supplierActionCount === 0 && invoice.status === 'pending' && (
            <Text style={[styles.note, { color: colors.mutedForeground }]}>
              الفاتورة أو عرض السعر البديل بانتظار قرار المدير.
            </Text>
          )}
          {invoice.status === 'pending' ? (
            <Text style={[styles.note, { color: colors.mutedForeground }]}>لن تدخل الفاتورة في إجمالي المشروع قبل اعتماد المدير.</Text>
          ) : null}
        </View>

        {photos.length ? (
          <View style={styles.photoSection}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>صور الفاتورة ({photos.length})</Text>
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
              const actionable = invoice.status === 'pending' && negotiation?.status === 'awaiting_supplier';
              return (
                <View key={`${item.itemName}-${itemIndex}`} style={[styles.item, { borderColor: colors.border }]}>
                  <Text style={[styles.itemName, { color: colors.foreground }]}>{item.itemName}</Text>
                  <Text style={[styles.itemMeta, { color: colors.mutedForeground }]}>
                    {quantity} × {formatJOD(originalUnitPrice)} = {formatJOD(item.totalPrice ?? quantity * originalUnitPrice)}
                  </Text>
                  {negotiation ? (
                    <View style={[styles.negotiationBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                      <Text style={[styles.negotiationStatus, { color: negotiation.status === 'agreed' ? '#10B981' : negotiation.status === 'awaiting_supplier' ? '#D97706' : colors.mutedForeground }]}>
                        {negotiation.status === 'agreed'
                          ? `تم الاتفاق على ${formatJOD(negotiation.agreedUnitPrice ?? originalUnitPrice)}`
                          : negotiation.status === 'awaiting_supplier'
                            ? `طلب المدير سعرًا ${formatJOD(negotiation.requestedUnitPrice ?? originalUnitPrice)}`
                            : 'أرسلت السعر البديل، وبانتظار رد المدير'}
                      </Text>
                      {negotiation.messages.map((entry) => (
                        <View key={entry.id} style={styles.messageRow}>
                          <Text style={[styles.messageAuthor, { color: colors.foreground }]}>{entry.senderName}</Text>
                          <Text style={[styles.messageText, { color: colors.mutedForeground }]}>{entry.body}</Text>
                          {entry.unitPrice !== null ? <Text style={[styles.messagePrice, { color: colors.primary }]}>{formatJOD(entry.unitPrice)}</Text> : null}
                        </View>
                      ))}
                      {actionable ? (
                        <View style={styles.actions}>
                          <Pressable
                            onPress={() => acceptRequestedPrice(negotiation.id, negotiation.requestedUnitPrice ?? originalUnitPrice)}
                            disabled={respond.isPending}
                            style={[styles.acceptButton, { backgroundColor: colors.primary }]}
                          >
                            <Text style={[styles.acceptText, { color: colors.primaryForeground }]}>قبول السعر المطلوب</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => {
                              setRespondingTo(negotiation.id);
                              setProposedPrice(String(negotiation.requestedUnitPrice ?? originalUnitPrice));
                              setMessage('');
                              setError(null);
                            }}
                            style={[styles.counterButton, { borderColor: colors.primary }]}
                          >
                            <Text style={[styles.counterText, { color: colors.primary }]}>إرسال سعر بديل</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
            <View style={styles.groupTotal}>
              <Text style={[styles.itemMeta, { color: colors.mutedForeground }]}>إجمالي البنود المحسوب</Text>
              <Text style={[styles.groupAmount, { color: colors.primary }]}>{formatJOD(group.subtotal)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <Modal visible={respondingTo !== null} transparent animationType="slide" onRequestClose={() => setRespondingTo(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: colors.card }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>إرسال سعر بديل</Text>
              <Pressable onPress={() => setRespondingTo(null)}><Feather name="x" size={22} color={colors.foreground} /></Pressable>
            </View>
            <Text style={[styles.label, { color: colors.foreground }]}>السعر الإفرادي البديل (د.أ)</Text>
            <TextInput
              value={proposedPrice}
              onChangeText={setProposedPrice}
              keyboardType="decimal-pad"
              textAlign="right"
              style={[styles.input, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
            />
            <Text style={[styles.label, { color: colors.foreground, marginTop: 12 }]}>رسالة للمُدير</Text>
            <TextInput
              value={message}
              onChangeText={setMessage}
              multiline
              textAlign="right"
              placeholder="اكتب سبب السعر البديل"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, styles.messageInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.border }]}
            />
            {error ? <Text style={[styles.error, { color: colors.destructive }]}>{error}</Text> : null}
            <Pressable
              onPress={() => respondingTo && void sendResponse(respondingTo, 'counteroffer', Number(proposedPrice))}
              disabled={respond.isPending}
              style={[styles.acceptButton, { backgroundColor: respond.isPending ? colors.muted : colors.primary, marginTop: 14 }]}
            >
              {respond.isPending
                ? <ActivityIndicator color={colors.primaryForeground} />
                : <Text style={[styles.acceptText, { color: colors.primaryForeground }]}>إرسال السعر البديل</Text>}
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

function formatJOD(amount: number) {
  return `${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  header: { minHeight: 69, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderBottomWidth: 1 },
  headerTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, textAlign: 'right' },
  headerMeta: { fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', marginTop: 2 },
  content: { padding: 15, paddingBottom: 35 },
  summaryCard: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 17 },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  invoiceTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'right' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10 },
  amount: { fontFamily: 'Cairo_700Bold', fontSize: 22, textAlign: 'right', marginTop: 10 },
  note: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 4 },
  photoSection: { marginBottom: 16 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right', marginBottom: 8 },
  photoRow: { gap: 9 },
  photoThumb: { width: 78, height: 78, borderRadius: 10 },
  groupCard: { borderWidth: 1, borderRadius: 14, padding: 13, marginBottom: 12 },
  item: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 11 },
  itemName: { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'right' },
  itemMeta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  negotiationBox: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 9 },
  negotiationStatus: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right' },
  messageRow: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#00000015', paddingTop: 6, marginTop: 6 },
  messageAuthor: { fontFamily: 'Cairo_600SemiBold', fontSize: 10, textAlign: 'right' },
  messageText: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  messagePrice: { fontFamily: 'Cairo_700Bold', fontSize: 11, textAlign: 'right', marginTop: 2 },
  actions: { gap: 7, marginTop: 10 },
  acceptButton: { minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  acceptText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  counterButton: { minHeight: 39, borderWidth: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  counterText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  groupTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 },
  groupAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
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
