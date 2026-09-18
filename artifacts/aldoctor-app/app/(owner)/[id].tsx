import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, ActivityIndicator, Linking, Modal, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useGetProjectSummary, useListCostInquiries, useExportReport, ExportRequestReportType, ExportRequestFormat, CostEntry, CostInquiry } from '@workspace/api-client-react';
import { useLocalSearchParams } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { CostDetailsModal } from '@/components/CostDetailsModal';
import { InvoiceImageViewer } from '@/components/InvoiceImageViewer';
import { CostInquiryThread } from '@/components/CostInquiryThread';
import { OwnerCostNoteModal } from '@/components/OwnerCostNoteModal';

export default function OwnerProjectDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const { data: summary, isLoading, refetch } = useGetProjectSummary(Number(id));
  const { data: inquiries, refetch: refetchInquiries } = useListCostInquiries(Number(id));
  const exportMutation = useExportReport();
  const unreadInquiryCount = (inquiries ?? []).reduce((total, inquiry) => total + inquiry.unreadCount, 0);

  const [activeTab, setActiveTab] = useState<'overview' | 'costs'>('overview');
  const [viewingCostDetails, setViewingCostDetails] = useState<CostEntry | null>(null);
  const [noteCost, setNoteCost] = useState<CostEntry | null>(null);
  const [viewingInvoiceImages, setViewingInvoiceImages] = useState<string[] | null>(null);
  const [invoiceImageIndex, setInvoiceImageIndex] = useState(0);

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'project' as ExportRequestReportType, format: formatType, projectId: Number(id) } },
      {
        onSuccess: (res) => {
          void Linking.openURL(res.url).catch(() => {
            Alert.alert('تعذر فتح الملف', 'تم إنشاء الملف، لكن تعذر فتح رابط التحميل.');
          });
        },
        onError: () => {
          Alert.alert('تعذر تصدير التقرير', 'تحقق من الاتصال وحاول مرة أخرى.');
        },
      }
    );
  };
  const handleCostExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'project_costs' as ExportRequestReportType, format: formatType, projectId: Number(id) } },
      {
        onSuccess: (res) => {
          void Linking.openURL(res.url).catch(() => {
            Alert.alert('تعذر فتح الملف', 'تم إنشاء الملف، لكن تعذر فتح رابط التحميل.');
          });
        },
        onError: () => {
          Alert.alert('تعذر تصدير التقرير', 'تحقق من الاتصال وحاول مرة أخرى.');
        },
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

  // The server returns exactly the manager-visible expense/invoice list for owners.
  const expenseCosts = summary.costs;
  const expenseTotal = summary.totalMaterials;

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
        <Text style={[styles.costExportTitle, { color: colors.foreground }]}>تصدير المصاريف والفواتير فقط</Text>
        <View style={styles.exportRow}>
          <Pressable
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleCostExport('pdf' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="file-text" size={14} color={colors.accent} />
            <Text style={[styles.exportText, { color: colors.accent }]}>PDF</Text>
          </Pressable>
          <Pressable
            style={[styles.exportBtn, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={() => handleCostExport('xlsx' as ExportRequestFormat)}
            disabled={exportMutation.isPending}
          >
            <Feather name="grid" size={14} color={colors.accent} />
            <Text style={[styles.exportText, { color: colors.accent }]}>Excel</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.tabsRow}>
        {[
          { id: 'overview', label: 'ملخص التكاليف' },
          { id: 'costs', label: 'المصاريف والفواتير' },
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
                 <Text style={[styles.mainSummaryLabel, { color: colors.primaryForeground }]}>إجمالي المصاريف والفواتير</Text>
                 <Text style={[styles.mainSummaryValue, { color: colors.primaryForeground }]}>{formatJOD(expenseTotal)}</Text>
                 <View style={styles.marginSummaryRow}>
                   <Text style={[styles.marginSummaryLabel, { color: colors.primaryForeground + 'CC' }]}>نسبة المرابحة</Text>
                   <Text style={[styles.marginSummaryValue, { color: colors.primaryForeground }]}>{summary.profitMargin}%</Text>
                 </View>
                 <View style={styles.marginSummaryRow}>
                   <Text style={[styles.marginSummaryLabel, { color: colors.primaryForeground + 'CC' }]}>المجموع الكلي بعد المرابحة</Text>
                   <Text style={[styles.marginSummaryValue, { color: colors.primaryForeground }]}>{formatJOD(summary.totalWithMargin)}</Text>
                 </View>
             </View>

              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>المصاريف والفواتير</Text>

            <View style={styles.overviewGrid}>
              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={[styles.iconContainer, { backgroundColor: colors.destructive + '1A', marginBottom: 12 }]}>
                    <Feather name="shopping-bag" size={20} color={colors.destructive} />
                </View>
                  <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>عدد المصاريف والفواتير</Text>
                  <Text style={[styles.summaryValue, { color: colors.foreground }]}>{expenseCosts.length}</Text>
              </View>
              <Text style={[styles.sectionTitle, { color: colors.foreground, marginTop: 24 }]}>استفسارات المصاريف</Text>
               {unreadInquiryCount > 0 && (
                 <View style={[styles.unreadBanner, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '35' }]}>
                   <Feather name="bell" size={16} color={colors.primary} />
                   <Text style={[styles.unreadBannerText, { color: colors.primary }]}>
                     لديك {unreadInquiryCount} رد جديد على الاستفسارات
                   </Text>
                 </View>
               )}
              {(inquiries ?? []).map((inquiry) => (
                <CostInquiryThread
                  key={inquiry.id}
                  inquiry={inquiry}
                  colors={colors}
                  canReply
                  onUpdated={() => refetchInquiries()}
                  canDelete
                  onDeleted={() => refetchInquiries()}
                  markReadOnOpen
                />
              ))}
              {(inquiries ?? []).length === 0 && (
                <Text style={[styles.emptyInquiryText, { color: colors.mutedForeground }]}>لا توجد استفسارات على المصاريف</Text>
              )}

              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A', marginBottom: 12 }]}>
                    <Feather name="file-text" size={20} color={colors.primary} />
                </View>
                  <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>اضغط لعرض القائمة</Text>
                  <Text style={[styles.summaryValue, { color: colors.foreground }]}>تفاصيل</Text>
              </View>
            </View>
          </View>
        )}

         {activeTab === 'costs' && (
          <View>
             <View style={[styles.expensesTotal, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '40' }]}>
               <Text style={[styles.expensesTotalLabel, { color: colors.mutedForeground }]}>مجموع المصاريف والفواتير</Text>
               <Text style={[styles.expensesTotalValue, { color: colors.primary }]}>{formatJOD(expenseTotal)}</Text>
             </View>
             {expenseCosts.map((cost) => (
               <OwnerCostCard
                 key={cost.id}
                 cost={cost}
                 colors={colors}
                 formatJOD={formatJOD}
                 onPress={() => setViewingCostDetails(cost)}
                 onViewInvoice={() => {
                   setInvoiceImageIndex(0);
                   setViewingInvoiceImages(invoiceUrlsForCost(cost));
                 }}
               />
             ))}
             {expenseCosts.length === 0 && (
              <View style={styles.emptyState}>
                <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
                 <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد مصاريف أو فواتير</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>

       <CostDetailsModal
         cost={viewingCostDetails}
         colors={colors}
         formatJOD={formatJOD}
         visible={viewingCostDetails !== null}
         onClose={() => setViewingCostDetails(null)}
          onAskInquiry={() => {
            if (viewingCostDetails) {
              setNoteCost(viewingCostDetails);
              setViewingCostDetails(null);
            }
          }}
         onViewInvoice={(invoiceIndex, invoicePhotoUrl) => {
           const urls = viewingCostDetails ? invoiceUrlsForCost(viewingCostDetails) : [];
           if (urls.length === 0) return;
           const matchingIndex = invoicePhotoUrl ? urls.indexOf(invoicePhotoUrl) : -1;
           setInvoiceImageIndex(Math.min(Math.max(matchingIndex >= 0 ? matchingIndex : invoiceIndex, 0), urls.length - 1));
           setViewingInvoiceImages(urls);
         }}
       />

        <OwnerCostNoteModal
          cost={noteCost}
          inquiry={(inquiries ?? []).find((inquiry) => inquiry.costId === noteCost?.id)}
          colors={colors}
          visible={noteCost !== null}
          onClose={() => setNoteCost(null)}
          onSent={() => {
            void refetchInquiries();
          }}
        />

       <InvoiceImageViewer
         visible={viewingInvoiceImages !== null}
         images={viewingInvoiceImages}
         initialIndex={invoiceImageIndex}
         colors={colors}
         onIndexChange={setInvoiceImageIndex}
         onClose={() => setViewingInvoiceImages(null)}
       />
    </View>
  );
}

function invoiceUrlsForCost(cost: CostEntry): string[] {
  if (cost.invoicePhotoUrls && cost.invoicePhotoUrls.length > 0) return cost.invoicePhotoUrls;
  return cost.invoicePhotoUrl ? [cost.invoicePhotoUrl] : [];
}

function costDisplayName(cost: CostEntry): string {
  return cost.supplierName?.trim() || cost.items?.find((item) => item.itemName.trim())?.itemName || cost.description;
}

function OwnerCostCard({
  cost,
  colors,
  formatJOD,
  onPress,
  onViewInvoice,
}: {
  cost: CostEntry;
  colors: any;
  formatJOD: (amount: number) => string;
  onPress: () => void;
  onViewInvoice: () => void;
}) {
  const invoiceUrls = invoiceUrlsForCost(cost);
  return (
    <Pressable
      onPress={onPress}
      style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}
      accessibilityLabel="عرض تفاصيل المصروف"
    >
      <View style={styles.listItemHeader}>
        <Pressable
          disabled={invoiceUrls.length === 0}
          onPress={onViewInvoice}
          style={{ flex: 1 }}
          accessibilityLabel={invoiceUrls.length > 0 ? 'فتح صورة الفاتورة من العنوان' : undefined}
        >
          <Text style={[styles.listItemTitle, { color: colors.foreground }]} numberOfLines={1}>
            {costDisplayName(cost)}
          </Text>
        </Pressable>
        <Text style={[styles.listItemAmount, { color: cost.isReturned ? colors.destructive : colors.primary }]}>
          {cost.isReturned ? `−${formatJOD(Math.abs(cost.amount))}` : formatJOD(cost.amount)}
        </Text>
      </View>
      <View style={styles.listItemFooter}>
        <Text style={[styles.listItemSubtitle, { color: colors.mutedForeground }]}>
          {format(new Date(cost.date), 'dd MMM yyyy', { locale: ar })}
        </Text>
        {cost.isReturned && (
          <Text style={[styles.returnedLabel, { color: colors.destructive }]}>مرتجع</Text>
        )}
        {invoiceUrlsForCost(cost).length > 0 && (
          <Pressable
            accessibilityLabel="عرض صور الفاتورة"
            onPress={onViewInvoice}
            style={[styles.invoiceButton, { backgroundColor: colors.primary + '1A' }]}
          >
            <Feather name="image" size={14} color={colors.primary} />
          </Pressable>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 20, borderBottomWidth: 1 },
  projectTitle: { fontFamily: 'Cairo_700Bold', fontSize: 24, marginBottom: 4 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 16, marginBottom: 16 },
  exportRow: { flexDirection: 'row', gap: 12 },
  costExportTitle: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginTop: 14, marginBottom: 8, textAlign: 'right' },
  exportBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, borderWidth: 1, borderRadius: 8 },
  exportText: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  tabsRow: { flexDirection: 'row', padding: 16, gap: 12 },
  tab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderWidth: 1, borderRadius: 20 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  content: { flex: 1, paddingHorizontal: 16 },
  mainSummaryCard: { padding: 24, borderRadius: 16, alignItems: 'center', marginBottom: 24 },
  mainSummaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8 },
  mainSummaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 32 },
  marginSummaryRow: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#FFFFFF33' },
  marginSummaryLabel: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  marginSummaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 16 },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  summaryCard: { flex: 1, minWidth: '45%', padding: 16, borderRadius: 12, borderWidth: 1 },
  iconContainer: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 8 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  expensesTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 16 },
  expensesTotalLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  expensesTotalValue: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  listItem: { padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 12 },
  listItemHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 8 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, flex: 1, textAlign: 'left' },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  listItemFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  listItemSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  returnedLabel: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  invoiceButton: { width: 30, height: 30, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyInquiryText: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', paddingVertical: 12 },
  unreadBanner: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginBottom: 12 },
  unreadBannerText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 }
});
