import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListCostsQueryKey,
  getListProjectsQueryKey,
  getListSiteMeasurementsQueryKey,
  useDeleteSiteMeasurement,
  useListProjects,
  useListSiteMeasurements,
  type SiteMeasurement,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { dimensionSummary, formatQty, methodInfo, unitLabel } from '@/lib/siteMeasurements';

export default function SiteMeasurementsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const projectId = Number(id);
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const project = projects?.find((item) => item.id === projectId);
  const { data: measurements = [], isLoading, isRefetching, refetch } = useListSiteMeasurements(projectId);
  const deleteMeasurement = useDeleteSiteMeasurement();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const quantityTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const measurement of measurements) {
      for (const item of measurement.items) {
        totals.set(item.unit, (totals.get(item.unit) ?? 0) + item.calculatedQuantity);
      }
    }
    return [...totals.entries()];
  }, [measurements]);
  const unpricedCount = measurements.filter((item) => item.costId === null).length;
  const pricedCount = measurements.length - unpricedCount;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(projectId) });
    queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
  };
  const openEditor = (params: { measurementId?: number } = {}) => {
    router.push({
      pathname: '/(site_engineer)/measurements/editor',
      params: {
        projectId: String(projectId),
        ...(params.measurementId ? { measurementId: String(params.measurementId) } : {}),
      },
    });
  };
  const toggle = (measurementId: number) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(measurementId)) next.delete(measurementId); else next.add(measurementId);
    return next;
  });

  const confirmDelete = (measurement: SiteMeasurement) => {
    Alert.alert('حذف الكيل', `هل تريد حذف «${measurement.title}»؟`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'حذف',
        style: 'destructive',
        onPress: () => deleteMeasurement.mutate({ id: measurement.id }, {
          onSuccess: refresh,
          onError: (error) => Alert.alert('تعذر الحذف', error.message || 'لا يمكن حذف هذا الكيل.'),
        }),
      },
    ]);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />}
      >
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.heroTop}>
            <View style={[styles.heroIcon, { backgroundColor: colors.primary + '18' }]}>
              <Feather name="home" size={19} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heroTitle, { color: colors.foreground }]} numberOfLines={1}>{project?.name ?? 'المشروع'}</Text>
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>دفتر الأكيال · {measurements.length} كيل</Text>
            </View>
          </View>
          <View style={styles.stats}>
            <Stat label="عدد الأكيال" value={String(measurements.length)} color={colors.primary} colors={colors} />
            <Stat label="بانتظار التسعير" value={String(unpricedCount)} color={colors.mutedForeground} colors={colors} />
            <Stat label="تم التسعير" value={String(pricedCount)} color={colors.accent} colors={colors} />
          </View>
          {quantityTotals.length > 0 ? (
            <View style={[styles.quantitySummary, { borderTopColor: colors.border }]}>
              {quantityTotals.map(([unit, quantity]) => (
                <View key={unit} style={styles.quantityLine}>
                  <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>مجموع {unitLabel(unit)}</Text>
                  <Text style={[styles.quantityValue, { color: colors.foreground }]}>{formatQty(quantity)} {unitLabel(unit)}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>ابدأ كيلًا جديدًا</Text>
        <View style={styles.quickRow}>
          <Pressable onPress={() => openEditor()} style={[styles.quickCard, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
            <Feather name="plus" size={20} color={colors.primaryForeground} />
            <Text style={[styles.quickTitle, { color: colors.primaryForeground }]}>إضافة قياس</Text>
          </Pressable>
        </View>

        {isLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 20 }} /> : null}
        {measurements.map((measurement) => {
          const open = expanded.has(measurement.id);
          const posted = measurement.costId !== null;
          return (
            <View key={measurement.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Pressable onPress={() => toggle(measurement.id)} style={styles.cardHeader}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.badgeRow}>
                    <View style={[styles.tradeBadge, { backgroundColor: (posted ? colors.accent : colors.mutedForeground) + '18' }]}>
                      <Feather name={posted ? 'check-circle' : 'clock'} size={11} color={posted ? colors.accent : colors.mutedForeground} />
                      <Text style={[styles.tradeBadgeText, { color: posted ? colors.accent : colors.mutedForeground }]}>{posted ? 'تم التسعير والترحيل' : 'بانتظار تسعير المدير'}</Text>
                    </View>
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>{measurement.title}</Text>
                  <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                    {measurement.date} · {measurement.items.length} قياس{measurement.craftsmanName ? ` · ${measurement.craftsmanName}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-start', gap: 4 }}>
                  <Text style={[styles.cardTotal, { color: colors.primary }]}>{measurement.items.length} بند</Text>
                  <Feather name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedForeground} />
                </View>
              </Pressable>

              {open ? (
                <View style={[styles.details, { borderTopColor: colors.border }]}>
                  {measurement.items.map((item, index) => (
                    <View key={`${measurement.id}-${index}`} style={[styles.itemRow, { borderBottomColor: colors.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.itemName, { color: colors.foreground }]}>{item.name}</Text>
                        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                          {methodInfo(item.method).short}: {dimensionSummary(item)}
                        </Text>
                        <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                          {formatQty(item.calculatedQuantity)} {unitLabel(item.unit)}
                        </Text>
                      </View>
                    </View>
                  ))}
                  {measurement.extras.map((extra, index) => (
                    <View key={`extra-${index}`} style={[styles.itemRow, { borderBottomColor: colors.border }]}>
                      <Text style={[styles.helper, { flex: 1, color: colors.mutedForeground }]}>ملاحظة: {extra.description}</Text>
                    </View>
                  ))}
                  {measurement.notes ? <Text style={[styles.helper, { color: colors.mutedForeground }]}>ملاحظات: {measurement.notes}</Text> : null}
                  {posted ? (
                    <Text style={[styles.helper, { color: colors.accent }]}>
                      {measurement.craftsmanName ? `سعّره المدير ورُحّل إلى حساب ${measurement.craftsmanName} ومصاريف المشروع.` : 'سعّره المدير ورُحّل إلى مصاريف المشروع.'}
                    </Text>
                  ) : (
                    <View style={styles.actions}>
                      <Pressable onPress={() => openEditor({ measurementId: measurement.id })} style={[styles.action, { borderColor: colors.border }]}>
                        <Feather name="edit-2" size={14} color={colors.primary} />
                        <Text style={[styles.actionText, { color: colors.foreground }]}>تعديل</Text>
                      </Pressable>
                      <Pressable onPress={() => confirmDelete(measurement)} style={[styles.action, { borderColor: colors.border }]}>
                        <Feather name="trash-2" size={14} color={colors.destructive} />
                        <Text style={[styles.actionText, { color: colors.foreground }]}>حذف</Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
        {!isLoading && measurements.length === 0 ? (
          <View style={[styles.empty, { borderColor: colors.border }]}>
            <Feather name="clipboard" size={24} color={colors.mutedForeground} />
            <Text style={[styles.helper, { color: colors.mutedForeground, textAlign: 'center' }]}>
              لا توجد قياسات بعد. أضف قياسًا جديدًا للبدء.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, color, colors }: { label: string; value: string; color: string; colors: ReturnType<typeof useColors> }) {
  return (
    <View style={[styles.stat, { backgroundColor: colors.background }]}>
      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.statValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 40, gap: 11 },
  hero: { borderWidth: 1, borderRadius: 16, padding: 13, gap: 11 },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16, textAlign: 'right' },
  stats: { flexDirection: 'row', gap: 7 },
  quantitySummary: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 5 },
  quantityLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  quantityValue: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  stat: { flex: 1, borderRadius: 11, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10 },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right', marginTop: 2 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickCard: { flexBasis: '31%', flexGrow: 1, minHeight: 72, borderWidth: 1, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', gap: 5 },
  quickTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  card: { borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', gap: 10, padding: 12 },
  badgeRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  tradeBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  tradeBadgeText: { fontFamily: 'Cairo_600SemiBold', fontSize: 10.5 },
  cardTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13.5, textAlign: 'right' },
  cardTotal: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 10.5, lineHeight: 17, textAlign: 'right' },
  details: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 4, gap: 4 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  itemName: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right' },
  itemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  actions: { flexDirection: 'row', gap: 7, marginTop: 7 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderWidth: 1, borderRadius: 10, paddingVertical: 8 },
  actionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  empty: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 14, padding: 24, alignItems: 'center', gap: 8 },
});
