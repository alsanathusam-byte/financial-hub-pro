import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Linking } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useGetProjectSummary, useExportReport, ExportRequestReportType, ExportRequestFormat } from '@workspace/api-client-react';
import { useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function OwnerProjectDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const { data: summary, isLoading, refetch } = useGetProjectSummary(Number(id));
  const exportMutation = useExportReport();

  const [activeTab, setActiveTab] = useState<'overview' | 'details'>('overview');

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'project' as ExportRequestReportType, format: formatType, projectId: Number(id) } },
      {
        onSuccess: (res) => {
          Linking.openURL(res.url);
        }
      }
    );
  };

  if (isLoading || !summary) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // Combine and sort details for details tab
  const allDetails = [
    ...summary.costs.map(c => ({ id: `c_${c.id}`, date: c.date, title: c.description, amount: c.amount, type: 'cost', icon: 'shopping-bag' })),
    ...summary.formworkEntries.filter(e => e.status === 'submitted').map(e => ({ id: `fe_${e.id}`, date: e.date, title: `طوبار - ${e.craftsmanName}`, amount: (e.days * e.dailyWage) + e.extraAmount, type: 'formwork', icon: 'clock' })),
    ...summary.pourEntries.filter(e => e.status === 'submitted').map(e => ({ id: `pe_${e.id}`, date: e.date, title: e.description, amount: e.cost, type: 'pour', icon: 'droplet' }))
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.projectTitle, { color: colors.foreground }]}>{summary.project.name}</Text>
        <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{summary.project.location || 'لا يوجد موقع'}</Text>
        
        <View style={styles.exportRow}>
          <Pressable 
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('pdf' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="file-text" size={14} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير PDF</Text>
          </Pressable>
          <Pressable 
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleExport('xlsx' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="grid" size={14} color={colors.primary} />
            <Text style={[styles.exportText, { color: colors.primary }]}>تصدير Excel</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.tabsRow}>
        {[
          { id: 'overview', label: 'ملخص التكاليف' },
          { id: 'details', label: 'تفاصيل الحركات' },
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

      <ScrollView style={styles.content} contentContainerStyle={{ paddingBottom: 24 }}>
        {activeTab === 'overview' && (
          <View>
             <View style={[styles.mainSummaryCard, { backgroundColor: colors.primary }]}>
                <Text style={[styles.mainSummaryLabel, { color: colors.primaryForeground }]}>إجمالي التكاليف المعتمدة</Text>
                <Text style={[styles.mainSummaryValue, { color: colors.primaryForeground }]}>{formatJOD(summary.totalCosts)}</Text>
             </View>

             <Text style={[styles.sectionTitle, { color: colors.foreground }]}>تفصيل التكاليف</Text>

            <View style={styles.overviewGrid}>
              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.iconContainer, { backgroundColor: colors.accent + '1A', marginBottom: 12 }]}>
                  <Feather name="clock" size={20} color={colors.accent} />
                </View>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>يوميات الطوبار</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(summary.totalFormwork)}</Text>
              </View>

              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A', marginBottom: 12 }]}>
                  <Feather name="droplet" size={20} color={colors.primary} />
                </View>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>تكاليف الصب</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(summary.totalPours)}</Text>
              </View>

              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.iconContainer, { backgroundColor: colors.destructive + '1A', marginBottom: 12 }]}>
                  <Feather name="shopping-bag" size={20} color={colors.destructive} />
                </View>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المواد المباشرة والمصاريف</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(summary.totalMaterials)}</Text>
              </View>
            </View>
          </View>
        )}

        {activeTab === 'details' && (
          <View>
            {allDetails.map(item => (
              <View key={item.id} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.listItemIcon, { backgroundColor: colors.primary + '1A' }]}>
                  <Feather name={item.icon as any} size={20} color={colors.primary} />
                </View>
                <View style={styles.listItemContent}>
                  <View style={styles.listItemHeader}>
                    <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{item.title}</Text>
                    <Text style={[styles.listItemAmount, { color: colors.foreground }]}>{formatJOD(item.amount)}</Text>
                  </View>
                  <Text style={[styles.listItemSubtitle, { color: colors.mutedForeground }]}>
                    {format(new Date(item.date), 'dd MMM yyyy', { locale: ar })}
                  </Text>
                </View>
              </View>
            ))}

            {allDetails.length === 0 && (
              <View style={styles.emptyState}>
                <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد حركات معتمدة</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 20, borderBottomWidth: 1 },
  projectTitle: { fontFamily: 'Cairo_700Bold', fontSize: 24, marginBottom: 4 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 16, marginBottom: 16 },
  exportRow: { flexDirection: 'row', gap: 12 },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderWidth: 1, borderRadius: 8 },
  exportText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  tabsRow: { flexDirection: 'row', padding: 16, gap: 12 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderRadius: 20 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  content: { flex: 1, paddingHorizontal: 16 },
  mainSummaryCard: { padding: 24, borderRadius: 16, alignItems: 'center', marginBottom: 24 },
  mainSummaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8 },
  mainSummaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 32 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 16 },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  summaryCard: { width: '48%', padding: 16, borderRadius: 12, borderWidth: 1 },
  iconContainer: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 8 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  listItem: { flexDirection: 'row', alignItems: 'center', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12 },
  listItemIcon: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  listItemContent: { flex: 1 },
  listItemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  listItemSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 }
});
