import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { CostEntry, CostItem } from '@workspace/api-client-react';

type CostDetailsModalProps = {
  cost: CostEntry | null;
  colors: any;
  formatJOD: (amount: number) => string;
  visible: boolean;
  onClose: () => void;
};

function getCostItems(cost: CostEntry | null): CostItem[] {
  if (!cost) return [];
  if (cost.items && cost.items.length > 0) return cost.items;
  return [{
    itemName: cost.description,
    quantity: null,
    unitPrice: null,
    totalPrice: cost.amount,
  }];
}

function formatNumber(value: number | null): string {
  return value === null ? '—' : value.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

export function CostDetailsModal({ cost, colors, formatJOD, visible, onClose }: CostDetailsModalProps) {
  const items = getCostItems(cost);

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
            </View>
            <Pressable accessibilityLabel="إغلاق تفاصيل المصروف" onPress={onClose}>
              <Feather name="x" size={22} color={colors.foreground} />
            </Pressable>
          </View>

          {cost && (
            <>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.table}>
                  <View style={[styles.tableRow, styles.tableHeader, { backgroundColor: colors.primary + '14' }]}>
                    <Text style={[styles.cell, styles.itemCell, styles.headerText, { color: colors.primary }]}>البند</Text>
                    <Text style={[styles.cell, styles.quantityCell, styles.headerText, { color: colors.primary }]}>الكمية</Text>
                    <Text style={[styles.cell, styles.priceCell, styles.headerText, { color: colors.primary }]}>السعر الإفرادي</Text>
                    <Text style={[styles.cell, styles.totalCell, styles.headerText, { color: colors.primary }]}>السعر الإجمالي</Text>
                  </View>
                  {items.map((item, index) => {
                    const calculatedTotal = item.totalPrice ?? (
                      item.quantity !== null && item.unitPrice !== null
                        ? item.quantity * item.unitPrice
                        : null
                    );
                    return (
                      <View key={`${item.itemName}-${index}`} style={[styles.tableRow, { borderBottomColor: colors.border }]}>
                        <Text style={[styles.cell, styles.itemCell, { color: colors.foreground }]} numberOfLines={3}>{item.itemName}</Text>
                        <Text style={[styles.cell, styles.quantityCell, { color: colors.foreground }]}>{formatNumber(item.quantity)}</Text>
                        <Text style={[styles.cell, styles.priceCell, { color: colors.foreground }]}>
                          {item.unitPrice === null ? '—' : formatJOD(item.unitPrice)}
                        </Text>
                        <Text style={[styles.cell, styles.totalCell, { color: colors.primary }]}>
                          {calculatedTotal === null ? '—' : formatJOD(calculatedTotal)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
              <View style={[styles.grandTotal, { borderTopColor: colors.border }]}>
                <Text style={[styles.grandTotalLabel, { color: colors.foreground }]}>إجمالي المصروف</Text>
                <Text style={[styles.grandTotalValue, { color: colors.primary }]}>{formatJOD(cost.amount)}</Text>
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
  titleWrap: { flex: 1, marginRight: 12 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  subtitle: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginTop: 3 },
  table: { minWidth: 560, borderWidth: 1, borderColor: '#00000020', borderRadius: 8, overflow: 'hidden' },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 54, borderBottomWidth: 1 },
  tableHeader: { minHeight: 46, borderBottomWidth: 0 },
  cell: { fontFamily: 'Cairo_400Regular', fontSize: 12, paddingHorizontal: 8, textAlign: 'right' },
  itemCell: { width: 190 },
  quantityCell: { width: 82 },
  priceCell: { width: 140 },
  totalCell: { width: 140 },
  headerText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  grandTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, paddingTop: 12, marginTop: 12 },
  grandTotalLabel: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  grandTotalValue: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
});