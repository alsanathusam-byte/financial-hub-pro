import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable, Modal } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { CostInquiry, useListCostInquiries, useListLogs, useListProjects, LogEntry, ListLogsUserRole } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format, subMonths } from 'date-fns';
import { ar } from 'date-fns/locale';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { CostInquiryThread } from '@/components/CostInquiryThread';

const ROLE_FILTERS: { value: ListLogsUserRole | undefined; label: string }[] = [
  { value: undefined, label: 'الكل' },
  { value: 'formwork_supervisor', label: 'مسؤول الطوبار' },
  { value: 'pour_supervisor', label: 'مسؤول الصب' },
  { value: 'accountant', label: 'المحاسب' },
  { value: 'site_engineer', label: 'مهندس الموقع' },
];

function extractAmount(description: string): string | null {
  const match = description.match(/(\d+(?:\.\d+)?)\s*د\.أ/);
  if (match) return `${match[1]} د.أ`;
  const match2 = description.match(/مبلغ[:\s]+(\d+(?:\.\d+)?)/);
  if (match2) return `${match2[1]} د.أ`;
  return null;
}

export default function LogsScreen() {
  const colors = useColors();
  const [fromDate, setFromDate] = useState(() => format(subMonths(new Date(), 2), 'yyyy-MM-dd'));
  const [toDate, setToDate] = useState(() => format(new Date(), 'yyyy-MM-dd'));
  const [selectedProjectId, setSelectedProjectId] = useState<number | undefined>(undefined);
  const [selectedUserRole, setSelectedUserRole] = useState<ListLogsUserRole | undefined>(undefined);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  const [selectedLog, setSelectedLog] = useState<LogEntry | null>(null);
  const { data: projects } = useListProjects();
  const logParams = useMemo(() => ({
    ...(fromDate ? { from: fromDate } : {}),
    ...(toDate ? { to: toDate } : {}),
    ...(selectedProjectId ? { projectId: selectedProjectId } : {}),
    ...(selectedUserRole ? { userRole: selectedUserRole } : {}),
  }), [fromDate, toDate, selectedProjectId, selectedUserRole]);
  const { data: logs, isLoading, refetch, isRefetching } = useListLogs(logParams);
  const selectedProject = projects?.find(project => project.id === selectedProjectId);
  const selectedInquiryLog = selectedLog?.entityType === 'cost_inquiry' ? selectedLog : null;
  const {
    data: selectedLogInquiries,
    refetch: refetchSelectedLogInquiries,
  } = useListCostInquiries(selectedInquiryLog?.projectId ?? 0, {
    query: {
      queryKey: ['/api/projects/cost-inquiry-log', selectedInquiryLog?.projectId ?? 0],
      enabled: Boolean(selectedInquiryLog?.projectId),
    },
  });
  const selectedLogInquiry = selectedInquiryLog
    ? (selectedLogInquiries ?? []).find((inquiry) => inquiry.id === selectedInquiryLog.entityId)
    : undefined;

  const resetFilters = () => {
    setFromDate(format(subMonths(new Date(), 2), 'yyyy-MM-dd'));
    setToDate(format(new Date(), 'yyyy-MM-dd'));
    setSelectedProjectId(undefined);
    setSelectedUserRole(undefined);
  };

  const getActionIcon = (action: string) => {
    switch (action) {
      case 'create': return 'plus-circle';
      case 'update': return 'edit';
      case 'delete': return 'trash-2';
      default: return 'info';
    }
  };

  const getActionColor = (action: string) => {
    switch (action) {
      case 'create': return colors.primary;
      case 'update': return colors.accent;
      case 'delete': return colors.destructive;
      default: return colors.mutedForeground;
    }
  };

  const getActionName = (action: string) => {
    switch (action) {
      case 'create': return 'إضافة';
      case 'update': return 'تعديل';
      case 'delete': return 'حذف';
      default: return action;
    }
  };

  const getEntityName = (entityType: string) => {
    switch (entityType) {
      case 'user': return 'مستخدم';
      case 'project': return 'مشروع';
      case 'craftsman': return 'صنايعي';
      case 'formwork_entry': return 'يومية طوبار';
      case 'pour_entry': return 'يومية صب';
      case 'cost':
      case 'cost_entry': return 'مصروف';
      case 'budget': return 'ميزانية';
      case 'payment': return 'دفعة';
      case 'supplier_payment': return 'دفعة مورد';
      case 'accountant_payment': return 'دفعة محاسب';
      case 'employee_payment': return 'دفعة راتب موظف';
      case 'cost_inquiry': return 'استفسار مصروف';
      default: return entityType;
    }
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
      <FlatList
        data={logs}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        ListHeaderComponent={
          <View style={[styles.filterCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.filterHeader}>
              <Text style={[styles.filterTitle, { color: colors.foreground }]}>تصفية سجل الحركات</Text>
              <Pressable onPress={resetFilters} hitSlop={8}>
                <Text style={[styles.resetText, { color: colors.primary }]}>آخر شهرين</Text>
              </Pressable>
            </View>
            <View style={styles.filterRow}>
              <View style={styles.filterField}>
                <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>من تاريخ</Text>
                <DayPickerDropdown
                  value={fromDate}
                  onSelect={setFromDate}
                  placeholder="البداية"
                  onClear={() => setFromDate('')}
                  daysBack={730}
                />
              </View>
              <View style={styles.filterField}>
                <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>إلى تاريخ</Text>
                <DayPickerDropdown
                  value={toDate}
                  onSelect={setToDate}
                  placeholder="النهاية"
                  onClear={() => setToDate('')}
                  daysBack={730}
                />
              </View>
            </View>
            <Text style={[styles.filterLabel, { color: colors.mutedForeground }]}>المشروع</Text>
            <Pressable
              style={[styles.projectTrigger, { backgroundColor: colors.background, borderColor: colors.border }]}
              onPress={() => setProjectPickerOpen(true)}
            >
              <Text style={[styles.projectTriggerText, { color: selectedProject ? colors.foreground : colors.mutedForeground }]} numberOfLines={1}>
                {selectedProject?.name ?? 'كل المشاريع'}
              </Text>
              <View style={styles.projectTriggerActions}>
                {selectedProjectId && (
                  <Pressable hitSlop={6} onPress={(event) => { event.stopPropagation(); setSelectedProjectId(undefined); }}>
                    <Feather name="x" size={14} color={colors.mutedForeground} />
                  </Pressable>
                )}
                <Feather name="chevron-down" size={17} color={colors.mutedForeground} />
              </View>
            </Pressable>
            <Text style={[styles.filterLabel, styles.roleFilterLabel, { color: colors.mutedForeground }]}>منفذ الحركة</Text>
            <View style={styles.roleFilters}>
              {ROLE_FILTERS.map((role) => {
                const selected = selectedUserRole === role.value;
                return (
                  <Pressable
                    key={role.value ?? 'all'}
                    onPress={() => setSelectedUserRole(role.value)}
                    style={[
                      styles.roleFilter,
                      {
                        backgroundColor: selected ? colors.primary : colors.background,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text style={[styles.roleFilterText, { color: selected ? colors.primaryForeground : colors.foreground }]}>
                      {role.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        renderItem={({ item }) => {
          const amount = extractAmount(item.description);
          return (
            <Pressable
              style={({ pressed }) => [
                styles.logCard,
                { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.85 : 1 }
              ]}
              onPress={() => setSelectedLog(item)}
            >
              <View style={[styles.iconContainer, { backgroundColor: getActionColor(item.action) + '1A' }]}>
                <Feather name={getActionIcon(item.action) as any} size={20} color={getActionColor(item.action)} />
              </View>
              <View style={styles.logContent}>
                <View style={styles.logHeader}>
                  <Text style={[styles.logTitle, { color: colors.foreground }]}>
                    {getActionName(item.action)} {getEntityName(item.entityType)}
                  </Text>
                  <Text style={[styles.logTime, { color: colors.mutedForeground }]}>
                    {format(new Date(item.createdAt), 'hh:mm a', { locale: ar })}
                  </Text>
                </View>
                <Text style={[styles.logDesc, { color: colors.foreground }]} numberOfLines={2}>{item.description}</Text>
                {item.projectName && (
                  <View style={styles.logProjectRow}>
                    <Feather name="folder" size={13} color={colors.primary} />
                    <Text style={[styles.logProject, { color: colors.primary }]} numberOfLines={1}>
                      المشروع: {item.projectName}
                    </Text>
                  </View>
                )}
                {item.entityType === 'cost_inquiry' && (
                  <View style={styles.logInquiryContext}>
                    <Text style={[styles.logInquiryContextText, { color: colors.mutedForeground }]}>
                      المالك: {item.inquiryOwnerName ?? '—'} · المصروف: {item.inquiryCostDescription ?? '—'}
                    </Text>
                  </View>
                )}
                <View style={styles.logFooter}>
                  <Text style={[styles.logUser, { color: colors.mutedForeground }]}>بواسطة: {item.userName}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {amount && (
                      <Text style={[styles.logAmount, { color: colors.primary }]}>{amount}</Text>
                    )}
                    <Text style={[styles.logDate, { color: colors.mutedForeground }]}>
                      {format(new Date(item.createdAt), 'dd MMM yyyy', { locale: ar })}
                    </Text>
                  </View>
                </View>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="activity" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد حركات مسجلة</Text>
          </View>
        }
      />

      <Modal
        visible={projectPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setProjectPickerOpen(false)}
      >
        <Pressable style={styles.overlay} onPress={() => setProjectPickerOpen(false)}>
          <Pressable style={[styles.projectSheet, { backgroundColor: colors.card, borderColor: colors.border }]} onPress={() => {}}>
            <View style={[styles.detailHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.detailTitle, { color: colors.foreground }]}>اختر المشروع</Text>
              <Pressable onPress={() => setProjectPickerOpen(false)}>
                <Feather name="x" size={24} color={colors.foreground} />
              </Pressable>
            </View>
            <Pressable
              style={[styles.projectOption, { borderBottomColor: colors.border, backgroundColor: selectedProjectId === undefined ? colors.primary + '15' : 'transparent' }]}
              onPress={() => { setSelectedProjectId(undefined); setProjectPickerOpen(false); }}
            >
              <Text style={[styles.projectOptionText, { color: selectedProjectId === undefined ? colors.primary : colors.foreground }]}>كل المشاريع</Text>
              {selectedProjectId === undefined && <Feather name="check" size={17} color={colors.primary} />}
            </Pressable>
            <FlatList
              data={projects ?? []}
              keyExtractor={(project) => project.id.toString()}
              renderItem={({ item }) => {
                const isSelected = item.id === selectedProjectId;
                return (
                  <Pressable
                    style={[styles.projectOption, { borderBottomColor: colors.border, backgroundColor: isSelected ? colors.primary + '15' : 'transparent' }]}
                    onPress={() => { setSelectedProjectId(item.id); setProjectPickerOpen(false); }}
                  >
                    <Text style={[styles.projectOptionText, { color: isSelected ? colors.primary : colors.foreground }]}>{item.name}</Text>
                    {isSelected && <Feather name="check" size={17} color={colors.primary} />}
                  </Pressable>
                );
              }}
              ListEmptyComponent={<Text style={[styles.emptyProjectText, { color: colors.mutedForeground }]}>لا توجد مشاريع</Text>}
            />
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={selectedLog !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setSelectedLog(null)}
      >
        <Pressable style={styles.overlay} onPress={() => setSelectedLog(null)}>
          <Pressable style={[styles.detailModal, { backgroundColor: colors.card }]} onPress={() => {}}>
            <View style={styles.detailHeader}>
              <Text style={[styles.detailTitle, { color: colors.foreground }]}>تفاصيل الحركة</Text>
              <Pressable onPress={() => setSelectedLog(null)}>
                <Feather name="x" size={24} color={colors.foreground} />
              </Pressable>
            </View>

             {selectedLog && selectedLog.entityType === 'cost_inquiry' && selectedLogInquiry ? (
               <View style={{ gap: 12 }}>
                 <DetailRow label="المشروع" value={selectedLog.projectName ?? '—'} colors={colors} highlight />
                 <DetailRow label="المالك" value={selectedLogInquiry.ownerName} colors={colors} />
                 <DetailRow label="المصروف" value={selectedLogInquiry.costDescription} colors={colors} />
                 <CostInquiryThread
                   inquiry={selectedLogInquiry as CostInquiry}
                   colors={colors}
                   canReply
                   onUpdated={() => {
                     void refetchSelectedLogInquiries();
                     void refetch();
                   }}
                 />
               </View>
             ) : selectedLog ? (
               <View style={{ gap: 12 }}>
                <DetailRow label="النوع" value={`${getActionName(selectedLog.action)} ${getEntityName(selectedLog.entityType)}`} colors={colors} />
                <DetailRow label="المستخدم" value={selectedLog.userName} colors={colors} />
                {selectedLog.projectName && <DetailRow label="المشروع" value={selectedLog.projectName} colors={colors} highlight />}
                <DetailRow label="التاريخ والوقت" value={format(new Date(selectedLog.createdAt), 'dd MMMM yyyy - hh:mm a', { locale: ar })} colors={colors} />
                <DetailRow label="الوصف" value={selectedLog.description} colors={colors} multiline />
                <DetailRow label="معرف الكيان" value={`#${selectedLog.entityId}`} colors={colors} />
                {extractAmount(selectedLog.description) && (
                  <DetailRow label="المبلغ" value={extractAmount(selectedLog.description)!} colors={colors} highlight />
                )}
              </View>
             ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function DetailRow({ label, value, colors, multiline, highlight }: { label: string; value: string; colors: any; multiline?: boolean; highlight?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: highlight ? colors.primary : colors.foreground }, multiline && { flexShrink: 1 }]} numberOfLines={multiline ? 0 : 1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  listContent: { padding: 16 },
  filterCard: { padding: 14, borderWidth: 1, borderRadius: 16, marginBottom: 16 },
  filterHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  filterTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  resetText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  filterField: { flex: 1 },
  filterLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginBottom: 6 },
  projectTrigger: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12 },
  projectTriggerText: { fontFamily: 'Cairo_400Regular', fontSize: 14, flex: 1, textAlign: 'right' },
  projectTriggerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  roleFilterLabel: { marginTop: 12 },
  roleFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleFilter: { minHeight: 36, borderWidth: 1, borderRadius: 18, paddingHorizontal: 12, justifyContent: 'center' },
  roleFilterText: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  logCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 16, marginBottom: 12 },
  iconContainer: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  logContent: { flex: 1 },
  logHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  logTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  logTime: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  logDesc: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 8, lineHeight: 20 },
  logProjectRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 8 },
  logProject: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, flexShrink: 1 },
  logInquiryContext: { marginBottom: 8 },
  logInquiryContextText: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right' },
  logFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#00000010', paddingTop: 8 },
  logUser: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  logDate: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  logAmount: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  overlay: { flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center', padding: 24 },
  detailModal: { width: '100%', borderRadius: 20, padding: 24, maxWidth: 480 },
  projectSheet: { width: '100%', maxHeight: '75%', borderRadius: 20, padding: 20, borderWidth: 1 },
  projectOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  projectOptionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  emptyProjectText: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', padding: 24 },
  detailHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  detailTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  detailLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, minWidth: 90, textAlign: 'right' },
  detailValue: { fontFamily: 'Cairo_400Regular', fontSize: 14, flex: 1, textAlign: 'left' },
});
