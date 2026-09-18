import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CostEntry, CostInvoiceGroup } from '@workspace/api-client-react';

type CostDetailsModalProps = {
  cost: CostEntry | null;
  colors: any;
  formatJOD: (amount: number) => string;
  visible: boolean;
  onClose: () => void;
  onEdit?: () => void;
  onAskInquiry?: () => void;
  onViewInvoice?: (invoiceIndex: number, invoicePhotoUrl?: string | null) => void;
};

function getCostInvoiceGroups(cost: CostEntry | null): CostInvoiceGroup[] {
  if (!cost) return [];
  if (cost.invoiceGroups && cost.invoiceGroups.length > 0) return cost.invoiceGroups;

  const items = cost.items && cost.items.length > 0 ? cost.items : [];
  const photoUrls = cost.invoicePhotoUrls?.length
    ? cost.invoicePhotoUrls
    : cost.invoicePhotoUrl
      ? [cost.invoicePhotoUrl]
      : [];
  if (items.length > 0 || photoUrls.length > 0) {
    return [{
      invoiceIndex: 0,
      invoicePhotoUrl: photoUrls[0] ?? null,
      items,
      subtotal: items.length > 0
        ? items.reduce((sum, item) => sum + (item.totalPrice ?? 0), 0)
        : cost.amount,
    }, ...photoUrls.slice(1).map((invoicePhotoUrl, index) => ({
      invoiceIndex: index + 1,
      invoicePhotoUrl,
      items: [],
      subtotal: 0,
    }))];
  }
  return [{
    invoiceIndex: 0,
    invoicePhotoUrl: null,
    items: [{
      itemName: cost.description,
      quantity: null,
      unitPrice: null,
      totalPrice: cost.amount,
    }],
    subtotal: cost.amount,
  }];
}

