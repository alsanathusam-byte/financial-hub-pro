import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, Alert, Modal, TextInput } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListUsers, useDeleteUser, useCreateUser, useUpdateUser, useListProjects, User, ManagedUserRole } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useQueryClient } from '@tanstack/react-query';
import { getListUsersQueryKey } from '@workspace/api-client-react';

export default function UsersScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  
  const { data: users, isLoading } = useListUsers();
  const { data: projects } = useListProjects();
  const deleteUserMutation = useDeleteUser();
  const createUserMutation = useCreateUser();
  const updateUserMutation = useUpdateUser();

  // Create modal state
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<ManagedUserRole>('manager');
  const [newProfitMargin, setNewProfitMargin] = useState('0');
  const [newProjectIds, setNewProjectIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Edit modal state
  const [isEditModalVisible, setIsEditModalVisible] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editProfitMargin, setEditProfitMargin] = useState('0');
  const [editProjectIds, setEditProjectIds] = useState<number[]>([]);
  const [editError, setEditError] = useState<string | null>(null);

  const getRoleName = (role: string) => {
    switch(role) {
      case 'manager': return 'مدير النظام';
      case 'formwork_supervisor': return 'مسؤول الطوبار';
      case 'pour_supervisor': return 'مسؤول الصب';
      case 'accountant': return 'محاسب';
      case 'owner': return 'المالك';
      case 'warehouse_keeper': return 'أمين المستودع';
      case 'site_engineer': return 'مسؤول مهندس موقع';
      default: return role;
    }
  };

  const handleDelete = (user: User) => {
    Alert.alert(
      "تعطيل المستخدم",
      `هل أنت متأكد من تعطيل حساب ${user.name}؟`,
      [
        { text: "إلغاء", style: "cancel" },
        { 
          text: "تعطيل", 
          style: "destructive",
          onPress: () => {
            deleteUserMutation.mutate(
              { id: user.id },
              {
                onSuccess: () => {
                  queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
                }
              }
            );
          }
        }
      ]
    );
  };

  const handleActivate = (user: User) => {
    updateUserMutation.mutate(
      { id: user.id, data: { active: true } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
        },
        onError: (err: any) => {
          Alert.alert('تعذر تفعيل المستخدم', err.message || 'حدث خطأ أثناء تفعيل المستخدم');
        },
      }
    );
  };

  const handleOpenEdit = (user: User) => {
    setEditingUser(user);
    setEditName(user.name);
    setEditUsername(user.username);
    setEditPassword('');
    setEditProfitMargin(String(user.profitMargin ?? 0));
    setEditProjectIds(user.projectIds ?? []);
    setEditError(null);
    setIsEditModalVisible(true);
  };

  const handleEdit = () => {
    if (!editingUser) return;
    setEditError(null);

    if (!editName.trim() || !editUsername.trim()) {
      setEditError('الاسم واسم المستخدم مطلوبان');
      return;
    }

    if (editPassword && editPassword.length < 6) {
      setEditError('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }

    const data: { name: string; username: string; password?: string; profitMargin?: number; projectIds?: number[] } = {
      name: editName.trim(),
      username: editUsername.trim(),
    };
    if (editPassword) {
      data.password = editPassword;
    }
    if (editingUser.role === 'owner') {
      const margin = Number(editProfitMargin);
      if (!Number.isFinite(margin) || margin < 0 || margin > 100) {
        setEditError('نسبة المرابحة يجب أن تكون بين 0 و100');
        return;
      }
      data.profitMargin = margin;
    }
    if (editingUser.role === 'warehouse_keeper' || editingUser.role === 'site_engineer') {
      data.projectIds = editProjectIds;
    }

    updateUserMutation.mutate(
      { id: editingUser.id, data },
      {
        onSuccess: () => {
          setIsEditModalVisible(false);
          setEditingUser(null);
          queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
        },
        onError: (err: any) => {
          setEditError(err.message || 'حدث خطأ أثناء تعديل المستخدم');
        }
      }
    );
  };

  const handleCreate = () => {
    setError(null);
    if (!newUsername || !newPassword || !newName) {
      setError('الرجاء تعبئة جميع الحقول المطلوبة');
      return;
    }
    
    if (newPassword.length < 6) {
      setError('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }

    if (newRole === 'site_engineer' && newProjectIds.length === 0) {
      setError('اختر مشروعًا واحدًا على الأقل لمهندس الموقع');
      return;
    }

    createUserMutation.mutate(
      { 
        data: { 
          username: newUsername, 
          password: newPassword, 
          name: newName, 
           role: newRole,
           ...(newRole === 'owner' ? { profitMargin: Number(newProfitMargin) || 0 } : {}),
             ...(['warehouse_keeper', 'site_engineer'].includes(newRole) ? { projectIds: newProjectIds } : {}),
        } 
      },
      {
        onSuccess: () => {
          setIsModalVisible(false);
          setNewUsername('');
          setNewPassword('');
          setNewName('');
          setNewRole('manager');
           setNewProfitMargin('0');
           setNewProjectIds([]);
          queryClient.invalidateQueries({ queryKey: getListUsersQueryKey() });
        },
        onError: (err) => {
          setError(err.message || 'حدث خطأ أثناء إضافة المستخدم');
        }
      }
    );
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
        data={users}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={[styles.userCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.userInfo}>
              <View style={[styles.avatar, { backgroundColor: colors.primary + '1A' }]}>
                <Text style={[styles.avatarText, { color: colors.primary }]}>
                  {item.name.charAt(0)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.userName, { color: colors.foreground }]}>{item.name}</Text>
                <Text style={[styles.userRole, { color: colors.mutedForeground }]}>
                  {getRoleName(item.role)} • @{item.username}{item.role === 'owner' ? ` • مرابحة ${item.profitMargin}%` : ''}
                </Text>
              </View>
            </View>
            
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {!item.active && (
                <>
                  <View style={[styles.badge, { backgroundColor: colors.destructive + '1A' }]}>
                    <Text style={[styles.badgeText, { color: colors.destructive }]}>معطل</Text>
                  </View>
                  <Pressable
                    style={[
                      styles.activateButton,
                      {
                        backgroundColor: updateUserMutation.isPending ? colors.muted : colors.primary,
                      },
                    ]}
                    onPress={() => handleActivate(item)}
                    disabled={updateUserMutation.isPending}
                  >
                    <Text style={[styles.activateButtonText, { color: colors.primaryForeground }]}>تفعيل</Text>
                  </Pressable>
                </>
              )}
              {item.active && (
                <>
                  <Pressable
                    style={[styles.iconButton, { backgroundColor: colors.primary + '1A' }]}
                    onPress={() => handleOpenEdit(item)}
                  >
                    <Feather name="edit-2" size={18} color={colors.primary} />
                  </Pressable>
                  <Pressable 
                    style={[styles.iconButton, { backgroundColor: colors.destructive + '1A' }]}
                    onPress={() => handleDelete(item)}
                  >
                    <Feather name="trash-2" size={18} color={colors.destructive} />
                  </Pressable>
                </>
              )}
            </View>
          </View>
        )}
      />

      <Pressable 
        style={[styles.fab, { backgroundColor: colors.primary }]}
        onPress={() => setIsModalVisible(true)}
      >
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>

      {/* Create Modal */}
      <Modal visible={isModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>مستخدم جديد</Text>
            <Pressable onPress={() => setIsModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>الاسم الكامل</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={newName}
              onChangeText={setNewName}
              placeholder="مثال: أحمد محمد"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اسم المستخدم</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={newUsername}
              onChangeText={setNewUsername}
              placeholder="مثال: ahmed123"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="6 أحرف على الأقل"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>الدور / الصلاحية</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {['manager', 'formwork_supervisor', 'pour_supervisor', 'accountant', 'owner', 'warehouse_keeper', 'site_engineer'].map((role) => (
                <Pressable
                  key={role}
                  style={[
                    styles.roleChip,
                    { 
                      backgroundColor: newRole === role ? colors.primary : colors.card,
                      borderColor: newRole === role ? colors.primary : colors.border
                    }
                  ]}
                  onPress={() => {
                    const nextRole = role as ManagedUserRole;
                    setNewRole(nextRole);
                    if (!['warehouse_keeper', 'site_engineer'].includes(nextRole)) setNewProjectIds([]);
                  }}
                >
                  <Text style={[
                    styles.roleChipText,
                    { color: newRole === role ? colors.primaryForeground : colors.foreground }
                  ]}>
                    {getRoleName(role)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {newRole === 'owner' && (
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>نسبة المرابحة (%)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                value={newProfitMargin}
                onChangeText={setNewProfitMargin}
                placeholder="0"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad"
                textAlign="right"
              />
              <Text style={[styles.helperText, { color: colors.mutedForeground }]}>تُطبّق على مجموع مصاريف وفواتير المالك</Text>
            </View>
          )}

          {['warehouse_keeper', 'site_engineer'].includes(newRole) && (
            <ProjectAssignment
              projects={newRole === 'site_engineer' ? (projects ?? []).filter((project) => project.status === 'active') : projects ?? []}
              selected={newProjectIds}
              onChange={setNewProjectIds}
              colors={colors}
              label={newRole === 'site_engineer' ? 'المشاريع المسموحة لمهندس الموقع' : 'المشاريع المسموحة لأمين المستودع'}
              helper={newRole === 'site_engineer' ? 'سيظهر للمهندس ويستطيع إدخال المصاريف والقياسات في المشاريع المحددة فقط.' : 'اختر المشاريع التي يستطيع صرف المواد إليها.'}
            />
          )}

          {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}

          <Pressable 
            style={[styles.button, { backgroundColor: createUserMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
            onPress={handleCreate}
            disabled={createUserMutation.isPending}
          >
            {createUserMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>إضافة المستخدم</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>

      {/* Edit Modal */}
      <Modal visible={isEditModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsEditModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تعديل المستخدم</Text>
            <Pressable onPress={() => setIsEditModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>الاسم الكامل</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editName}
              onChangeText={setEditName}
              placeholder="الاسم الكامل"
              placeholderTextColor={colors.mutedForeground}
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>اسم المستخدم</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editUsername}
              onChangeText={setEditUsername}
              placeholder="اسم المستخدم"
              placeholderTextColor={colors.mutedForeground}
              autoCapitalize="none"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور الجديدة</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={editPassword}
              onChangeText={setEditPassword}
              placeholder="اتركها فارغة إذا لم تريد تغييرها"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              textAlign="right"
            />
          </View>

          {editingUser?.role === 'owner' && (
            <View style={styles.inputGroup}>
              <Text style={[styles.label, { color: colors.foreground }]}>نسبة المرابحة (%)</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
                value={editProfitMargin}
                onChangeText={setEditProfitMargin}
                placeholder="0"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad"
                textAlign="right"
              />
            </View>
          )}

          {editingUser && ['warehouse_keeper', 'site_engineer'].includes(editingUser.role) && (
            <ProjectAssignment
              projects={editingUser.role === 'site_engineer' ? (projects ?? []).filter((project) => project.status === 'active') : projects ?? []}
              selected={editProjectIds}
              onChange={setEditProjectIds}
              colors={colors}
              label={editingUser.role === 'site_engineer' ? 'المشاريع المسموحة لمهندس الموقع' : 'المشاريع المسموحة لأمين المستودع'}
              helper={editingUser.role === 'site_engineer' ? 'المهندس يستطيع العمل على المشاريع المحددة فقط.' : 'اختر المشاريع التي يستطيع صرف المواد إليها.'}
            />
          )}

          {editError && <Text style={[styles.errorText, { color: colors.destructive }]}>{editError}</Text>}

          <Pressable
            style={[styles.button, { backgroundColor: updateUserMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
            onPress={handleEdit}
            disabled={updateUserMutation.isPending}
          >
            {updateUserMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ التعديلات</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </View>
  );
}

function ProjectAssignment({
  projects,
  selected,
  onChange,
  colors,
  label = 'المشاريع المسموحة',
  helper = 'اختر المشاريع التي يستطيع المستخدم العمل عليها.',
}: {
  projects: Array<{ id: number; name: string }>;
  selected: number[];
  onChange: (ids: number[]) => void;
  colors: ReturnType<typeof useColors>;
  label?: string;
  helper?: string;
}) {
  return (
    <View style={styles.inputGroup}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <Text style={[styles.helperText, { color: colors.mutedForeground }]}>{helper}</Text>
      <View style={styles.projectGrid}>
        {projects.map((project) => {
          const isSelected = selected.includes(project.id);
          return (
            <Pressable
              key={project.id}
              style={[
                styles.projectChip,
                {
                  backgroundColor: isSelected ? colors.primary : colors.card,
                  borderColor: isSelected ? colors.primary : colors.border,
                },
              ]}
              onPress={() => onChange(isSelected ? selected.filter((id) => id !== project.id) : [...selected, project.id])}
            >
              <Feather name={isSelected ? 'check-square' : 'square'} size={15} color={isSelected ? colors.primaryForeground : colors.mutedForeground} />
              <Text style={[styles.projectChipText, { color: isSelected ? colors.primaryForeground : colors.foreground }]}>{project.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {projects.length === 0 && <Text style={[styles.helperText, { color: colors.mutedForeground }]}>لا توجد مشاريع لإسنادها.</Text>}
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
    paddingBottom: 80,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderWidth: 1,
    borderRadius: 16,
    marginBottom: 12,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 20,
  },
  userName: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
    marginBottom: 2,
  },
  userRole: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 13,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
  activateButton: {
    minWidth: 64,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  activateButtonText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 13,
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
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
    marginTop: 8,
  },
  modalTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 20,
  },
  inputGroup: {
    marginBottom: 16,
  },
  label: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
    marginBottom: 8,
    textAlign: 'left',
  },
  input: {
    fontFamily: 'Cairo_400Regular',
    height: 48,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  helperText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
    marginTop: 5,
    textAlign: 'left',
  },
  roleChip: {
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  roleChipText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
  },
  button: {
    height: 48,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  },
  errorText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
    marginBottom: 16,
  },
  projectGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  projectChip: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  projectChipText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
  },
});
