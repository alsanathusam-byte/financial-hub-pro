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
  useUpdateSiteMeasurement,
  type SiteMeasurement,
} from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { DEFAULT_TRADES, dimensionSummary, formatAmount, formatQty, methodInfo, unitLabel } from '@/lib/siteMeasurements';

const ALL = '__all__';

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
  const updateMeasurement = useUpdateSiteMeasurement();
  const [tradeFilter, setTradeFilter] = useState(ALL);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const trades = useMemo(() => {
    const totals = new Map<string, { total: number; count: number }>();
    for (const measurement of measurements) {
      const entry = totals.get(measurement.trade) ?? { total: 0, count: 0 };
      entry.total += measurement.total;
      entry.count += 1;
      totals.set(measurement.trade, entry);
    }
    return [...totals.entries()].map(([name, value]) => ({ name, ...value }));
  }, [measurements]);
  const visible = tradeFilter === ALL ? measurements : measurements.filter((item) => item.trade === tradeFilter);
  const grandTotal = measurements.reduce((sum, item) => sum + item.total, 0);
  const postedTotal = measurements.filter((item) => item.costId !== null).reduce((sum, item) => sum + item.total, 0);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: getListSiteMeasurementsQueryKey(projectId) });
    queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
  };
  const openEditor = (params: { measurementId?: number; trade?: string } = {}) => {
    router.push({
      pathname: '/(site_engineer)/measurements/editor',
      params: {
        projectId: String(projectId),
        ...(params.measurementId ? { measurementId: String(params.measurementId) } : {}),
        ...(params.trade ? { trade: params.trade } : {}),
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

  const confirmPost = (measurement: SiteMeasurement) => {
    const target = measurement.craftsmanName ? `حساب ${measurement.craftsmanName} ومصاريف المشروع` : 'مصاريف المشروع';
    Alert.alert('ترحيل الكيل', `سيُسجل ${formatAmount(measurement.total)} في ${target}، ولن يمكن تعديل الكيل بعدها.`, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: 'ترحيل',
        onPress: () => updateMeasurement.mutate({
          id: measurement.id,
          data: {
            date: measurement.date,
            trade: measurement.trade,
            title: measurement.title,
            items: measurement.items.map((item) => ({
              name: item.name,
              method: item.method,
              length: item.length,
              width: item.width,
              height: item.height,
              quantity: item.quantity,
              repeat: item.repeat,
              deduction: item.deduction,
              unitPrice: item.unitPrice,
            })),
            extras: measurement.extras,
            notes: measurement.notes,
            craftsmanId: measurement.craftsmanId,
            addToProjectCosts: true,
          },
        }, {
          onSuccess: refresh,
          onError: (error) => Alert.alert('تعذر الترحيل', error.message || 'حاول مرة أخرى.'),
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
            <Stat label="إجمالي الأكيال" value={formatAmount(grandTotal)} color={colors.primary} colors={colors} />
            <Stat label="مرحّل" value={formatAmount(postedTotal)} color={colors.accent} colors={colors} />
            <Stat label="غير مرحّل" value={formatAmount(grandTotal - postedTotal)} color={colors.foreground} colors={colors} />
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>ابدأ كيلًا جديدًا</Text>
        <View style={styles.quickRow}>
          {DEFAULT_TRADES.map((trade) => (
            <Pressable key={trade.name} onPress={() => openEditor({ trade: trade.name })} style={[styles.quickCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Feather name={methodInfo(trade.method).icon} size={20} color={colors.primary} />
              <Text style={[styles.quickTitle, { color: colors.foreground }]}>{trade.name}</Text>
            </Pressable>
          ))}
          <Pressable onPress={() => openEditor()} style={[styles.quickCard, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
            <Feather name="plus" size={20} color={colors.primaryForeground} />
            <Text style={[styles.quickTitle, { color: colors.primaryForeground }]}>نوع آخر</Text>
          </Pressable>
        </View>

        {trades.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            {[{ name: ALL, total: grandTotal, count: measurements.length }, ...trades].map((trade) => {
              const active = tradeFilter === trade.name;
              return (
                <Pressable key={trade.name} onPress={() => setTradeFilter(trade.name)} style={[styles.filterChip, {
                  backgroundColor: active ? colors.primary : colors.card,
                  borderColor: active ? colors.primary : colors.border,
                }]}>
                  <Text style={[styles.filterName, { color: active ? colors.primaryForeground : colors.foreground }]}>
                    {trade.name === ALL ? 'الكل' : trade.name} ({trade.count})
                  </Text>
                  <Text style={[styles.filterTotal, { color: active ? colors.primaryForeground : colors.mutedForeground }]}>{formatAmount(trade.total)}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {isLoading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 20 }} /> : null}
        {visible.map((measurement) => {
          const open = expanded.has(measurement.id);
          const posted = measurement.costId !== null;
          return (
            <View key={measurement.id} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Pressable onPress={() => toggle(measurement.id)} style={styles.cardHeader}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.badgeRow}>
                    <View style={[styles.tradeBadge, { backgroundColor: colors.primary + '15' }]}>
                      <Text style={[styles.tradeBadgeText, { color: colors.primary }]}>{measurement.trade}</Text>
                    </View>
                    <View style={[styles.tradeBadge, { backgroundColor: (posted ? colors.accent : colors.mutedForeground) + '18' }]}>
                      <Feather name={posted ? 'check-circle' : 'clock'} size={11} color={posted ? colors.accent : colors.mutedForeground} />
                      <Text style={[styles.tradeBadgeText, { color: posted ? colors.accent : colors.mutedForeground }]}>{posted ? 'مرحّل' : 'غير مرحّل'}</Text>
                    </View>
                  </View>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>{measurement.title}</Text>
                  <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                    {measurement.date} · {measurement.items.length} بند{measurement.craftsmanName ? ` · ${measurement.craftsmanName}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-start', gap: 4 }}>
                  <Text style={[styles.cardTotal, { color: colors.primary }]}>{formatAmount(measurement.total)}</Text>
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
                          {formatQty(item.calculatedQuantity)} {unitLabel(item.unit)} × {formatAmount(item.unitPrice)}
                        </Text>
                      </View>
                      <Text style={[styles.itemAmount, { color: colors.foreground }]}>{formatAmount(item.amount)}</Text>
                    </View>
                  ))}
                  {measurement.extras.map((extra, index) => (
                    <View key={`extra-${index}`} style={[styles.itemRow, { borderBottomColor: colors.border }]}>
                      <Text style={[styles.helper, { flex: 1, color: colors.mutedForeground }]}>+ {extra.description}</Text>
                      <Text style={[styles.itemAmount, { color: colors.foreground }]}>{formatAmount(extra.amount)}</Text>
                    </View>
                  ))}
                  {measurement.notes ? <Text style={[styles.helper, { color: colors.mutedForeground }]}>ملاحظات: {measurement.notes}</Text> : null}
                  {posted ? (
                    <Text style={[styles.helper, { color: colors.accent }]}>
                      {measurement.craftsmanName ? `مرحّل إلى حساب ${measurement.craftsmanName} ومصاريف المشروع.` : 'مرحّل إلى مصاريف المشروع.'}
                    </Text>
                  ) : (
                    <View style={styles.actions}>
                      <Pressable onPress={() => confirmPost(measurement)} style={[styles.action, { backgroundColor: colors.primary, borderColor: colors.primary }]}>
                        <Feather name="send" size={14} color={colors.primaryForeground} />
                        <Text style={[styles.actionText, { color: colors.primaryForeground }]}>ترحيل</Text>
                      </Pressable>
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
        {!isLoading && visible.length === 0 ? (
          <View style={[styles.empty, { borderColor: colors.border }]}>
            <Feather name="clipboard" size={24} color={colors.mutedForeground} />
            <Text style={[styles.helper, { color: colors.mutedForeground, textAlign: 'center' }]}>
              لا توجد أكيال بعد. اختر نوع الكيل أعلاه للبدء.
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
  stat: { flex: 1, borderRadius: 11, paddingVertical: 8, paddingHorizontal: 6, alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 10 },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right', marginTop: 2 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickCard: { flexBasis: '31%', flexGrow: 1, minHeight: 72, borderWidth: 1, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center', gap: 5 },
  quickTitle: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  filterRow: { gap: 7, paddingVertical: 2 },
  filterChip: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 6, alignItems: 'center' },
  filterName: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  filterTotal: { fontFamily: 'Cairo_400Regular', fontSize: 10 },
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
