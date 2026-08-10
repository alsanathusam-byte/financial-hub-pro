import React from 'react';
import { View, Text, StyleSheet, FlatList, ActivityIndicator, Pressable } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListLogs, LogEntry } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';

export default function LogsScreen() {
  const colors = useColors();
  const { data: logs, isLoading, refetch, isRefetching } = useListLogs();

  const getActionIcon = (action: string) => {
    switch(action) {
      case 'create': return 'plus-circle';
      case 'update': return 'edit';
      case 'delete': return 'trash-2';
      default: return 'info';
    }
  };

  const getActionColor = (action: string) => {
    switch(action) {
      case 'create': return colors.primary;
      case 'update': return colors.accent;
      case 'delete': return colors.destructive;
      default: return colors.mutedForeground;
    }
  };

  const getActionName = (action: string) => {
    switch(action) {
      case 'create': return 'إضافة';
      case 'update': return 'تعديل';
      case 'delete': return 'حذف';
      default: return action;
    }
  };

  const getEntityName = (entityType: string) => {
    switch(entityType) {
      case 'user': return 'مستخدم';
      case 'project': return 'مشروع';
      case 'craftsman': return 'صنايعي';
      case 'formwork_entry': return 'يومية طوبار';
      case 'pour_entry': return 'يومية صب';
      case 'cost_entry': return 'مصروف';
      case 'budget': return 'ميزانية';
      case 'payment': return 'دفعة';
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
        renderItem={({ item }) => (
          <View style={[styles.logCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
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
              <Text style={[styles.logDesc, { color: colors.foreground }]}>{item.description}</Text>
              <View style={styles.logFooter}>
                <Text style={[styles.logUser, { color: colors.mutedForeground }]}>بواسطة: {item.userName}</Text>
                <Text style={[styles.logDate, { color: colors.mutedForeground }]}>
                  {format(new Date(item.createdAt), 'dd MMM yyyy', { locale: ar })}
                </Text>
              </View>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="activity" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد حركات مسجلة</Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  listContent: { padding: 16 },
  logCard: { flexDirection: 'row', padding: 16, borderWidth: 1, borderRadius: 16, marginBottom: 12 },
  iconContainer: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginLeft: 12 },
  logContent: { flex: 1 },
  logHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  logTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  logTime: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  logDesc: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 8, lineHeight: 20 },
  logFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#00000010', paddingTop: 8 },
  logUser: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  logDate: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 }
});
