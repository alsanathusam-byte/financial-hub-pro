import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable, Linking } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useGetSupervisorReport, useExportReport, ExportRequestReportType, ExportRequestFormat } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function FormworkReportsScreen() {
  const colors = useColors();
  const { data: report, isLoading, refetch, isRefetching } = useGetSupervisorReport();
  const exportMutation = useExportReport();

  const [activeTab, setActiveTab] = useState<'entries' | 'workers'>('workers');

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'supervisor' as ExportRequestReportType, format: formatType } },
      {
        onSuccess: (res) => {
          Linking.openURL(res.url);
        }
      }
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.summaryCard, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>إجمالي المنجز</Text>
            <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(report?.totalWork || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
            <Text style={[styles.summaryValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
            <Text style={[styles.summaryValue, { color: report && report.remaining > 0 ? colors.accent : colors.mutedForeground }]}>
              {formatJOD(report?.remaining || 0)}
            </Text>
          </View>
        </View>

        <View style={styles.exportRow}>
          <Pressable 
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="file-text" size={16} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير PDF</Text>
          </Pressable>
          <Pressable 
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="grid" size={16} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير Excel</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.tabsRow}>
        {[
          { id: 'workers', label: 'حسب الصنايعي/العامل' },
          { id: 'entries', label: 'اليوميات' },
        ].map(tab => (
          <Pressable
            key={tab.id}
            style={[
              styles.tab, 
              { 
                backgroundColor: activeTab === tab.id ? colors.primary : colors.card,
                borderColor: colors.border
              }
            ]}
            onPress={() => setActiveTab(tab.id as any)}
          >
            <Text style={[
              styles.tabText, 
              { color: activeTab === tab.id ? colors.primaryForeground : colors.foreground }
            ]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {activeTab === 'workers' && (
        <FlatList
          data={report?.workerTotals}
          keyExtractor={(item) => `w_${item.craftsmanId}`}
          contentContainerStyle={styles.listContent}
          onRefresh={refetch}
          refreshing={isRefetching}
          renderItem={({ item }) => (
            <View style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
                <Feather name="user" size={20} color={colors.primary} />
              </View>
              <View style={styles.transactionContent}>
                <View style={styles.transactionHeader}>
                  <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{item.craftsmanName}</Text>
                  <Text style={[styles.transactionAmount, { color: colors.foreground }]}>
                    {formatJOD(item.totalAmount)}
                  </Text>
                </View>
                <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]}>
                  إجمالي الأيام المنجزة: {item.totalDays}
                </Text>
              </View>
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Feather name="users" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد عمال</Text>
            </View>
          }
        />
      )}

      {activeTab === 'entries' && (
        <FlatList
          data={report?.formworkEntries}
          keyExtractor={(item) => `e_${item.id}`}
          contentContainerStyle={styles.listContent}
          onRefresh={refetch}
          refreshing={isRefetching}
          renderItem={({ item }) => (
            <View style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
                <Feather name="clock" size={20} color={colors.primary} />
              </View>
              <View style={styles.transactionContent}>
                <View style={styles.transactionHeader}>
                  <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{item.craftsmanName}</Text>
                  <Text style={[styles.transactionAmount, { color: colors.foreground }]}>
                    {formatJOD(item.days * item.dailyWage + item.extraAmount)}
                  </Text>
                </View>
                <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]}>
                  {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })} • {item.projectName}
                </Text>
                <View style={{ flexDirection: 'row', gap: 12, marginTop: 4 }}>
                   <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>{item.days} أيام</Text>
                   <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>يومية: {item.dailyWage}</Text>
                   {item.extraAmount > 0 && <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.accent }}>إضافي: {item.extraAmount}</Text>}
                </View>
                <View style={{ marginTop: 6, alignSelf: 'flex-start' }}>
                  <Text style={{ fontFamily: 'Cairo_600SemiBold', fontSize: 11, color: item.status === 'submitted' ? '#10B981' : colors.mutedForeground, backgroundColor: item.status === 'submitted' ? '#10B9811A' : colors.muted, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
                    {item.status === 'submitted' ? 'معتمد' : 'مسودة'}
                  </Text>
                </View>
              </View>
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
              <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد يوميات</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  summaryCard: { padding: 20, borderBottomWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  summaryCol: { alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 4 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  exportRow: { flexDirection: 'row', gap: 12 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderWidth: 1, borderRadius: 8 },
  exportText: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  tabsRow: { flexDirection: 'row', padding: 16, gap: 12 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderRadius: 20 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  listContent: { padding: 16, paddingBottom: 40 },
  transactionCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12, alignItems: 'center' },
  iconContainer: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  transactionContent: { flex: 1 },
  transactionHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  transactionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  transactionAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  transactionSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 }
});
