import React from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListProjects } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useAuth } from '@/contexts/AuthContext';
import { useQueries } from '@tanstack/react-query';
import { getGetProjectSummaryQueryOptions, getListCostInquiriesQueryOptions } from '@workspace/api-client-react';

export default function OwnerProjectsScreen() {
  const colors = useColors();
  const router = useRouter();
  const { user } = useAuth();
  
  const { data: projects, isLoading, refetch, isRefetching } = useListProjects();
  const projectSummaryQueries = useQueries({
    queries: (projects ?? []).map((project) => getGetProjectSummaryQueryOptions(project.id)),
  });
  const inquiryQueries = useQueries({
    queries: (projects ?? []).map((project) => getListCostInquiriesQueryOptions(project.id)),
  });

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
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
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.welcomeText, { color: colors.mutedForeground }]}>أهلاً بك،</Text>
        <Text style={[styles.ownerName, { color: colors.foreground }]}>{user?.name}</Text>
      </View>

      <FlatList
        data={projects}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
         renderItem={({ item, index }) => {
           const projectSummary = projectSummaryQueries[index]?.data;
           const projectInquiries = inquiryQueries[index]?.data ?? [];
           return (
          <Pressable 
            style={({ pressed }) => [
              styles.projectCard,
              { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }
            ]}
            onPress={() => router.push(`/(owner)/${item.id}`)}
          >
            <View style={styles.projectHeader}>
              <Text style={[styles.projectName, { color: colors.foreground }]}>{item.name}</Text>
              <Feather name="chevron-left" size={20} color={colors.mutedForeground} />
            </View>
            
            {item.location && (
              <View style={styles.projectLocationRow}>
                <Feather name="map-pin" size={14} color={colors.mutedForeground} />
                <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{item.location}</Text>
              </View>
            )}
            
            <View style={styles.divider} />
            
            <View style={styles.projectFooter}>
              <View>
                <Text style={[styles.footerLabel, { color: colors.mutedForeground }]}>تاريخ البدء</Text>
                <Text style={[styles.footerValue, { color: colors.foreground }]}>
                  {format(new Date(item.createdAt), 'dd MMM yyyy', { locale: ar })}
                </Text>
              </View>
              
              <View style={{ alignItems: 'flex-end' }}>
                 <Text style={[styles.footerLabel, { color: colors.mutedForeground }]}>إجمالي المصاريف</Text>
                <Text style={[styles.footerValue, { color: colors.primary, fontFamily: 'Cairo_700Bold' }]}>
                  {formatJOD(item.totalCosts)}
                </Text>
                 <Text style={[styles.footerLabel, { color: colors.mutedForeground, marginTop: 5 }]}>بعد المرابحة ({item.profitMargin}%)</Text>
                 <Text style={[styles.footerValue, { color: colors.foreground, fontFamily: 'Cairo_700Bold' }]}>
                   {formatJOD(item.totalWithMargin)}
                 </Text>
              </View>
            </View>
             {projectSummary && (
               <View style={[styles.expensesPreview, { borderTopColor: colors.border }]}>
                 <View style={styles.previewHeader}>
                   <Text style={[styles.previewTitle, { color: colors.foreground }]}>المصاريف والفواتير</Text>
                   <Text style={[styles.previewCount, { color: colors.mutedForeground }]}>{projectSummary.costs.length} بند</Text>
                 </View>
                 {projectSummary.costs.slice(0, 3).map((cost) => (
                   <View key={cost.id} style={styles.previewRow}>
                     <Text style={[styles.previewName, { color: colors.mutedForeground }]} numberOfLines={1}>{cost.description}</Text>
                     <Text style={[styles.previewAmount, { color: colors.foreground }]}>{formatJOD(cost.amount)}</Text>
                   </View>
                 ))}
                 {projectSummary.costs.length > 3 && (
                   <Text style={[styles.previewMore, { color: colors.primary }]}>اضغط لعرض جميع المصاريف</Text>
                 )}
               </View>
             )}
             {projectInquiries.length > 0 && (
               <View style={[styles.inquiryPreview, { backgroundColor: colors.primary + '0D' }]}>
                 <Feather name="message-circle" size={15} color={colors.primary} />
                 <Text style={[styles.inquiryPreviewText, { color: colors.primary }]} numberOfLines={1}>
                   لديك {projectInquiries.length} استفسار{projectInquiries.length === 1 ? '' : 'ات'} على المصاريف
                 </Text>
               </View>
             )}
          </Pressable>
           );
         }}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="folder" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد مشاريع مرتبطة بحسابك</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground, textAlign: 'center' }]}>
              الرجاء مراجعة الإدارة لربط المشاريع الخاصة بك
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 20, borderBottomWidth: 1 },
  welcomeText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 4 },
  ownerName: { fontFamily: 'Cairo_700Bold', fontSize: 24 },
  listContent: { padding: 16 },
  projectCard: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 16 },
  projectHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  projectName: { flex: 1, fontFamily: 'Cairo_700Bold', fontSize: 18, marginRight: 12, textAlign: 'left' },
  projectLocationRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 14 },
  divider: { height: 1, backgroundColor: '#E2E8F0', marginVertical: 12 },
  projectFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  footerLabel: { fontFamily: 'Cairo_400Regular', fontSize: 12, marginBottom: 2 },
  footerValue: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  expensesPreview: { borderTopWidth: 1, marginTop: 14, paddingTop: 12 },
  previewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 },
  previewTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14 },
  previewCount: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  previewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginTop: 5 },
  previewName: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'left' },
  previewAmount: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  previewMore: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, marginTop: 8, textAlign: 'center' },
  inquiryPreview: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 8, padding: 8, marginTop: 12 },
  inquiryPreviewText: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'left' },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64, paddingHorizontal: 32 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 8 },
  emptySubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 14, lineHeight: 22 }
});
