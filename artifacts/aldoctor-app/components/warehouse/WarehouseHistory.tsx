import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { WarehouseMovement, useExportReport } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

type Colors = ReturnType<typeof useColors>;

function formatAmount(value: number): string {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;
}

export function WarehouseHistory({
  mode,
  movements,
  projectOptions,
  onEdit,
  onDelete,
}: {
  mode: 'receipt' | 'issue';
  movements: WarehouseMovement[];
  projectOptions: { id: number; name: string }[];
  onEdit: (movement: WarehouseMovement) => void;
  onDelete: (movement: WarehouseMovement) => void;
}) {
  const colors = useColors();
  const [search, setSearch] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | null>(null);
  const exportMutation = useExportReport();
  const isReceipt = mode === 'receipt';

  const rows = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return movements
      .filter((movement) => movement.type === mode)
      .filter((movement) => isReceipt || projectId === null || movement.projectId === projectId)
      .map((movement) => ({
        movement,
        items: movement.items.filter((item) => !query || item.itemName.toLocaleLowerCase().includes(query)),
      }))
      .filter((row) => row.items.length > 0 || (!query && row.movement.items.length === 0));
  }, [movements, mode, isReceipt, projectId, search]);

  const total = rows.reduce((sum, row) => sum + row.items.reduce((acc, item) => acc + item.totalAmount, 0), 0);
  const lineCount = rows.reduce((sum, row) => sum + row.items.length, 0);

  const runExport = (format: 'pdf' | 'xlsx') => {
    setExportError(null);
    setExportingFormat(format);
    exportMutation.mutate(
      {
        data: {
          reportType: isReceipt ? 'warehouse_receipts' : 'warehouse_issues',
          format,
          materialSearch: search.trim() || undefined,
          projectId: !isReceipt && projectId !== null ? projectId : undefined,
        },
      },
      {
        onSuccess: (res) => {
          setExportingFormat(null);
          Linking.openURL(res.url).catch(() => setExportError('تعذر فتح ملف التصدير.'));
        },
        onError: (error: any) => {
          setExportingFormat(null);
          setExportError(error?.message || 'فشل تصدير التقرير.');
        },
      },
    );
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.foreground }]}>{isReceipt ? 'سجل المدخلات' : 'سجل المخرجات'}</Text>
      <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
        <Feather name="search" size={17} color={colors.mutedForeground} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="ابحث باسم المادة في السجل"
          placeholderTextColor={colors.mutedForeground}
          style={[styles.searchInput, { color: colors.foreground }]}
          textAlign="right"
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')} hitSlop={8}>
            <Feather name="x" size={16} color={colors.mutedForeground} />
          </Pressable>
        )}
      </View>
      {!isReceipt && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {[{ id: null as number | null, name: 'كل المشاريع' }, ...projectOptions].map((project) => {
            const active = projectId === project.id;
            return (
              <Pressable
                key={project.id ?? 'all'}
                onPress={() => setProjectId(project.id)}
                style={[styles.chip, { backgroundColor: active ? colors.primary : colors.background, borderColor: active ? colors.primary : colors.border }]}
              >
                <Text style={[styles.chipText, { color: active ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
      <View style={styles.exportRow}>
        {(['pdf', 'xlsx'] as const).map((format) => (
          <Pressable
            key={format}
            onPress={() => runExport(format)}
            disabled={exportMutation.isPending}
            style={[styles.exportButton, { borderColor: colors.primary, opacity: exportMutation.isPending && exportingFormat !== format ? 0.5 : 1 }]}
          >
            {exportingFormat === format ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <Feather name={format === 'pdf' ? 'file-text' : 'grid'} size={15} color={colors.primary} />
            )}
            <Text style={[styles.exportText, { color: colors.primary }]}>{format === 'pdf' ? 'تصدير PDF' : 'تصدير Excel'}</Text>
          </Pressable>
        ))}
      </View>
      {exportError && <Text style={[styles.error, { color: colors.destructive }]}>{exportError}</Text>}
      <View style={[styles.totalBar, { backgroundColor: colors.background, borderColor: colors.border }]}>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>{lineCount} بند مطابق</Text>
        <Text style={[styles.total, { color: isReceipt ? colors.primary : colors.destructive }]}>{formatAmount(total)}</Text>
      </View>
      {rows.map(({ movement, items }) => {
        const subtotal = items.reduce((acc, item) => acc + item.totalAmount, 0);
        return (
          <View key={`${movement.type}-${movement.id}`} style={[styles.row, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <View style={styles.rowTop}>
              <View style={[styles.icon, { backgroundColor: (isReceipt ? colors.primary : colors.destructive) + '18' }]}>
                <Feather name={isReceipt ? 'arrow-down-left' : 'arrow-up-right'} size={17} color={isReceipt ? colors.primary : colors.destructive} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: colors.foreground }]}>
                  {isReceipt ? movement.label : movement.projectName ?? 'مشروع غير معروف'}
                </Text>
                <Text style={[styles.meta, { color: colors.mutedForeground }]}>
                  {movement.date}{movement.supplierName ? ` • ${movement.supplierName}` : ''}
                </Text>
              </View>
              <Text style={[styles.amount, { color: isReceipt ? colors.primary : colors.destructive }]}>
                {isReceipt ? '+' : '-'}{formatAmount(subtotal)}
              </Text>
            </View>
            <View style={[styles.items, { borderTopColor: colors.border }]}>
              {items.map((item, index) => (
                <Text key={`${movement.id}-${index}`} style={[styles.item, { color: colors.mutedForeground }]}>
                  {item.itemName} · {item.quantity} × {item.unitPrice.toFixed(3)} = {formatAmount(item.totalAmount)}
                </Text>
              ))}
              {items.length < movement.items.length && (
                <Text style={[styles.item, { color: colors.primary }]}>إجمالي الحركة كاملة: {formatAmount(movement.amount)}</Text>
              )}
            </View>
            <View style={styles.actions}>
              <Pressable onPress={() => onEdit(movement)} style={[styles.action, { borderColor: colors.primary + '55', backgroundColor: colors.primary + '10' }]}>
                <Feather name="edit-2" size={14} color={colors.primary} />
                <Text style={[styles.actionText, { color: colors.primary }]}>تعديل</Text>
              </Pressable>
              <Pressable onPress={() => onDelete(movement)} style={[styles.action, { borderColor: colors.destructive + '55', backgroundColor: colors.destructive + '10' }]}>
                <Feather name="trash-2" size={14} color={colors.destructive} />
                <Text style={[styles.actionText, { color: colors.destructive }]}>حذف</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      {rows.length === 0 && (
        <View style={styles.empty}>
          <Feather name="inbox" size={26} color={colors.mutedForeground} />
          <Text style={[styles.meta, { color: colors.mutedForeground }]}>
            {search || projectId !== null ? 'لا توجد بنود مطابقة للبحث.' : isReceipt ? 'لا توجد توريدات مسجلة بعد.' : 'لا توجد عمليات صرف مسجلة بعد.'}
          </Text>
        </View>
      )}
    </View>
  );
}

export function MaterialPicker<T extends { id: number; name: string; unitPrice: number; available: number }>({
  materials,
  onPick,
  placeholder,
  isDisabled,
  isSelected,
}: {
  materials: T[];
  onPick: (material: T) => void;
  placeholder: string;
  isDisabled?: (material: T) => boolean;
  isSelected?: (material: T) => boolean;
}) {
  const colors = useColors();
  const [search, setSearch] = useState('');
  const query = search.trim().toLocaleLowerCase();
  const results = materials.filter((material) => !query || material.name.toLocaleLowerCase().includes(query)).slice(0, 8);
  return (
    <View>
      <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
        <Feather name="search" size={17} color={colors.mutedForeground} />
        <TextInput value={search} onChangeText={setSearch} placeholder={placeholder} placeholderTextColor={colors.mutedForeground} style={[styles.searchInput, { color: colors.foreground }]} textAlign="right" />
      </View>
      {query.length > 0 && results.map((material) => {
        const disabled = isDisabled?.(material) ?? false;
        const selected = isSelected?.(material) ?? false;
        return (
          <Pressable
            key={material.id}
            disabled={disabled}
            onPress={() => { onPick(material); setSearch(''); }}
            style={[styles.result, { borderBottomColor: colors.border, opacity: disabled ? 0.55 : 1 }]}
          >
            <View style={[styles.icon, { backgroundColor: colors.primary + '18' }]}>
              <Feather name="package" size={17} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: colors.foreground }]}>{material.name}</Text>
              <Text style={[styles.meta, { color: colors.mutedForeground }]}>متاح {material.available} • {formatAmount(material.unitPrice)} للوحدة</Text>
            </View>
            <Feather name={selected ? 'check' : 'plus'} size={18} color={colors.primary} />
          </Pressable>
        );
      })}
      {query.length > 0 && results.length === 0 && (
        <Text style={[styles.meta, { color: colors.mutedForeground, marginTop: 8 }]}>لا توجد مادة بهذا الاسم.</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 18, padding: 14, marginTop: 14 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 17, textAlign: 'right', marginBottom: 8 },
  searchBox: { minHeight: 46, borderWidth: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginTop: 8 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  chips: { gap: 8, paddingVertical: 10 },
  chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  exportRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  exportButton: { flex: 1, minHeight: 40, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  exportText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  error: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right', marginTop: 6 },
  totalBar: { borderWidth: 1, borderRadius: 12, padding: 10, marginTop: 10, marginBottom: 6, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  total: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  row: { borderWidth: 1, borderRadius: 14, padding: 11, marginTop: 8 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  icon: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  rowTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  meta: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right' },
  amount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  items: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 9, paddingTop: 6 },
  item: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 9 },
  action: { minHeight: 32, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 22 },
  result: { minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
});
