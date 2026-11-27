import React, { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Supplier, useListSuppliers } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

const formatJOD = (amount: number) =>
  `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

export default function AccountantSuppliersScreen() {
  const colors = useColors();
  const [search, setSearch] = useState('');
  const { data: suppliers, isLoading, isError, refetch, isRefetching } = useListSuppliers();

  const outstandingTotal = (suppliers ?? []).reduce(
    (total, supplier) => total + Math.max(0, supplier.balance),
    0,
  );

  const visibleSuppliers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (suppliers ?? [])
      .filter((supplier) => !query || supplier.name.toLocaleLowerCase().includes(query))
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, 'ar'));
  }, [search, suppliers]);

  const renderSupplier = ({ item }: { item: Supplier }) => {
    const balanceColor = item.balance > 0 ? colors.destructive : item.balance < 0 ? colors.accent : colors.mutedForeground;
    return (
      <View style={[styles.supplierCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.supplierTop}>
          <View style={[styles.supplierIcon, { backgroundColor: colors.primary + '1A' }]}>
            <Feather name="briefcase" size={19} color={colors.primary} />
          </View>
          <View style={styles.supplierNameWrap}>
            <Text style={[styles.supplierName, { color: colors.foreground }]} numberOfLines={1}>{item.name}</Text>
            <Text style={[styles.supplierStatus, { color: item.active ? colors.mutedForeground : colors.destructive }]}>
              {item.active ? 'مورد نشط' : 'مورد غير نشط'}
            </Text>
          </View>
          <View style={styles.balanceBlock}>
            <Text style={[styles.balanceLabel, { color: colors.mutedForeground }]}>
              {item.balance > 0 ? 'المستحق' : item.balance < 0 ? 'رصيد دائن' : 'لا يوجد مستحق'}
            </Text>
            <Text style={[styles.balanceValue, { color: balanceColor }]}>{formatJOD(Math.abs(item.balance))}</Text>
          </View>
        </View>
        <View style={[styles.supplierTotals, { borderTopColor: colors.border }]}>
          <View>
            <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>إجمالي الفواتير</Text>
            <Text style={[styles.totalValue, { color: colors.foreground }]}>{formatJOD(item.purchaseTotal)}</Text>
          </View>
          <View>
            <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>المدفوع</Text>
            <Text style={[styles.totalValue, { color: colors.foreground }]}>{formatJOD(item.paidTotal)}</Text>
          </View>
          <View>
            <Text style={[styles.totalLabel, { color: colors.mutedForeground }]}>فواتير معلّقة</Text>
            <Text style={[styles.totalValue, { color: colors.foreground }]}>{item.pendingInvoiceCount}</Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={visibleSuppliers}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderSupplier}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />}
        ListHeaderComponent={
          <View>
            <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.summaryIcon, { backgroundColor: colors.destructive + '1A' }]}>
                <Feather name="credit-card" size={21} color={colors.destructive} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>إجمالي المستحق للموردين</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(outstandingTotal)}</Text>
              </View>
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name="search" size={18} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="ابحث باسم المورد"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                textAlign="right"
              />
            </View>
            <Text style={[styles.resultCount, { color: colors.mutedForeground }]}>
              {visibleSuppliers.length} مورد
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            {isLoading ? (
              <ActivityIndicator size="large" color={colors.primary} />
            ) : (
              <>
                <Feather name={isError ? 'alert-circle' : 'users'} size={42} color={colors.mutedForeground} />
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
                  {isError ? 'تعذر تحميل مستحقات الموردين. اسحب للتحديث وحاول مجددًا.' : 'لا توجد نتائج للموردين'}
                </Text>
                {isError && (
                  <Pressable onPress={() => refetch()} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
                    <Text style={[styles.retryText, { color: colors.primaryForeground }]}>إعادة المحاولة</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { padding: 16, paddingBottom: 36 },
  summaryCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18, borderWidth: 1, borderRadius: 16, marginBottom: 14 },
  summaryIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 3 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 21 },
  searchBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14, paddingVertical: 8 },
  resultCount: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginTop: 10, marginBottom: 8, textAlign: 'right' },
  supplierCard: { borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  supplierTop: { flexDirection: 'row', alignItems: 'center' },
  supplierIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  supplierNameWrap: { flex: 1 },
  supplierName: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  supplierStatus: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginTop: 2 },
  balanceBlock: { alignItems: 'flex-end', marginRight: 8 },
  balanceLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11 },
  balanceValue: { fontFamily: 'Cairo_700Bold', fontSize: 15, marginTop: 1 },
  supplierTotals: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, marginTop: 12, paddingTop: 10 },
  totalLabel: { fontFamily: 'Cairo_400Regular', fontSize: 11, marginBottom: 2 },
  totalValue: { fontFamily: 'Cairo_600SemiBold', fontSize: 13 },
  emptyState: { alignItems: 'center', paddingHorizontal: 18, paddingVertical: 48, gap: 12 },
  emptyText: { fontFamily: 'Cairo_400Regular', textAlign: 'center', fontSize: 14 },
  retryButton: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 8 },
  retryText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
});