function formatNumber(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

export function CostDetailsModal({ cost, colors, formatJOD, visible, onClose, onEdit, onAskInquiry, onViewInvoice }: CostDetailsModalProps) {
  const invoiceGroups = getCostInvoiceGroups(cost);

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.modal, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <View style={styles.titleWrap}>
              <Text style={[styles.title, { color: colors.foreground }]}>تفاصيل المصروف</Text>
              {cost && (
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]} numberOfLines={2}>
                  {cost.supplierName?.trim() || cost.description}
                </Text>
              )}
              {cost?.isReturned && (
                <Text style={[styles.returnedBadge, { color: colors.destructive }]}>مرتجع — يُخصم من الإجماليات</Text>
              )}
            </View>
            <View style={styles.headerActions}>
              {onEdit && (
                <Pressable
                  accessibilityLabel="تعديل بنود المصروف"
                  onPress={onEdit}
                  style={[styles.editButton, { backgroundColor: colors.accent + '1A' }]}
                >
                  <Feather name="edit-2" size={15} color={colors.accent} />
                  <Text style={[styles.editButtonText, { color: colors.accent }]}>تعديل</Text>
                </Pressable>
              )}
              {onAskInquiry && (
                <Pressable
                  accessibilityLabel="إرسال ملاحظة على المصروف"
                  onPress={onAskInquiry}
                  style={[styles.editButton, { backgroundColor: colors.primary + '1A' }]}
                >
                  <Feather name="message-circle" size={15} color={colors.primary} />
                  <Text style={[styles.editButtonText, { color: colors.primary }]}>ملاحظة</Text>
                </Pressable>
              )}
              <Pressable accessibilityLabel="إغلاق تفاصيل المصروف" onPress={onClose}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
          </View>

          {cost && (
            <>
              <ScrollView style={styles.detailsScroll} showsVerticalScrollIndicator={false}>
                {invoiceGroups.map((group, groupIndex) => (
                  <View key={`invoice-${groupIndex}`} style={styles.invoiceSection}>
                    <Pressable
                      disabled={!group.invoicePhotoUrl || !onViewInvoice}
                      onPress={() => onViewInvoice?.(group.invoiceIndex, group.invoicePhotoUrl)}
                      style={[styles.invoiceSectionHeader, { backgroundColor: colors.primary + '12' }]}
                      accessibilityLabel={group.invoicePhotoUrl ? `فتح صورة الفاتورة ${groupIndex + 1}` : undefined}
                    >
                      <Text style={[styles.invoiceSectionTitle, { color: colors.primary }]}>
                        فاتورة {groupIndex + 1}{group.invoicePhotoUrl ? ' — فتح الصورة' : ''}
                      </Text>
                      {group.invoicePhotoUrl ? (
                        <Text style={[styles.invoicePhotoLabel, { color: colors.mutedForeground }]}>صورة مرفقة</Text>
                      ) : null}
                    </Pressable>
                    <View style={styles.table}>
                      <View style={[styles.tableRow, styles.tableHeader, { backgroundColor: colors.primary + '14' }]}>
                        <Text style={[styles.cell, styles.itemCell, styles.headerText, { color: colors.primary }]}>البند</Text>
                        <Text style={[styles.cell, styles.quantityCell, styles.headerText, { color: colors.primary }]}>الكمية</Text>
                        <Text style={[styles.cell, styles.priceCell, styles.headerText, { color: colors.primary }]}>السعر الإفرادي</Text>
                        <Text style={[styles.cell, styles.totalCell, styles.headerText, { color: colors.primary }]}>السعر الإجمالي</Text>
                      </View>
                      {group.items.length > 0 ? group.items.map((item, index) => {
                        const calculatedTotal = item.calculatedTotal ?? (
                          item.quantity !== null && item.quantity > 0
                            && item.unitPrice !== null && item.unitPrice > 0
                            ? item.quantity * item.unitPrice
                            : null
                        );
                        const printedTotal = item.printedTotal ?? item.totalPrice;
                        const difference = printedTotal !== null && calculatedTotal !== null
                          ? printedTotal - calculatedTotal
                          : null;
                        const hasMismatch = item.hasMismatch ?? (
                          difference !== null && Math.abs(difference) > 0.01
                        );
                        return (
                          <View key={`${item.itemName}-${index}`} style={[styles.tableRow, { borderBottomColor: colors.border }]}>
                            <Text style={[styles.cell, styles.itemCell, { color: colors.foreground }]} numberOfLines={3}>{item.itemName}</Text>
                            <Text style={[styles.cell, styles.quantityCell, { color: colors.foreground }]}>{formatNumber(item.quantity)}</Text>
                            <Text style={[styles.cell, styles.priceCell, { color: colors.foreground }]}>
                              {item.unitPrice === null ? '—' : formatJOD(item.unitPrice)}
                            </Text>
                            <Text style={[styles.cell, styles.totalCell, { color: colors.primary }]}>
                              {printedTotal === null ? 'المبلغ المطبوع غير واضح' : formatJOD(printedTotal)}
                            </Text>
                            {calculatedTotal !== null && printedTotal !== null && (
                              <Text style={[styles.validationText, { color: hasMismatch ? colors.destructive : colors.mutedForeground }]}>
                                المحسوب: {formatJOD(calculatedTotal)} — الفرق: {formatJOD(Math.abs(difference ?? 0))}
                                {hasMismatch ? ' — غير مطابق' : ' — مطابق'}
                              </Text>
                            )}
                          </View>
                        );
                      }) : (
                        <View style={[styles.tableRow, { borderBottomColor: colors.border }]}>
                          <Text style={[styles.cell, styles.itemCell, { color: colors.mutedForeground }]}>لا توجد بنود مفصلة</Text>
                          <Text style={[styles.cell, styles.quantityCell, { color: colors.mutedForeground }]}>—</Text>
                          <Text style={[styles.cell, styles.priceCell, { color: colors.mutedForeground }]}>—</Text>
                          <Text style={[styles.cell, styles.totalCell, { color: colors.primary }]}>{formatJOD(group.subtotal)}</Text>
                        </View>
                      )}
                      <View style={[styles.subtotalRow, { borderTopColor: colors.border }]}>
                         <View style={styles.subtotalLabels}>
                           <Text style={[styles.subtotalLabel, { color: colors.foreground }]}>مجموع البنود المحسوب</Text>
                           {group.invoiceTotal !== null && group.invoiceTotal !== undefined ? (
                             <Text style={[styles.invoiceTotalLabel, { color: colors.mutedForeground }]}>
                               الظاهر على الفاتورة: {formatJOD(group.invoiceTotal)}
                             </Text>
                           ) : null}
                         </View>
                         <Text style={[styles.subtotalValue, { color: colors.primary }]}>{formatJOD(group.subtotal)}</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </ScrollView>
              <View style={[styles.grandTotal, { borderTopColor: colors.border }]}>
                <Text style={[styles.grandTotalLabel, { color: colors.foreground }]}>إجمالي المصروف</Text>
                <Text style={[styles.grandTotalValue, { color: cost.isReturned ? colors.destructive : colors.primary }]}>
                  {cost.isReturned ? `−${formatJOD(cost.amount)}` : formatJOD(cost.amount)}
                </Text>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#00000070',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modal: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '82%',
    borderRadius: 16,
    padding: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  editButton: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6 },
  editButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  titleWrap: { flex: 1, marginRight: 12 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  subtitle: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginTop: 3 },
  returnedBadge: { fontFamily: 'Cairo_700Bold', fontSize: 12, marginTop: 5 },
  detailsScroll: { flexGrow: 0 },
  invoiceSection: { marginBottom: 14 },
  invoiceSectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, marginBottom: 6 },
  invoiceSectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  invoicePhotoLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  table: { width: '100%', borderWidth: 1, borderColor: '#00000020', borderRadius: 8, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: 54, borderBottomWidth: 1 },
  tableHeader: { minHeight: 46, borderBottomWidth: 0 },
  cell: { fontFamily: 'Cairo_400Regular', fontSize: 12, paddingHorizontal: 6, textAlign: 'right', flexShrink: 1 },
  itemCell: { flex: 1, minWidth: 0 },
  quantityCell: { width: 54 },
  priceCell: { width: 82 },
  totalCell: { width: 82 },
  validationText: { width: '100%', fontFamily: 'Cairo_400Regular', fontSize: 10, textAlign: 'right', paddingHorizontal: 6, paddingBottom: 5 },
  headerText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  subtotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 42, borderTopWidth: 1, paddingHorizontal: 10 },
  subtotalLabels: { flex: 1, gap: 2 },
  subtotalLabel: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  invoiceTotalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10 },
  subtotalValue: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  grandTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, paddingTop: 12, marginTop: 12 },
  grandTotalLabel: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  grandTotalValue: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
});