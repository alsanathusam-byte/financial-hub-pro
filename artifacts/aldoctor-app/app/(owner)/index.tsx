import React from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { CostEntry, useListProjects } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useAuth } from '@/contexts/AuthContext';
import { useQueries } from '@tanstack/react-query';
import { getGetProjectSummaryQueryOptions } from '@workspace/api-client-react';

export default function OwnerProjectsScreen() {
  const colors = useColors();
  const router = useRouter();
  const { user } = useAuth();
  
  const { data: projects, isLoading, refetch, isRefetching } = useListProjects();
  const projectSummaryQueries = useQueries({
    queries: (projects ?? []).map((project) => getGetProjectSummaryQueryOptions(project.id)),
  });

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

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.welcomeText, { color: colors.mutedForeground }]}>أهلاً بك،</Text>
        <Text style={[styles.ownerName, { color: colors.foreground }]}>{user?.name}</Text>
      </View>

      <FlatList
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
          </View>
        }
        renderItem={({ item }) => (
          <OwnerExpenseRow
            cost={item.cost}
            projectName={item.projectName}
            colors={colors}
            formatJOD={formatJOD}
            onPress={() => router.push(`/(owner)/${item.projectId}`)}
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
      />
    </View>
  );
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
  emptySubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 14, lineHeight: 22 }
});
