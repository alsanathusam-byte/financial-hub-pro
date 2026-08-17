import React, { useState, useMemo } from 'react';
import {
  View, Text, StyleSheet, Pressable, ScrollView,
  ActivityIndicator, Modal, TextInput, Alert,
} from 'react-native';
import { useColors } from '@/hooks/useColors';
import {
  useGetSupervisorReport,
  useUpdateFormworkEntry,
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

const formatJOD = (amount: number) =>
  `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;

// ── Edit modal ────────────────────────────────────────────────
function EditEntryModal({
  entry,
  onClose,
}: {
  entry: FormworkEntry;
  onClose: () => void;
}) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const { data: projects } = useListProjects();
  const updateMutation = useUpdateFormworkEntry();

  const [date, setDate] = useState(entry.date);
  const [projectId, setProjectId] = useState(entry.projectId);
  const [dailyWage, setDailyWage] = useState(entry.dailyWage.toString());
  const [extraAmount, setExtraAmount] = useState(entry.extraAmount.toString());
  const [notes, setNotes] = useState(entry.notes ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSave = () => {
    setError(null);
    const wage = parseFloat(dailyWage);
    const extra = parseFloat(extraAmount || '0');
    if (isNaN(wage) || wage <= 0) { setError('الرجاء إدخال يومية صحيحة'); return; }
    if (isNaN(extra) || extra < 0) { setError('المبلغ الإضافي غير صحيح'); return; }

    updateMutation.mutate(
      {
        id: entry.id,
        data: {
          date,
          projectId,
          dailyWage: wage,
          extraAmount: extra,
          notes: notes.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
          onClose();
        },
        onError: () => setError('فشل حفظ التعديل — حاول مجدداً'),
      }
    );
  };

  return (
    <Modal visible animationType="slide" presentationStyle="formSheet" onRequestClose={onClose}>
      <View style={[em.container, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View style={[em.header, { borderBottomColor: colors.border }]}>
          <Text style={[em.title, { color: colors.foreground }]}>تعديل اليومية</Text>
          <Pressable onPress={onClose}>
            <Feather name="x" size={24} color={colors.foreground} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={em.body} keyboardShouldPersistTaps="handled">
          {/* Worker info (read-only) */}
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
            <ProjectPickerDropdown
              value={projectId}
              onSelect={setProjectId}
              projects={(projects ?? []).filter(p => p.status === 'active')}
            />
          </View>

          {/* Daily wage */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>اليومية (د.أ)</Text>
            <TextInput
              style={[em.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={dailyWage}
              onChangeText={setDailyWage}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          {/* Extra amount */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>مبلغ إضافي (د.أ)</Text>
            <TextInput
              style={[em.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={extraAmount}
              onChangeText={setExtraAmount}
              keyboardType="decimal-pad"
              textAlign="right"
              placeholder="0"
              placeholderTextColor={colors.mutedForeground}
            />
          </View>

          {/* Notes */}
          <View style={em.group}>
            <Text style={[em.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput
              style={[em.textArea, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={notes}
              onChangeText={setNotes}
              multiline
              numberOfLines={3}
              textAlign="right"
              textAlignVertical="top"
              placeholder="ملاحظات اختيارية..."
              placeholderTextColor={colors.mutedForeground}
            />
          </View>

          {error && (
            <Text style={[em.error, { color: colors.destructive }]}>{error}</Text>
          )}

          <Pressable
            style={[em.saveBtn, { backgroundColor: updateMutation.isPending ? colors.muted : colors.primary }]}
            onPress={handleSave}
            disabled={updateMutation.isPending}
          >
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
  const colors = useColors();
  const router = useRouter();

  const { data: report, isLoading } = useGetSupervisorReport();
  const [editingEntry, setEditingEntry] = useState<FormworkEntry | null>(null);

  // Last 10 entries sorted newest first
  const recentEntries = useMemo(() => {
    return [...(report?.formworkEntries ?? [])]
      .sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        return b.id - a.id;
      })
      .slice(0, 10);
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
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={{ paddingBottom: 32 }}
      >
        {/* ── Summary header ── */}
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text style={[styles.headerLabel, { color: colors.mutedForeground }]}>إجمالي المنجز</Text>
          <Text style={[styles.balance, { color: colors.primary }]}>
            {formatJOD(report?.totalWork ?? 0)}
          </Text>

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
              { label: 'يومية جديدة', icon: 'file-plus',  color: colors.primary,  bg: colors.primary + '1A',  route: '/(formwork_supervisor)/new' },
              { label: 'العمال',       icon: 'users',       color: '#10B981',        bg: '#10B9811A',             route: '/(formwork_supervisor)/workers' },
              { label: 'التقارير',     icon: 'bar-chart-2', color: colors.accent,   bg: colors.accent + '1A',   route: '/(formwork_supervisor)/reports' },
            ].map(a => (
              <Pressable
                key={a.label}
                style={[styles.actionCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                onPress={() => router.push(a.route as any)}
              >
                <View style={[styles.iconBox, { backgroundColor: a.bg }]}>
                  <Feather name={a.icon as any} size={24} color={a.color} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.foreground }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* ── Recent entries ── */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.foreground }]}>آخر اليوميات</Text>
            <Pressable onPress={() => router.push('/(formwork_supervisor)/reports')}>
              <Text style={{ color: colors.primary, fontFamily: 'Cairo_600SemiBold', fontSize: 14 }}>عرض الكل</Text>
            </Pressable>
          </View>

          {recentEntries.length === 0 ? (
            <View style={styles.emptyState}>
              <Feather name="inbox" size={36} color={colors.mutedForeground} style={{ marginBottom: 10 }} />
              <Text style={{ fontFamily: 'Cairo_400Regular', color: colors.mutedForeground }}>لا يوجد يوميات مسجلة</Text>
            </View>
          ) : (
            recentEntries.map(entry => {
              const total = entry.days * entry.dailyWage + entry.extraAmount;
              return (
                <View
                  key={entry.id}
                  style={[styles.entryCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                >
                  {/* Top row */}
                  <View style={styles.entryTop}>
                    <View style={[styles.entryAvatar, { backgroundColor: colors.primary + '18' }]}>
                      <Feather name="user" size={18} color={colors.primary} />
                    </View>
                    <View style={styles.entryInfo}>
                      <Text style={[styles.entryWorker, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
                      <Text style={[styles.entryProject, { color: colors.mutedForeground }]} numberOfLines={1}>
                        {entry.projectName}
                      </Text>
                    </View>
                    <View style={styles.entryRight}>
                      <Text style={[styles.entryAmount, { color: colors.primary }]}>{formatJOD(total)}</Text>
                      <Pressable
                        style={[styles.editBtn, { backgroundColor: colors.accent + '18', borderColor: colors.accent + '44' }]}
                        onPress={() => setEditingEntry(entry)}
                        hitSlop={6}
                      >
                        <Feather name="edit-2" size={14} color={colors.accent} />
                      </Pressable>
                    </View>
                  </View>

                  {/* Bottom row */}
                  <View style={[styles.entryBottom, { borderTopColor: colors.border }]}>
                    <View style={styles.entryMeta}>
                      <Feather name="calendar" size={12} color={colors.mutedForeground} />
                      <Text style={[styles.entryMetaText, { color: colors.mutedForeground }]}>
                        {format(new Date(entry.date), 'dd MMM yyyy', { locale: ar })}
                      </Text>
                    </View>
                    <View style={styles.entryMeta}>
                      <Feather name="dollar-sign" size={12} color={colors.mutedForeground} />
                      <Text style={[styles.entryMetaText, { color: colors.mutedForeground }]}>
                        {formatJOD(entry.dailyWage)}
                        {entry.extraAmount > 0 ? `  +  ${formatJOD(entry.extraAmount)}` : ''}
                      </Text>
                    </View>
                    {entry.notes && (
                      <View style={styles.entryMeta}>
                        <Feather name="message-square" size={12} color={colors.mutedForeground} />
                        <Text style={[styles.entryMetaText, { color: colors.mutedForeground }]} numberOfLines={1}>
                          {entry.notes}
                        </Text>
                      </View>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* Edit modal */}
      {editingEntry && (
        <EditEntryModal
          entry={editingEntry}
          onClose={() => setEditingEntry(null)}
        />
      )}
    </>
  );
}

// ── Edit modal styles ─────────────────────────────────────────
const em = StyleSheet.create({
  container: { flex: 1 },
  header:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  title:     { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  body:      { padding: 16, paddingBottom: 40 },
  infoBox:   { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 10, borderWidth: 1, marginBottom: 20 },
  infoText:  { fontFamily: 'Cairo_600SemiBold', fontSize: 15 },
  group:     { marginBottom: 18 },
  label:     { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input:     { fontFamily: 'Cairo_400Regular', height: 50, borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, fontSize: 16 },
  textArea:  { fontFamily: 'Cairo_400Regular', borderWidth: 1, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, minHeight: 90 },
  error:     { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', marginBottom: 12 },
  saveBtn:   { height: 52, borderRadius: 10, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  saveBtnText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
});

// ── Main screen styles ────────────────────────────────────────
const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },

  // Header
  header:      { padding: 24, alignItems: 'center', borderBottomWidth: 1 },
  headerLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 6 },
  balance:     { fontFamily: 'Cairo_700Bold', fontSize: 36, marginBottom: 24 },
  statsRow:    { flexDirection: 'row', width: '100%', justifyContent: 'space-around', alignItems: 'center' },
  statCol:     { alignItems: 'center' },
  statLabel:   { fontFamily: 'Cairo_400Regular', fontSize: 13, marginBottom: 4 },
  statValue:   { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  divider:     { width: 1, height: 40 },

  // Actions
  actionsSection: { padding: 16 },
  sectionTitle:   { fontFamily: 'Cairo_700Bold', fontSize: 17, marginBottom: 14 },
  grid:           { flexDirection: 'row', gap: 12 },
  actionCard:     { flex: 1, borderWidth: 1, borderRadius: 14, padding: 14, alignItems: 'center' },
  iconBox:        { width: 46, height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  actionLabel:    { fontFamily: 'Cairo_700Bold', fontSize: 13, textAlign: 'center' },

  // Recent entries
  section:        { paddingHorizontal: 16 },
  sectionHeader:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  emptyState:     { alignItems: 'center', paddingVertical: 40 },

  entryCard:   { borderWidth: 1, borderRadius: 14, marginBottom: 10, overflow: 'hidden' },
  entryTop:    { flexDirection: 'row', alignItems: 'center', padding: 14, gap: 12 },
  entryAvatar: { width: 42, height: 42, borderRadius: 21, justifyContent: 'center', alignItems: 'center' },
  entryInfo:   { flex: 1 },
  entryWorker: { fontFamily: 'Cairo_700Bold', fontSize: 15, marginBottom: 2 },
  entryProject:{ fontFamily: 'Cairo_400Regular', fontSize: 13 },
  entryRight:  { alignItems: 'flex-end', gap: 6 },
  entryAmount: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  editBtn:     { width: 30, height: 30, borderRadius: 8, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },

  entryBottom: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth },
  entryMeta:   { flexDirection: 'row', alignItems: 'center', gap: 5 },
  entryMetaText: { fontFamily: 'Cairo_400Regular', fontSize: 12 },
});
