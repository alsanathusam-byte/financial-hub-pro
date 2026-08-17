import React, { useState, useMemo } from 'react';
import {
  View, Text, StyleSheet, Pressable, ScrollView,
  ActivityIndicator, Modal, TextInput, Alert,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useGetSupervisorReport,
  useUpdateFormworkEntry,
  useDeleteFormworkEntry,
  useListProjects,
  FormworkEntry,
} from '@workspace/api-client-react';
import { getGetSupervisorReportQueryKey } from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';
import { DayPickerDropdown } from '@/components/DayPickerDropdown';
import { ProjectPickerDropdown } from '@/components/ProjectPickerDropdown';

const formatJOD = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

// ── Edit modal ────────────────────────────────────────────────
function EditEntryModal({ entry, onClose }: { entry: FormworkEntry; onClose: () => void }) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const updateMutation = useUpdateFormworkEntry();

  const [date, setDate]             = useState(entry.date);
  const [projectId, setProjectId]   = useState(entry.projectId);
  const [dailyWage, setDailyWage]   = useState(entry.dailyWage.toString());
  const [extraAmount, setExtraAmount] = useState(entry.extraAmount.toString());
  const [notes, setNotes]           = useState(entry.notes ?? '');
  const [error, setError]           = useState<string | null>(null);

  const handleSave = () => {
    setError(null);
    const wage  = parseFloat(dailyWage);
    const extra = parseFloat(extraAmount || '0');
    if (isNaN(wage) || wage <= 0) { setError('الرجاء إدخال يومية صحيحة'); return; }
    if (isNaN(extra) || extra < 0) { setError('المبلغ الإضافي غير صحيح'); return; }
    updateMutation.mutate(
      { id: entry.id, data: { date, projectId, dailyWage: wage, extraAmount: extra, notes: notes.trim() || undefined } },
      {
        onSuccess: () => { queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() }); onClose(); },
        onError: () => setError('فشل حفظ التعديل — حاول مجدداً'),
      }
    );
  };

  return (
    <Modal visible animationType="slide" presentationStyle="formSheet" onRequestClose={onClose}>
      <View style={[em.container, { backgroundColor: colors.background }]}>
        <View style={[em.header, { borderBottomColor: colors.border }]}>
          <Text style={[em.title, { color: colors.foreground }]}>تعديل اليومية</Text>
          <Pressable onPress={onClose}><Feather name="x" size={24} color={colors.foreground} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={em.body} keyboardShouldPersistTaps="handled">
          {/* Worker (read-only) */}
          <View style={[em.infoBox, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Feather name="user" size={16} color={colors.mutedForeground} />
            <Text style={[em.infoText, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
          </View>
          {/* Date */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>تاريخ العمل</Text>
            <DayPickerDropdown value={date} onSelect={setDate} daysBack={60} />
          </View>
          {/* Project */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>المشروع</Text>
            <ProjectPickerDropdown value={projectId} onSelect={setProjectId} projects={(projects ?? []).filter(p => p.status === 'active')} />
          </View>
          {/* Wage */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>اليومية (د.أ)</Text>
            <TextInput style={[em.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={dailyWage} onChangeText={setDailyWage} keyboardType="decimal-pad" textAlign="right" />
          </View>
          {/* Extra */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>مبلغ إضافي (د.أ)</Text>
            <TextInput style={[em.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={extraAmount} onChangeText={setExtraAmount} keyboardType="decimal-pad" textAlign="right"
              placeholder="0" placeholderTextColor={colors.mutedForeground} />
          </View>
          {/* Notes */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput style={[em.textArea, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={notes} onChangeText={setNotes} multiline numberOfLines={3}
              textAlign="right" textAlignVertical="top" placeholder="ملاحظات اختيارية..." placeholderTextColor={colors.mutedForeground} />
          </View>
          {error && <Text style={[em.error, { color: colors.destructive }]}>{error}</Text>}
          <Pressable style={[em.saveBtn, { backgroundColor: updateMutation.isPending ? colors.muted : colors.primary }]}
            onPress={handleSave} disabled={updateMutation.isPending}>
            {updateMutation.isPending
              ? <ActivityIndicator color={colors.primaryForeground} />
              : <Text style={[em.saveBtnText, { color: colors.primaryForeground }]}>حفظ التعديل</Text>}
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

// ── Main screen ────────────────────────────────────────────────
export default function FormworkHome() {
  const colors  = useColors();
  const router  = useRouter();
  const queryClient = useQueryClient();
  const { data: report, isLoading } = useGetSupervisorReport();
  const [editingEntry, setEditingEntry]   = useState<FormworkEntry | null>(null);
  const [expandedDays, setExpandedDays]   = useState<Set<string>>(new Set());
  const deleteMutation = useDeleteFormworkEntry();

  const toggleDay = (date: string) =>
    setExpandedDays(prev => {
      const next = new Set(prev);
      next.has(date) ? next.delete(date) : next.add(date);
      return next;
    });

  const handleDelete = (entry: FormworkEntry) => {
    Alert.alert(
      'حذف يومية',
      `هل تريد حذف يومية "${entry.craftsmanName}"؟`,
      [
        { text: 'إلغاء', style: 'cancel' },
        {
          text: 'حذف',
          style: 'destructive',
          onPress: () =>
            deleteMutation.mutate(
              { id: entry.id },
              { onSuccess: () => queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() }) }
            ),
        },
      ]
    );
  };

  // Group last 7 distinct days, newest first
  const dayGroups = useMemo(() => {
    const map = new Map<string, FormworkEntry[]>();
    for (const e of report?.formworkEntries ?? []) {
      const arr = map.get(e.date) ?? [];
      arr.push(e);
      map.set(e.date, arr);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 7)
      .map(([date, entries]) => ({
        date,
        entries: [...entries].sort((a, b) => a.craftsmanName.localeCompare(b.craftsmanName, 'ar')),
        total: entries.reduce((s, e) => s + e.days * e.dailyWage + e.extraAmount, 0),
        projects: [...new Set(entries.map(e => e.projectName))],
      }));
  }, [report?.formworkEntries]);

  if (isLoading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <>
      <ScrollView style={[styles.container, { backgroundColor: colors.background }]} contentContainerStyle={{ paddingBottom: 32 }}>

        {/* ── Summary header ── */}
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text style={[styles.headerLabel, { color: colors.mutedForeground }]}>إجمالي المنجز</Text>
          <Text style={[styles.balance, { color: colors.primary }]}>{formatJOD(report?.totalWork ?? 0)}</Text>
          <View style={styles.statsRow}>
            <View style={styles.statCol}>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المقبوضات</Text>
              <Text style={[styles.statValue, { color: '#10B981' }]}>{formatJOD(report?.totalPaid ?? 0)}</Text>
            </View>
            <View style={[styles.divider, { backgroundColor: colors.border }]} />
            <View style={styles.statCol}>
              <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>المتبقي لك</Text>
              <Text style={[styles.statValue, { color: (report?.remaining ?? 0) > 0 ? colors.accent : colors.mutedForeground }]}>
                {formatJOD(report?.remaining ?? 0)}
              </Text>
            </View>
          </View>
        </View>

        {/* ── Quick actions ── */}
        <View style={styles.actionsSection}>
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>إجراءات سريعة</Text>
          <View style={styles.grid}>
            {[
              { label: 'يومية جديدة', icon: 'file-plus',  color: colors.primary, bg: colors.primary + '1A', route: '/(formwork_supervisor)/new' },
              { label: 'العمال',       icon: 'users',       color: '#10B981',       bg: '#10B9811A',            route: '/(formwork_supervisor)/workers' },
              { label: 'التقارير',     icon: 'bar-chart-2', color: colors.accent,  bg: colors.accent + '1A',  route: '/(formwork_supervisor)/reports' },
            ].map(a => (
              <Pressable key={a.label}
                style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => router.push(a.route as any)}>
                <View style={[styles.iconBox, { backgroundColor: a.bg }]}>
                  <Feather name={a.icon as any} size={24} color={a.color} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.foreground }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* ── Recent entries grouped by day ── */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>آخر اليوميات</Text>
            <Pressable onPress={() => router.push('/(formwork_supervisor)/reports')}>
              <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>عرض الكل</Text>
            </Pressable>
          </View>

          {dayGroups.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={36} color={colors.mutedForeground} style={{ marginBottom: 10 }} />
              <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد يوميات مسجلة</Text>
            </View>
          ) : (
            dayGroups.map(group => {
              const isExpanded = expandedDays.has(group.date);
              return (
                <View key={group.date} style={[styles.dayCard, { backgroundColor: colors.card, borderColor: colors.border }]}>

                  {/* Day header — pressable to expand/collapse */}
                  <Pressable
                    style={[styles.dayHeader, isExpanded && { borderBottomWidth: 1, borderBottomColor: colors.border }]}
                    onPress={() => toggleDay(group.date)}
                  >
                    <View style={[styles.dayIconBox, { backgroundColor: colors.primary + '18' }]}>
                      <Feather name="calendar" size={18} color={colors.primary} />
                    </View>
                    <View style={styles.dayHeaderInfo}>
                      <Text style={[styles.dayTitle, { color: colors.foreground }]}>
                        {format(new Date(group.date), 'EEEE  dd MMM yyyy', { locale: ar })}
                      </Text>
                      <Text style={[styles.daySubtitle, { color: colors.mutedForeground }]}>
                        {group.entries.length} {group.entries.length === 1 ? 'عامل' : 'عمال'}  •  {group.projects.join('، ')}
                      </Text>
                    </View>
                    <View style={styles.dayHeaderRight}>
                      <Text style={[styles.dayTotal, { color: colors.primary }]}>{formatJOD(group.total)}</Text>
                      <Feather
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={18}
                        color={colors.mutedForeground}
                        style={{ marginTop: 4 }}
                      />
                    </View>
                  </Pressable>

                  {/* Workers rows — only when expanded */}
                  {isExpanded && group.entries.map((entry, i) => {
                    const entryTotal = entry.days * entry.dailyWage + entry.extraAmount;
                    const isLast = i === group.entries.length - 1;
                    return (
                      <View
                        key={entry.id}
                        style={[
                          styles.workerRow,
                          !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                        ]}
                      >
                        <View style={[styles.workerAvatar, { backgroundColor: colors.secondary }]}>
                          <Feather name="user" size={15} color={colors.mutedForeground} />
                        </View>
                        <View style={styles.workerInfo}>
                          <Text style={[styles.workerName, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
                          <Text style={[styles.workerMeta, { color: colors.mutedForeground }]}>
                            {formatJOD(entry.dailyWage)}
                            {entry.extraAmount > 0 ? `  +  ${formatJOD(entry.extraAmount)}` : ''}
                            {entry.notes ? `  •  ${entry.notes}` : ''}
                          </Text>
                        </View>
                        <View style={styles.workerRight}>
                          <Text style={[styles.workerTotal, { color: colors.foreground }]}>{formatJOD(entryTotal)}</Text>
                          <View style={styles.actionBtns}>
                            <Pressable
                              style={[styles.iconBtn, { backgroundColor: colors.accent + '18', borderColor: colors.accent + '40' }]}
                              onPress={() => setEditingEntry(entry)}
                              hitSlop={6}
                            >
                              <Feather name="edit-2" size={13} color={colors.accent} />
                            </Pressable>
                            <Pressable
                              style={[styles.iconBtn, { backgroundColor: colors.destructive + '15', borderColor: colors.destructive + '40' }]}
                              onPress={() => handleDelete(entry)}
                              hitSlop={6}
                            >
                              <Feather name="trash-2" size={13} color={colors.destructive} />
                            </Pressable>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {editingEntry && (
        <EditEntryModal entry={editingEntry} onClose={() => setEditingEntry(null)} />
      )}
    </>
  );
}

// ── Edit modal styles ─────────────────────────────────────────
const em = StyleSheet.create({
  container:   { flex: 1 },
  header:      { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  title:       { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  body:        { padding: 16, paddingBottom: 40 },
  infoBox:     { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 20 },
  infoText:    { fontFamily: 'Cairo_600SemiBold', fontSize: 15 },
  group:       { marginBottom: 18 },
  label:       { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input:       { fontFamily: 'Cairo_400Regular', height: 50, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, fontSize: 16 },
  textArea:    { fontFamily: 'Cairo_400Regular', borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 90 },
  error:       { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', marginBottom: 12 },
  saveBtn:     { height: 52, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  saveBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});

// ── Main screen styles ────────────────────────────────────────
const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },

  header:      { padding: 24, alignItems: 'center', borderBottomWidth: 1 },
  headerLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 6 },
  balance:     { fontFamily: 'Cairo_700Bold', fontSize: 36, marginBottom: 24 },
  statsRow:    { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center' },
  statCol:     { alignItems: 'center' },
  statLabel:   { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  statValue:   { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  divider:     { width: 1, height: 40 },

  actionsSection: { padding: 16 },
  sectionTitle:   { fontFamily: 'Cairo_700Bold', fontSize: 17, marginBottom: 14 },
  grid:           { flexDirection: 'row', gap: 12 },
  actionCard:     { flex: 1, borderWidth: 1, borderRadius: 14, padding: 14, alignItems: 'center' },
  iconBox:        { width: 46, height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  actionLabel:    { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'center' },

  section:       { paddingHorizontal: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  emptyState:    { alignItems: 'center', paddingVertical: 40 },

  // Day group card
  dayCard:        { borderWidth: 1, borderRadius: 14, marginBottom: 12, overflow: 'hidden' },
  dayHeader:      { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 10 },
  dayIconBox:     { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  dayHeaderInfo:  { flex: 1 },
  dayHeaderRight: { alignItems: 'flex-end', gap: 2 },
  dayTitle:       { fontFamily: 'Cairo_700Bold', fontSize: 14, marginBottom: 2 },
  daySubtitle:    { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  dayTotal:       { fontFamily: 'Cairo_700Bold', fontSize: 16 },

  // Worker rows inside day card
  workerRow:   { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, gap: 10 },
  workerAvatar:{ width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  workerInfo:  { flex: 1 },
  workerName:  { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 2 },
  workerMeta:  { fontFamily: 'Cairo_400Regular', fontSize: 12 },
  workerRight: { alignItems: 'flex-end', gap: 6 },
  workerTotal: { fontFamily: 'Cairo_700Bold', fontSize: 13 },
  actionBtns:  { flexDirection: 'row', gap: 6 },
  iconBtn:     { width: 28, height: 28, borderRadius: 7, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
});
