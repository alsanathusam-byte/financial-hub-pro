import React, { useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable, Linking, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { LoadingState, ErrorState } from '@/components/ScreenState';
import { CostEntry, useExportReport, ExportRequestFormat, ExportRequestReportType, useListProjects } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useAuth } from '@/contexts/AuthContext';
import { useQueries } from '@tanstack/react-query';
import { getGetProjectSummaryQueryOptions, getListCostInquiriesQueryOptions } from '@workspace/api-client-react';
import { CostDetailsModal } from '@/components/CostDetailsModal';
import { InvoiceImageViewer } from '@/components/InvoiceImageViewer';
import { OwnerCostNoteModal } from '@/components/OwnerCostNoteModal';
import { CostInquiryThread } from '@/components/CostInquiryThread';

export default function OwnerProjectsScreen() {
  const colors = useColors();
  const { user } = useAuth();
  
  const { data: projects, isLoading, isError, error, refetch, isRefetching } = useListProjects();
  const projectSummaryQueries = useQueries({
    queries: (projects ?? []).map((project) => getGetProjectSummaryQueryOptions(project.id)),
  });
  const inquiryQueries = useQueries({
    queries: (projects ?? []).map((project) => getListCostInquiriesQueryOptions(project.id)),
  });
  const exportMutation = useExportReport();
  const listRef = useRef<FlatList<any>>(null);
  const [viewingCostDetails, setViewingCostDetails] = useState<CostEntry | null>(null);
  const [noteCost, setNoteCost] = useState<CostEntry | null>(null);
  const [viewingInvoiceImages, setViewingInvoiceImages] = useState<string[] | null>(null);
  const [invoiceImageIndex, setInvoiceImageIndex] = useState(0);

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };
  const profitMargin = Number(user?.profitMargin ?? projects?.[0]?.profitMargin ?? 0);
  const summariesReady = projectSummaryQueries.every((query) => !query.isLoading);
  const expenseTotal = projectSummaryQueries.reduce(
    (total, query) => total + (query.data?.totalMaterials ?? 0),
    0,
  );
  const totalWithMargin = expenseTotal + (expenseTotal * profitMargin) / 100;
  const expenseRows = projectSummaryQueries.flatMap((query, index) =>
    (query.data?.costs ?? []).map((cost) => ({
      cost,
      projectId: projects?.[index]?.id ?? cost.projectId,
      projectName: projects?.[index]?.name ?? cost.projectName ?? '',
    })),
  );
  const inquiries = inquiryQueries.flatMap((query) => query.data ?? []);
  const unreadInquiryCount = inquiries.reduce((total, inquiry) => total + inquiry.unreadCount, 0);
  const refetchInquiries = () => {
    inquiryQueries.forEach((query) => {
      void query.refetch();
    });
  };
  const selectedInquiry = noteCost
    ? inquiries.find((inquiry) => inquiry.costId === noteCost.id)
    : undefined;

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      {
        data: {
          reportType: 'owner_costs' as ExportRequestReportType,
          format: formatType,
        },
      },
      {
        onSuccess: (response) => {
          void Linking.openURL(response.url).catch(() => {
            Alert.alert('تعذر فتح الملف', 'تم إنشاء الملف، لكن تعذر فتح رابط التحميل.');
          });
        },
        onError: () => {
          Alert.alert('تعذر تصدير التقرير', 'تحقق من الاتصال وحاول مرة أخرى.');
        },
      },
    );
  };

  if (isLoading) {
    return <LoadingState />;
  }

  if (isError && !projects) {
    return <ErrorState error={error} onRetry={() => { void refetch(); }} />;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.welcomeText, { color: colors.mutedForeground }]}>أهلاً بك،</Text>
        <Text style={[styles.ownerName, { color: colors.foreground }]}>{user?.name}</Text>
      </View>

      <FlatList
        ref={listRef}
        data={expenseRows}
        keyExtractor={(item) => `${item.projectId}-${item.cost.id}`}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        ListHeaderComponent={
          <View>
            <View style={[styles.totalCard, { backgroundColor: colors.primary }]}>
              <Text style={[styles.totalEyebrow, { color: colors.primaryForeground + 'CC' }]}>إجمالي التكاليف بعد المرابحة</Text>
              <Text style={[styles.totalValue, { color: colors.primaryForeground }]}>
                {summariesReady ? formatJOD(totalWithMargin) : '—'}
              </Text>
              <View style={styles.marginRow}>
                <Text style={[styles.marginLabel, { color: colors.primaryForeground + 'CC' }]}>نسبة المرابحة</Text>
                <Text style={[styles.marginValue, { color: colors.primaryForeground }]}>{profitMargin}%</Text>
              </View>
              <View style={styles.marginRow}>
                <Text style={[styles.marginLabel, { color: colors.primaryForeground + 'CC' }]}>قبل المرابحة</Text>
                <Text style={[styles.marginValue, { color: colors.primaryForeground }]}>{summariesReady ? formatJOD(expenseTotal) : '—'}</Text>
              </View>
            </View>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>المصاريف والفواتير</Text>
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => handleExport('pdf' as ExportRequestFormat)}
                disabled={exportMutation.isPending}
                style={[styles.exportButton, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <Feather name="file-text" size={16} color={colors.primary} />
                <Text style={[styles.exportButtonText, { color: colors.primary }]}>PDF</Text>
              </Pressable>
              <Pressable
                onPress={() => handleExport('xlsx' as ExportRequestFormat)}
                disabled={exportMutation.isPending}
                style={[styles.exportButton, { borderColor: colors.border, backgroundColor: colors.card }]}
              >
                <Feather name="grid" size={16} color={colors.primary} />
                <Text style={[styles.exportButtonText, { color: colors.primary }]}>Excel</Text>
              </Pressable>
              <Pressable
                onPress={() => listRef.current?.scrollToEnd({ animated: true })}
                style={[styles.notesButton, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '35' }]}
              >
                <Feather name="message-circle" size={16} color={colors.primary} />
                <Text style={[styles.exportButtonText, { color: colors.primary }]}>الملاحظات السابقة</Text>
              </Pressable>
            </View>
            {unreadInquiryCount > 0 && (
              <Pressable
                onPress={() => listRef.current?.scrollToEnd({ animated: true })}
                style={[styles.unreadBanner, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '35' }]}
              >
                <Feather name="bell" size={16} color={colors.primary} />
                <Text style={[styles.unreadBannerText, { color: colors.primary }]}>
                  لديك {unreadInquiryCount} رد جديد على الاستفسارات
                </Text>
              </Pressable>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <OwnerExpenseRow
            cost={item.cost}
            projectName={item.projectName}
            colors={colors}
            formatJOD={formatJOD}
            onPress={() => setViewingCostDetails(item.cost)}
          />
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا توجد مصاريف أو فواتير</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground, textAlign: 'center' }]}>
              ستظهر السجلات المرتبطة بمشاريعك هنا
            </Text>
          </View>
        }
        ListFooterComponent={
          <View style={styles.notesSection}>
            <Text style={[styles.notesTitle, { color: colors.foreground }]}>ملاحظات المالك</Text>
            <Text style={[styles.notesSubtitle, { color: colors.mutedForeground }]}>
              ملاحظاتك وردود الإدارة على المصاريف والفواتير
            </Text>
            {inquiries.map((inquiry) => (
              <CostInquiryThread
                key={inquiry.id}
                inquiry={inquiry}
                colors={colors}
                canReply
                onUpdated={refetchInquiries}
                canDelete
                onDeleted={refetchInquiries}
                markReadOnOpen
              />
            ))}
            {inquiries.length === 0 && (
              <View style={[styles.emptyNotes, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Feather name="message-circle" size={24} color={colors.mutedForeground} />
                <Text style={[styles.emptyNotesText, { color: colors.mutedForeground }]}>
                  لا توجد ملاحظات سابقة
                </Text>
              </View>
            )}
          </View>
        }
      />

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
        inquiry={selectedInquiry}
        colors={colors}
        visible={noteCost !== null}
        onClose={() => setNoteCost(null)}
        onSent={refetchInquiries}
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

function OwnerExpenseRow({
  cost,
  projectName,
  colors,
  formatJOD,
  onPress,
}: {
  cost: CostEntry;
  projectName: string;
  colors: any;
  formatJOD: (amount: number) => string;
  onPress: () => void;
}) {
  const amountColor = cost.isReturned ? '#DC2626' : colors.foreground;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.expenseRow,
        { backgroundColor: colors.card, borderColor: cost.isReturned ? '#FCA5A5' : colors.border, opacity: pressed ? 0.8 : 1 },
      ]}
      accessibilityLabel="فتح تفاصيل المصروف وإضافة ملاحظة"
    >
      <View style={styles.expenseRowMain}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.expenseName, { color: amountColor }]} numberOfLines={1}>{cost.description}</Text>
          <Text style={[styles.expenseProject, { color: colors.mutedForeground }]} numberOfLines={1}>{projectName}</Text>
        </View>
        <Text style={[styles.expenseAmount, { color: amountColor }]}>
          {cost.isReturned ? '-' : ''}{formatJOD(Math.abs(cost.amount))}
        </Text>
      </View>
      <View style={styles.expenseRowFooter}>
        <Text style={[styles.expenseDate, { color: colors.mutedForeground }]}>
          {format(new Date(cost.date), 'dd MMM yyyy', { locale: ar })}
        </Text>
        {cost.isReturned && (
          <Text style={[styles.returnedLabel, { color: '#DC2626' }]}>مرتجع</Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 20, borderBottomWidth: 1 },
  welcomeText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 4 },
  ownerName: { fontFamily: 'Cairo_700Bold', fontSize: 24 },
  listContent: { padding: 16 },
  totalCard: { borderRadius: 18, padding: 20, marginBottom: 22 },
  totalEyebrow: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'right' },
  totalValue: { fontFamily: 'Cairo_700Bold', fontSize: 30, textAlign: 'right', marginVertical: 8 },
  marginRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#FFFFFF33', paddingTop: 9, marginTop: 7 },
  marginLabel: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  marginValue: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 19, marginBottom: 12, textAlign: 'right' },
  headerActions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 18 },
  exportButton: { flex: 1, minWidth: 88, minHeight: 42, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  notesButton: { minHeight: 42, paddingHorizontal: 12, borderWidth: 1, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  exportButtonText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  unreadBanner: { minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginBottom: 12 },
  unreadBannerText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  expenseRow: { borderWidth: 1, borderRadius: 14, padding: 15, marginBottom: 11 },
  expenseRowMain: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  expenseName: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'left' },
  expenseProject: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left', marginTop: 3 },
  expenseAmount: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  expenseRowFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 9 },
  expenseDate: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  returnedLabel: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64, paddingHorizontal: 32 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 8 },
  emptySubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 14, lineHeight: 22 },
  notesSection: { marginTop: 18, paddingTop: 18, borderTopWidth: 1, borderTopColor: '#00000012' },
  notesTitle: { fontFamily: 'Cairo_700Bold', fontSize: 19, textAlign: 'right' },
  notesSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 4, marginBottom: 12 },
  emptyNotes: { minHeight: 100, borderWidth: 1, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 6 },
  emptyNotesText: { fontFamily: 'Cairo_400Regular', fontSize: 13 }
});
