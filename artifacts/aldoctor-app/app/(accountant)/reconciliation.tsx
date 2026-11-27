import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable, Linking } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { useGetAccountantReport, useExportReport, ExportRequestReportType, ExportRequestFormat } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

type ReconciliationTransaction = {
  id: number;
  createdAt: string;
  type: 'in' | 'out' | 'project';
  title: string;
  amountStr: string;
  icon: string;
  sortDate: number;
  projectName?: string | null;
};

export default function ReconciliationScreen() {
  const colors = useColors();
  const exportMutation = useExportReport();

  const [activeTab, setActiveTab] = useState<'all' | 'in' | 'out'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Build params only when valid dates are provided
  const reportParams: { from?: string; to?: string } = {};
  if (fromDate.match(/^\d{4}-\d{2}-\d{2}$/)) reportParams.from = fromDate;
  if (toDate.match(/^\d{4}-\d{2}-\d{2}$/)) reportParams.to = toDate;

  const { data: report, isLoading, refetch, isRefetching } = useGetAccountantReport(
    Object.keys(reportParams).length > 0 ? reportParams : undefined
  );

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleExport = (formatType: ExportRequestFormat) => {
    exportMutation.mutate(
      { data: { reportType: 'accountant' as ExportRequestReportType, format: formatType } },
      {
        onSuccess: (res) => { Linking.openURL(res.url); }
      }
    );
  };

  const clearFilters = () => {
    setFromDate('');
    setToDate('');
  };

  const hasFilters = fromDate || toDate;

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // Combine and sort all transactions
  const allTransactions: ReconciliationTransaction[] = [
    ...(report?.accountantPayments.map(payment => ({
      ...payment,
      type: 'in' as const,
      title: payment.source === 'manager_payment' ? 'دفعة من المدير' : 'مبلغ مستلم تم تسجيله',
      amountStr: `+${formatJOD(payment.amount)}`,
      icon: 'arrow-down-left',
      sortDate: new Date(payment.createdAt).getTime(),
    })) || []),
    ...(report?.budgets.map(b => ({ ...b, type: 'in' as const, title: 'ميزانية مستلمة', amountStr: `+${formatJOD(b.amount)}`, icon: 'arrow-down-left', sortDate: new Date(b.createdAt).getTime() })) || []),
    ...(report?.payments.map(p => ({ ...p, type: 'out' as const, title: `دفعة لـ ${p.craftsmanName || p.payeeUserName || 'مجهول'}`, amountStr: `-${formatJOD(p.amount)}`, icon: 'user-check', sortDate: new Date(p.createdAt).getTime() })) || []),
    ...(report?.costs.map(c => ({
      ...c,
      type: !c.affectsAccountBalance ? 'project' as const : c.isReturned ? 'in' as const : 'out' as const,
      title: !c.affectsAccountBalance
        ? `مصروف مشروع — لا يخصم من رصيد المحاسب: ${c.description}`
        : c.isReturned ? `مرتجع — ${c.description}` : c.description,
      amountStr: !c.affectsAccountBalance
        ? formatJOD(c.amount)
        : c.isReturned ? `+${formatJOD(c.amount)}` : `-${formatJOD(c.amount)}`,
      icon: !c.affectsAccountBalance ? 'briefcase' : c.isReturned ? 'corner-left-up' : 'shopping-bag',
      sortDate: new Date(c.createdAt).getTime(),
    })) || []),
    ...(report?.supplierPayments.map(payment => ({
      ...payment,
      type: 'out' as const,
      title: `دفعة للمورد: ${payment.supplierName}`,
      amountStr: `-${formatJOD(payment.amount)}`,
      icon: 'briefcase',
      sortDate: new Date(payment.createdAt).getTime(),
    })) || []),
    ...(report?.employeePayments.map(payment => ({
      ...payment,
      type: 'out' as const,
      title: `راتب الموظف: ${payment.employeeName}`,
      amountStr: `-${formatJOD(payment.amount)}`,
      icon: 'briefcase',
      sortDate: new Date(payment.createdAt).getTime(),
    })) || []),
  ].sort((a, b) => b.sortDate - a.sortDate);

  const filteredTransactions = allTransactions.filter(t => {
    if (activeTab === 'all') return true;
    return t.type === activeTab;
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.summaryCard, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
            <Text style={[styles.summaryValue, { color: '#10B981' }]}>{formatJOD(report?.totalReceived || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المدفوعات</Text>
            <Text style={[styles.summaryValue, { color: colors.destructive }]}>{formatJOD(report?.totalSpent || 0)}</Text>
          </View>
          <View style={styles.summaryCol}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>الرصيد</Text>
            <Text style={[styles.summaryValue, { color: colors.primary }]}>{formatJOD(report?.remaining || 0)}</Text>
          </View>
        </View>

        {/* Date filter row */}
        <View style={styles.filterRow}>
          <View style={styles.filterInputWrapper}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>من</Text>
            <DayPickerDropdown
              value={fromDate}
              onSelect={setFromDate}
              placeholder="تاريخ البداية"
              onClear={() => setFromDate('')}
            />
          </View>
          <View style={styles.filterInputWrapper}>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى</Text>
            <DayPickerDropdown
              value={toDate}
              onSelect={setToDate}
              placeholder="تاريخ النهاية"
              onClear={() => setToDate('')}
            />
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
          { id: 'all', label: 'الكل' },
          { id: 'in', label: 'مقبوضات' },
          { id: 'out', label: 'مدفوعات' },
        ].map(tab => (
          <Pressable
            key={tab.id}
            style={[styles.tab, { backgroundColor: activeTab === tab.id ? colors.primary : colors.card, borderColor: colors.border }]}
            onPress={() => setActiveTab(tab.id as any)}
          >
            <Text style={[styles.tabText, { color: activeTab === tab.id ? colors.primaryForeground : colors.foreground }]}>
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <FlatList
        data={filteredTransactions}
        keyExtractor={(item) => `${item.type}_${item.id}`}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        renderItem={({ item }) => {
          const itemColor = item.type === 'in' ? '#10B981' : item.type === 'project' ? colors.accent : colors.destructive;
          return (
          <View style={[styles.transactionCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.iconContainer, { backgroundColor: itemColor + '1A' }]}>
              <Feather name={item.icon as any} size={20} color={itemColor} />
            </View>
            <View style={styles.transactionContent}>
              <View style={styles.transactionHeader}>
                <Text style={[styles.transactionTitle, { color: colors.foreground }]}>{item.title}</Text>
                <Text style={[styles.transactionAmount, { color: itemColor }]}>
                  {item.amountStr}
                </Text>
              </View>
              <Text style={[styles.transactionSubtitle, { color: colors.mutedForeground }]}>
                {format(new Date(item.createdAt), 'dd MMM yyyy - hh:mm a', { locale: ar })}
                {(item as any).projectName ? ` • ${(item as any).projectName}` : ''}
              </Text>
            </View>
          </View>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="file-text" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد حركات</Text>
            {hasFilters && (
              <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground, marginTop: 8 }}>
                جرب تغيير نطاق التاريخ
              </Text>
            )}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  summaryCard: { padding: 16, borderBottomWidth: 1 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  summaryCol: { alignItems: 'center' },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 4 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  filterRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 12 },
  filterInputWrapper: { flex: 1 },
  filterLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 4, textAlign: 'center' },
  filterInput: { height: 38, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, fontSize: 13, fontFamily: 'Cairo_400Regular' },
  clearBtn: { width: 38, height: 38, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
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
