import React, { useMemo, useState } from 'react';
import { Feather } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { WarehouseMaterial } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

function formatAmount(value: number): string {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;
}

export function WarehouseBalances({
  materials,
  onRestock,
  onArchive,
}: {
  materials: WarehouseMaterial[];
  onRestock: (material: WarehouseMaterial) => void;
  onArchive?: (material: WarehouseMaterial) => void;
}) {
  const colors = useColors();
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return materials.filter((material) => material.name.toLocaleLowerCase().includes(query));
  }, [materials, search]);

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>أرصدة المواد</Text>
        <Text style={[styles.helper, { color: colors.mutedForeground }]}>ابحث عن المادة لمراجعة الكمية أو إضافة توريد جديد.</Text>
      </View>
      <View style={[styles.searchBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Feather name="search" size={17} color={colors.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="ابحث باسم المادة"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.search, { color: colors.foreground }]}
          textAlign="right"
        />
        {!!search && (
          <Pressable onPress={() => setSearch('')} hitSlop={8} accessibilityLabel="مسح البحث">
            <Feather name="x" size={17} color={colors.mutedForeground} />
          </Pressable>
        )}
      </View>
      {filtered.map((material) => (
        <View
          key={material.id}
          style={[styles.card, { backgroundColor: colors.card, borderColor: material.lowStock ? colors.destructive : colors.border }]}
        >
          <View style={styles.titleRow}>
            <View style={[styles.icon, { backgroundColor: material.lowStock ? colors.destructive + '18' : colors.secondary }]}>
              <Feather name={material.lowStock ? 'alert-triangle' : 'package'} size={17} color={material.lowStock ? colors.destructive : colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.materialName, { color: colors.foreground }]}>{material.name}</Text>
              <Text style={[styles.price, { color: colors.mutedForeground }]}>السعر الإفرادي الحالي: {formatAmount(material.unitPrice)}</Text>
            </View>
            {material.lowStock && <Text style={[styles.lowStock, { color: colors.destructive }]}>مخزون منخفض</Text>}
          </View>
          <View style={styles.stats}>
            <Stat label="المورّد" value={material.totalReceived} colors={colors} />
            <Stat label="المأخوذ" value={material.totalIssued} colors={colors} />
            <Stat label="المتبقي" value={material.available} colors={colors} emphasize />
          </View>
          <View style={styles.actions}>
            <Pressable
              onPress={() => onRestock(material)}
              style={[styles.restock, { backgroundColor: colors.primary, flex: onArchive ? 1 : undefined }]}
              accessibilityRole="button"
            >
              <Feather name="plus" size={16} color={colors.primaryForeground} />
              <Text style={[styles.restockText, { color: colors.primaryForeground }]}>إضافة كمية</Text>
            </Pressable>
            {onArchive && (
              <Pressable
                onPress={() => onArchive(material)}
                disabled={material.available > 0}
                style={[
                  styles.archive,
                  {
                    borderColor: material.available > 0 ? colors.border : colors.destructive + '55',
                    opacity: material.available > 0 ? 0.55 : 1,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={material.available > 0 ? 'يجب تصريف الرصيد قبل أرشفة المادة' : `أرشفة ${material.name}`}
              >
                <Feather name="archive" size={15} color={material.available > 0 ? colors.mutedForeground : colors.destructive} />
                <Text style={[styles.archiveText, { color: material.available > 0 ? colors.mutedForeground : colors.destructive }]}>
                  {material.available > 0 ? 'أرشفة بعد تصريف الرصيد' : 'أرشفة المادة'}
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      ))}
      {materials.length === 0 && <Text style={[styles.empty, { color: colors.mutedForeground }]}>لا توجد مواد في المستودع بعد.</Text>}
      {materials.length > 0 && filtered.length === 0 && <Text style={[styles.empty, { color: colors.mutedForeground }]}>لا توجد مادة تطابق البحث.</Text>}
    </View>
  );
}

function Stat({ label, value, colors, emphasize = false }: {
  label: string;
  value: number;
  colors: ReturnType<typeof useColors>;
  emphasize?: boolean;
}) {
  return (
    <View style={[styles.stat, { backgroundColor: colors.background, borderColor: colors.border }]}>
      <Text style={[styles.statValue, { color: emphasize ? colors.primary : colors.foreground }]}>{value.toLocaleString('en-US')}</Text>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 20 },
  header: { marginBottom: 10 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 19, textAlign: 'right' },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 3 },
  searchBox: { minHeight: 46, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  search: { flex: 1, minHeight: 44, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  card: { borderWidth: 1, borderRadius: 15, padding: 13, marginBottom: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  icon: { width: 35, height: 35, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  materialName: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  price: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 1 },
  lowStock: { fontFamily: 'Cairo_700Bold', fontSize: 10 },
  stats: { flexDirection: 'row', gap: 7, marginTop: 12 },
  stat: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10, marginTop: 1 },
  restock: { minHeight: 39, borderRadius: 10, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  restockText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  archive: { minHeight: 39, borderWidth: 1, borderRadius: 10, marginTop: 10, paddingHorizontal: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  archiveText: { fontFamily: 'Cairo_700Bold', fontSize: 11 },
  empty: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', paddingVertical: 18 },
});
