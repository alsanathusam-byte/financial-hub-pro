import React, { useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Project, useListProjects } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

type ProjectPickerProps = {
  value: number | null;
  onChange: (projectId: number | null) => void;
  label?: string;
  allLabel?: string;
};

export function ProjectPicker({
  value,
  onChange,
  label = 'المشروع (اختياري)',
  allLabel = 'كل المشاريع / دفعة عامة',
}: ProjectPickerProps) {
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  const [search, setSearch] = useState('');
  const { data: projects, isLoading } = useListProjects();
  const filteredProjects = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return (projects ?? []).filter((project) =>
      !query || project.name.toLocaleLowerCase().includes(query),
    );
  }, [projects, search]);
  const selected = (projects ?? []).find((project) => project.id === value);

  const choose = (project: Project | null) => {
    onChange(project?.id ?? null);
    setVisible(false);
    setSearch('');
  };

  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <Pressable
        style={[styles.trigger, { backgroundColor: colors.background, borderColor: colors.border }]}
        onPress={() => setVisible(true)}
        accessibilityLabel={label}
      >
        <Feather name="chevron-down" size={18} color={colors.mutedForeground} />
        <Text style={[styles.triggerText, { color: selected ? colors.foreground : colors.mutedForeground }]}>
          {selected?.name ?? allLabel}
        </Text>
      </Pressable>

      <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card }]}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.foreground }]}>اختيار المشروع</Text>
              <Pressable onPress={() => setVisible(false)}>
                <Feather name="x" size={22} color={colors.foreground} />
              </Pressable>
            </View>
            <View style={[styles.searchBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Feather name="search" size={17} color={colors.mutedForeground} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="ابحث باسم المشروع"
                placeholderTextColor={colors.mutedForeground}
                style={[styles.searchInput, { color: colors.foreground }]}
                textAlign="right"
                autoFocus
              />
            </View>
            {isLoading ? (
              <ActivityIndicator color={colors.primary} style={{ paddingVertical: 24 }} />
            ) : (
              <ScrollView style={{ maxHeight: 320 }} keyboardShouldPersistTaps="handled">
                <Pressable style={[styles.option, { borderBottomColor: colors.border }]} onPress={() => choose(null)}>
                  <Text style={[styles.optionName, { color: colors.mutedForeground }]}>{allLabel}</Text>
                  {!value && <Feather name="check" size={18} color={colors.primary} />}
                </Pressable>
                {filteredProjects.map((project) => (
                  <Pressable key={project.id} style={[styles.option, { borderBottomColor: colors.border }]} onPress={() => choose(project)}>
                    <Text style={[styles.optionName, { color: colors.foreground }]}>{project.name}</Text>
                    {value === project.id && <Feather name="check" size={18} color={colors.primary} />}
                  </Pressable>
                ))}
                {filteredProjects.length === 0 && (
                  <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                    {projects?.length ? 'لا يوجد مشروع مطابق للبحث' : 'لا توجد مشاريع بعد'}
                  </Text>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'right' },
  trigger: { minHeight: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  triggerText: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'right' },
  overlay: { flex: 1, backgroundColor: '#00000066', justifyContent: 'center', padding: 20 },
  modal: { borderRadius: 16, padding: 18, maxHeight: '75%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  searchBox: { borderWidth: 1, borderRadius: 8, minHeight: 46, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  searchInput: { flex: 1, fontFamily: 'Cairo_400Regular', fontSize: 14 },
  option: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  optionName: { flex: 1, fontFamily: 'Cairo_600SemiBold', fontSize: 14, textAlign: 'right' },
  empty: { fontFamily: 'Cairo_400Regular', textAlign: 'center', paddingVertical: 24 },
});