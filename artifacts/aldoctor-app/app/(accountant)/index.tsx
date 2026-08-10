import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useGetAccountantReport, useCreatePayment, useCreateCost, useListCraftsmen, useListProjects, Craftsman, Project, useUploadInvoicePhoto } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';
import { getGetAccountantReportQueryKey } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import * as ImagePicker from 'expo-image-picker';

export default function AccountantHome() {
  const colors = useColors();
  const queryClient = useQueryClient();
  const router = useRouter();

  const { data: report, isLoading, refetch, isRefetching } = useGetAccountantReport();
  const { data: craftsmen } = useListCraftsmen();
  const { data: projects } = useListProjects();

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleRefresh = () => {
    refetch();
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView 
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: 24 }}
      refreshControl={<React.Fragment><ActivityIndicator style={{display:'none'}}/></React.Fragment>} // using custom approach below
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>الرصيد المتوفر</Text>
        <Text style={[styles.balance, { color: report && report.remaining < 0 ? colors.destructive : colors.primary }]}>
          {formatJOD(report?.remaining || 0)}
        </Text>
        
        <View style={styles.statsRow}>
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>إجمالي المقبوضات</Text>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalReceived || 0)}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.statCol}>
            <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>إجمالي المصاريف</Text>
            <Text style={[styles.statValue, { color: colors.foreground }]}>{formatJOD(report?.totalSpent || 0)}</Text>
          </View>
        </View>
      </View>

      <View style={styles.actionsContainer}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إجراءات سريعة</Text>
        <View style={styles.grid}>
          <Pressable 
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(accountant)/payments')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
              <Feather name="user-check" size={24} color={colors.primary} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>دفع لصنايعي</Text>
          </Pressable>

          <Pressable 
            style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            onPress={() => router.push('/(accountant)/costs')}
          >
            <View style={[styles.iconContainer, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="shopping-cart" size={24} color={colors.accent} />
            </View>
            <Text style={[styles.actionTitle, { color: colors.foreground }]}>شراء مواد / مصاريف</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>آخر الحركات</Text>
          <Pressable onPress={() => router.push('/(accountant)/reconciliation')}>
            <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>كشف الحساب</Text>
          </Pressable>
        </View>

        {report?.payments.slice(0, 3).map((payment) => (
          <View key={`p_${payment.id}`} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.listItemIcon}>
              <Feather name="arrow-up-right" size={20} color={colors.destructive} />
            </View>
            <View style={styles.listItemContent}>
              <Text style={[styles.listItemTitle, { color: colors.foreground }]}>
                دفعة لـ {payment.craftsmanName || payment.payeeUserName || 'مجهول'}
              </Text>
              <Text style={[styles.listItemSubtitle, { color: colors.mutedForeground }]}>
                {format(new Date(payment.date), 'dd MMM yyyy', { locale: ar })}
                {payment.projectName ? ` • ${payment.projectName}` : ''}
              </Text>
            </View>
            <Text style={[styles.listItemAmount, { color: colors.destructive }]}>
              -{formatJOD(payment.amount)}
            </Text>
          </View>
        ))}

        {report?.costs.slice(0, 2).map((cost) => (
          <View key={`c_${cost.id}`} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.listItemIcon}>
              <Feather name="shopping-bag" size={20} color={colors.destructive} />
            </View>
            <View style={styles.listItemContent}>
              <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{cost.description}</Text>
              <Text style={[styles.listItemSubtitle, { color: colors.mutedForeground }]}>
                {format(new Date(cost.date), 'dd MMM yyyy', { locale: ar })} • {cost.projectName}
              </Text>
            </View>
            <Text style={[styles.listItemAmount, { color: colors.destructive }]}>
              -{formatJOD(cost.amount)}
            </Text>
          </View>
        ))}

        {(!report || (report.payments.length === 0 && report.costs.length === 0)) && (
          <View style={styles.emptyState}>
            <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد حركات مسجلة</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 24, alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  title: { fontFamily: 'Cairo_600SemiBold', fontSize: 16, marginBottom: 8 },
  balance: { fontFamily: 'Cairo_700Bold', fontSize: 36, marginBottom: 24 },
  statsRow: { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center' },
  statCol: { alignItems: 'center' },
  statLabel: { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  statValue: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  divider: { width: 1, height: 40, backgroundColor: '#E2E8F0' },
  actionsContainer: { padding: 16 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 16 },
  grid: { flexDirection: 'row', gap: 16 },
  actionCard: { flex: 1, borderWidth: 1, borderRadius: 16, padding: 16, alignItems: 'center' },
  iconContainer: { width: 48, height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginBottom: 12 },
  actionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  section: { padding: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  listItem: { flexDirection: 'row', alignItems: 'center', padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 8 },
  listItemIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  listItemContent: { flex: 1 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, marginBottom: 4 },
  listItemSubtitle: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  emptyState: { alignItems: 'center', padding: 32 }
});
