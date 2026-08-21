import React from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, RefreshControl } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListProjects } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function ManagerProjects() {
  const colors = useColors();
  const router = useRouter();
  
  const { data: projects, isLoading, refetch, isRefetching } = useListProjects();

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const getStatusText = (status: string) => {
    switch(status) {
      case 'active': return 'نشط';
      case 'completed': return 'منتهي';
      case 'suspended': return 'معلّق';
      case 'archived': return 'مؤرشف';
      default: return status;
    }
  };

  const getStatusColor = (status: string) => {
    switch(status) {
      case 'active': return colors.primary;
      case 'completed': return colors.accent;
      case 'suspended': return colors.destructive;
      case 'archived': return colors.mutedForeground;
      default: return colors.mutedForeground;
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  // Keep this list sourced from every project returned to the manager.
  // The home screen shows the active subset, while this screen is the complete list.
  const allProjects = projects ?? [];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={allProjects}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />
        }
        renderItem={({ item }) => (
          <Pressable 
            style={({ pressed }) => [
              styles.projectCard,
              { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.8 : 1 }
            ]}
            onPress={() => router.push(`/(manager)/projects/${item.id}`)}
          >
            <View style={styles.projectHeader}>
              <Text style={[styles.projectName, { color: colors.foreground }]}>{item.name}</Text>
              <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) + '1A' }]}>
                <Text style={[styles.statusText, { color: getStatusColor(item.status) }]}>
                  {getStatusText(item.status)}
                </Text>
              </View>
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
                <Text style={[styles.footerLabel, { color: colors.mutedForeground }]}>تاريخ الإنشاء</Text>
                <Text style={[styles.footerValue, { color: colors.foreground }]}>
                  {format(new Date(item.createdAt), 'dd MMM yyyy', { locale: ar })}
                </Text>
              </View>
              
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.footerLabel, { color: colors.mutedForeground }]}>إجمالي التكاليف</Text>
                <Text style={[styles.footerValue, { color: colors.primary, fontFamily: 'Cairo_700Bold' }]}>
                  {formatJOD(item.totalCosts)}
                </Text>
              </View>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="folder" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد مشاريع</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>اضغط على الزر أدناه لإضافة مشروع جديد</Text>
          </View>
        }
      />
      
      <Pressable 
        style={[styles.fab, { backgroundColor: colors.primary }]}
        onPress={() => router.push('/(manager)/projects/new')}
      >
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    flex: 1,
  },
  listContent: {
    padding: 16,
    paddingBottom: 80, // Space for FAB
  },
  projectCard: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  projectHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  projectName: {
    flex: 1,
    fontFamily: 'Cairo_700Bold',
    fontSize: 18,
    marginRight: 12,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
  projectLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 12,
  },
  projectLocation: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
  },
  divider: {
    height: 1,
    backgroundColor: '#E2E8F0', // fallback, should use colors.border
    marginVertical: 12,
  },
  projectFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerLabel: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
    marginBottom: 2,
  },
  footerValue: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
  },
  emptyTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 18,
    marginBottom: 8,
  },
  emptySubtitle: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  }
});
