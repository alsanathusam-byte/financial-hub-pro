import React from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useListProjects } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

export default function SiteEngineerHome() {
  const colors = useColors();
  const router = useRouter();
  const { data: projects, isLoading, isRefetching, refetch } = useListProjects();
  const activeProjects = (projects ?? []).filter((project) => project.status === 'active');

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
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />}
    >
      <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.heroIcon, { backgroundColor: colors.primary + '1A' }]}>
          <Feather name="tool" size={25} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.heroTitle, { color: colors.foreground }]}>إدارة الموقع</Text>
          <Text style={[styles.heroText, { color: colors.mutedForeground }]}>
            كِل العظم والطوب والطمم والاكستارة والبلاط والكسارة، أو أضف نوعًا جديدًا. اختر المساحة أو الطول أو العدد.
          </Text>
        </View>
      </View>

      <Pressable
        onPress={() => router.push('/(site_engineer)/costs')}
        style={[styles.primaryAction, { backgroundColor: colors.primary }]}
        accessibilityRole="button"
      >
        <Feather name="plus-circle" size={20} color={colors.primaryForeground} />
        <Text style={[styles.primaryActionText, { color: colors.primaryForeground }]}>إدخال مصروف مشروع</Text>
      </Pressable>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>مشاريعي</Text>
        <Text style={[styles.sectionCount, { color: colors.mutedForeground }]}>{activeProjects.length} مشاريع</Text>
      </View>

      {activeProjects.map((project) => (
        <View key={project.id} style={[styles.projectCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.projectHeading}>
            <View style={[styles.projectIcon, { backgroundColor: colors.accent + '1A' }]}>
              <Feather name="home" size={20} color={colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.projectName, { color: colors.foreground }]}>{project.name}</Text>
              {project.location ? <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{project.location}</Text> : null}
            </View>
          </View>
          <Pressable
            onPress={() => router.push({ pathname: '/(site_engineer)/measurements/[id]', params: { id: String(project.id) } })}
            style={[styles.secondaryAction, { borderColor: colors.border }]}
            accessibilityRole="button"
          >
            <Feather name="grid" size={18} color={colors.primary} />
            <Text style={[styles.secondaryActionText, { color: colors.foreground }]}>دفتر الأكيال</Text>
            <Feather name="chevron-left" size={17} color={colors.mutedForeground} />
          </Pressable>
        </View>
      ))}

      {activeProjects.length === 0 && (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Feather name="folder" size={24} color={colors.mutedForeground} />
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
            لا توجد مشاريع نشطة مخصصة لك. اطلب من المدير إسناد مشروع إلى حسابك.
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, paddingBottom: 32 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  hero: { flexDirection: 'row', alignItems: 'center', gap: 13, borderWidth: 1, borderRadius: 18, padding: 16 },
  heroIcon: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  heroTitle: { fontFamily: 'Cairo_700Bold', fontSize: 19, textAlign: 'right' },
  heroText: { fontFamily: 'Cairo_400Regular', fontSize: 12, lineHeight: 20, textAlign: 'right', marginTop: 3 },
  primaryAction: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingVertical: 14, borderRadius: 14, marginTop: 14 },
  primaryActionText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 10 },
  sectionTitle: { fontFamily: 'Cairo_700Bold', fontSize: 17 },
  sectionCount: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  projectCard: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 10 },
  projectHeading: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 12 },
  projectIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  projectName: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'right' },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', marginTop: 2 },
  secondaryAction: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 11, padding: 11 },
  secondaryActionText: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 13, textAlign: 'right' },
  emptyCard: { minHeight: 120, borderWidth: 1, borderRadius: 16, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 10 },
  emptyText: { fontFamily: 'Cairo_400Regular', fontSize: 13, lineHeight: 21, textAlign: 'center' },
});
