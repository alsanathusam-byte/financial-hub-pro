import React from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, RefreshControl, Alert, Modal, TextInput } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListProjects, useReorderProjects, useUpdateProject, getListProjectsQueryKey, type Project } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';

export default function ManagerProjects() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const { data: projects, isLoading, refetch, isRefetching } = useListProjects();
  const reorderMutation = useReorderProjects();
  const updateProjectMutation = useUpdateProject();
  const [localOrderIds, setLocalOrderIds] = React.useState<number[] | null>(null);
  const [editingProject, setEditingProject] = React.useState<Project | null>(null);
  const [editName, setEditName] = React.useState('');
  const [showArchived, setShowArchived] = React.useState(false);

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

  // Keep the optimistic order while the server persists it, then fall back to
  // the server's durable order after the mutation completes.
  const allProjects = React.useMemo<Project[]>(() => {
    const serverProjects = projects ?? [];
    const serverOrder = [...serverProjects]
      .sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id)
      .map((project) => project.id);
    const ids = localOrderIds ?? serverOrder;
    const byId = new Map(serverProjects.map((project) => [project.id, project]));
    return ids.map((id) => byId.get(id)).filter((project): project is Project => Boolean(project));
  }, [projects, localOrderIds]);

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const moveProject = (index: number, direction: -1 | 1) => {
    if (reorderMutation.isPending) return;
    const nextProjects = allProjects.filter((project) => project.status !== 'archived');
    const nextVisibleIndex = index + direction;
    if (nextVisibleIndex < 0 || nextVisibleIndex >= nextProjects.length) return;
    [nextProjects[index], nextProjects[nextVisibleIndex]] = [nextProjects[nextVisibleIndex], nextProjects[index]];
    const fullOrder = [...allProjects];
    let visibleIndex = 0;
    for (let i = 0; i < fullOrder.length; i += 1) {
      if (fullOrder[i]?.status !== 'archived') {
        fullOrder[i] = nextProjects[visibleIndex++]!;
      }
    }
    const nextIds = fullOrder.map((project) => project.id);
    setLocalOrderIds(nextIds);
    reorderMutation.mutate(
      { data: { projectIds: nextIds } },
      {
        onSuccess: () => {
          setLocalOrderIds(null);
          void refetch();
        },
        onError: () => {
          setLocalOrderIds(null);
          Alert.alert('تعذر حفظ الترتيب', 'أعد المحاولة مرة أخرى.');
        },
      },
    );
  };

  const saveProjectName = () => {
    if (!editingProject) return;
    const name = editName.trim();
    if (!name) {
      Alert.alert('اسم غير صالح', 'أدخل اسم المشروع.');
      return;
    }
    updateProjectMutation.mutate(
      { id: editingProject.id, data: { name } },
      {
        onSuccess: () => {
          setEditingProject(null);
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
        },
        onError: (error) => Alert.alert('تعذر تعديل المشروع', error.message || 'حاول مرة أخرى.'),
      },
    );
  };

  const changeArchiveStatus = (project: Project, archive: boolean) => {
    const title = archive ? 'أرشفة المشروع؟' : 'استعادة المشروع؟';
    const message = archive
      ? 'سيختفي المشروع من قوائم العمل، وستبقى جميع سجلاته محفوظة.'
      : 'سيعود المشروع إلى قوائم العمل بحالة نشط.';
    Alert.alert(title, message, [
      { text: 'إلغاء', style: 'cancel' },
      {
        text: archive ? 'أرشفة' : 'استعادة',
        onPress: () => updateProjectMutation.mutate(
          { id: project.id, data: { status: archive ? 'archived' : 'active' } },
          {
            onSuccess: () => {
              queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
            },
            onError: (error) => Alert.alert('تعذر تحديث المشروع', error.message || 'حاول مرة أخرى.'),
          },
        ),
      },
    ]);
  };

  const visibleProjects = allProjects.filter((project) =>
    showArchived ? project.status === 'archived' : project.status !== 'archived',
  );
  const archivedCount = allProjects.filter((project) => project.status === 'archived').length;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={visibleProjects}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <Pressable
            style={[styles.archiveToggle, { borderColor: colors.border, backgroundColor: colors.card }]}
            onPress={() => setShowArchived((current) => !current)}
            accessibilityRole="button"
          >
            <Feather name={showArchived ? 'arrow-left' : 'archive'} size={16} color={colors.primary} />
            <Text style={[styles.archiveToggleText, { color: colors.primary }]}>
              {showArchived ? 'العودة إلى المشاريع' : `المشاريع المؤرشفة (${archivedCount})`}
            </Text>
          </Pressable>
        }
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={refetch} colors={[colors.primary]} />
        }
        renderItem={({ item, index }) => (
          <View style={[styles.projectCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Pressable
              style={({ pressed }) => [styles.projectHeader, { opacity: pressed ? 0.72 : 1 }]}
              onPress={() => router.push(`/(manager)/projects/${item.id}`)}
              accessibilityRole="button"
              accessibilityLabel={`فتح مشروع ${item.name}`}
            >
              <Text style={[styles.projectName, { color: colors.foreground }]}>{item.name}</Text>
              <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) + '1A' }]}>
                <Text style={[styles.statusText, { color: getStatusColor(item.status) }]}>
                  {getStatusText(item.status)}
                </Text>
              </View>
            </Pressable>
            <View style={styles.projectActions}>
              <Pressable
                style={[styles.reorderButton, { borderColor: colors.border, backgroundColor: colors.background }]}
                onPress={() => {
                  setEditingProject(item);
                  setEditName(item.name);
                }}
                accessibilityRole="button"
                accessibilityLabel={`تعديل اسم ${item.name}`}
              >
                <Feather name="edit-2" size={16} color={colors.primary} />
              </Pressable>
              {item.status === 'archived' ? (
                <Pressable
                  style={[styles.actionButton, { borderColor: colors.primary, backgroundColor: colors.primary }]}
                  onPress={() => changeArchiveStatus(item, false)}
                  accessibilityRole="button"
                >
                  <Feather name="rotate-ccw" size={15} color={colors.primaryForeground} />
                  <Text style={[styles.actionButtonText, { color: colors.primaryForeground }]}>استعادة</Text>
                </Pressable>
              ) : (
                <>
                  <Pressable
                    style={[styles.reorderButton, { borderColor: colors.border, backgroundColor: colors.background }]}
                    onPress={() => changeArchiveStatus(item, true)}
                    accessibilityRole="button"
                    accessibilityLabel={`أرشفة ${item.name}`}
                  >
                    <Feather name="archive" size={16} color={colors.destructive} />
                  </Pressable>
                  {!showArchived && (
                    <View style={styles.reorderControls}>
                      <Pressable
                        style={[styles.reorderButton, { borderColor: colors.border, backgroundColor: colors.background }, (index === 0 || reorderMutation.isPending) && styles.disabledButton]}
                        onPress={() => moveProject(index, -1)}
                        disabled={index === 0 || reorderMutation.isPending}
                        accessibilityRole="button"
                        accessibilityLabel={`تحريك ${item.name} إلى الأعلى`}
                      >
                        <Feather name="chevron-up" size={18} color={index === 0 ? colors.mutedForeground : colors.primary} />
                      </Pressable>
                      <Pressable
                        style={[styles.reorderButton, { borderColor: colors.border, backgroundColor: colors.background }, (index === visibleProjects.length - 1 || reorderMutation.isPending) && styles.disabledButton]}
                        onPress={() => moveProject(index, 1)}
                        disabled={index === visibleProjects.length - 1 || reorderMutation.isPending}
                        accessibilityRole="button"
                        accessibilityLabel={`تحريك ${item.name} إلى الأسفل`}
                      >
                        <Feather name="chevron-down" size={18} color={index === visibleProjects.length - 1 ? colors.mutedForeground : colors.primary} />
                      </Pressable>
                    </View>
                  )}
                </>
              )}
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="folder" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد مشاريع</Text>
            <Text style={[styles.emptySubtitle, { color: colors.mutedForeground }]}>اضغط على الزر أدناه لإضافة مشروع جديد</Text>
          </View>
        }
      />

      <Modal visible={!!editingProject} transparent animationType="fade" onRequestClose={() => setEditingProject(null)}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.editModal, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل اسم المشروع</Text>
            <TextInput
              testID="edit-project-name"
              value={editName}
              onChangeText={setEditName}
              placeholder="اسم المشروع"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.nameInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
              textAlign="right"
              autoFocus
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setEditingProject(null)} style={[styles.modalButton, { borderColor: colors.border }]}>
                <Text style={{ color: colors.foreground, fontFamily: 'Cairo_600SemiBold' }}>إلغاء</Text>
              </Pressable>
              <Pressable
                onPress={saveProjectName}
                disabled={updateProjectMutation.isPending}
                style={[styles.modalButton, { backgroundColor: updateProjectMutation.isPending ? colors.muted : colors.primary, borderColor: colors.primary }]}
              >
                {updateProjectMutation.isPending
                  ? <ActivityIndicator size="small" color={colors.primaryForeground} />
                  : <Text style={{ color: colors.primaryForeground, fontFamily: 'Cairo_600SemiBold' }}>حفظ</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      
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
    marginBottom: 12,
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
  reorderControls: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: 8,
  },
  projectActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionButton: {
    minHeight: 34,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  actionButtonText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
  archiveToggle: {
    minHeight: 42,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  archiveToggleText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 13,
  },
  reorderButton: {
    width: 36,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  disabledButton: {
    opacity: 0.45,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    padding: 20,
  },
  editModal: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 18,
  },
  modalTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 18,
    textAlign: 'right',
    marginBottom: 14,
  },
  nameInput: {
    height: 48,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontFamily: 'Cairo_400Regular',
    fontSize: 15,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalButton: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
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
