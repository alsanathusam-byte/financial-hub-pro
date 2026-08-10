import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useCreateFormworkEntry, useListCraftsmen, useListProjects } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetSupervisorReportQueryKey, getListFormworkEntriesQueryKey } from '@workspace/api-client-react';

export default function NewFormworkEntry() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const createMutation = useCreateFormworkEntry();
  // Filter for formwork workers
  const { data: craftsmen } = useListCraftsmen({ category: 'formwork_worker' });
  const { data: allCraftsmen } = useListCraftsmen(); // Fallback if needed
  const { data: projects } = useListProjects();

  const [projectId, setProjectId] = useState<number | null>(null);
  const [craftsmanId, setCraftsmanId] = useState<number | null>(null);
  const [days, setDays] = useState('1');
  const [dailyWage, setDailyWage] = useState('');
  const [extraAmount, setExtraAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Auto-fill wage when craftsman is selected
  useEffect(() => {
    if (craftsmanId) {
      const selected = allCraftsmen?.find(c => c.id === craftsmanId);
      if (selected && selected.defaultDailyWage) {
        setDailyWage(selected.defaultDailyWage.toString());
      }
    }
  }, [craftsmanId, allCraftsmen]);

  const handleCreate = (status: 'draft' | 'submitted') => {
    setError(null);
    
    if (!projectId) {
      setError('الرجاء اختيار المشروع');
      return;
    }

    if (!craftsmanId) {
      setError('الرجاء اختيار الصنايعي/العامل');
      return;
    }

    if (!days || isNaN(parseFloat(days))) {
      setError('الرجاء إدخال عدد أيام صحيح');
      return;
    }

    if (!dailyWage || isNaN(parseFloat(dailyWage))) {
      setError('الرجاء إدخال يومية صحيحة');
      return;
    }

    const extra = extraAmount ? parseFloat(extraAmount) : 0;
    if (isNaN(extra)) {
      setError('الرجاء إدخال مبلغ إضافي صحيح أو 0');
      return;
    }

    createMutation.mutate(
      {
        data: {
          date: new Date().toISOString(),
          projectId,
          craftsmanId,
          days: parseFloat(days),
          dailyWage: parseFloat(dailyWage),
          extraAmount: extra,
          notes: notes.trim() || undefined,
          status
        }
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListFormworkEntriesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
          Alert.alert("نجاح", "تم حفظ اليومية بنجاح", [
            { text: "حسناً", onPress: () => router.back() }
          ]);
        },
        onError: (err) => setError(err.message || 'فشل حفظ اليومية')
      }
    );
  };

  const filteredCraftsmen = allCraftsmen?.filter(c => c.category === 'طوبار' || c.category === 'عامل') || [];

  return (
    <KeyboardAwareScrollViewCompat
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16 }}
      bottomOffset={20}
    >
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        
        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>المشروع *</Text>
          <View style={styles.chipContainer}>
            {projects?.filter(p => p.status === 'active').map(project => (
              <Pressable
                key={project.id}
                style={[
                  styles.chip,
                  { 
                    backgroundColor: projectId === project.id ? colors.primary : colors.background,
                    borderColor: projectId === project.id ? colors.primary : colors.border
                  }
                ]}
                onPress={() => setProjectId(project.id)}
              >
                <Text style={[
                  styles.chipText,
                  { color: projectId === project.id ? colors.primaryForeground : colors.foreground }
                ]}>
                  {project.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>الصنايعي / العامل *</Text>
          <View style={styles.chipContainer}>
            {filteredCraftsmen.map(craftsman => (
              <Pressable
                key={craftsman.id}
                style={[
                  styles.chip,
                  { 
                    backgroundColor: craftsmanId === craftsman.id ? colors.primary : colors.background,
                    borderColor: craftsmanId === craftsman.id ? colors.primary : colors.border
                  }
                ]}
                onPress={() => setCraftsmanId(craftsman.id)}
              >
                <Text style={[
                  styles.chipText,
                  { color: craftsmanId === craftsman.id ? colors.primaryForeground : colors.foreground }
                ]}>
                  {craftsman.name}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={[styles.inputGroup, { flex: 1 }]}>
            <Text style={[styles.label, { color: colors.foreground }]}>عدد الأيام *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              value={days}
              onChangeText={setDays}
              placeholder="1"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={[styles.inputGroup, { flex: 1 }]}>
            <Text style={[styles.label, { color: colors.foreground }]}>اليومية (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              value={dailyWage}
              onChangeText={setDailyWage}
              placeholder="مثال: 25"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>مبلغ إضافي (د.أ)</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={extraAmount}
            onChangeText={setExtraAmount}
            placeholder="0"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="decimal-pad"
            textAlign="right"
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
          <TextInput
            style={[styles.textArea, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={notes}
            onChangeText={setNotes}
            placeholder="ملاحظات حول العمل..."
            placeholderTextColor={colors.mutedForeground}
            multiline
            numberOfLines={3}
            textAlign="right"
          />
        </View>

        {error && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        )}

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
          <Pressable 
            style={[styles.button, { backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, flex: 1 }]}
            onPress={() => handleCreate('draft')}
            disabled={createMutation.isPending}
          >
            <Text style={[styles.buttonText, { color: colors.foreground }]}>حفظ كمسودة</Text>
          </Pressable>
          <Pressable 
            style={[styles.button, { backgroundColor: createMutation.isPending ? colors.muted : colors.primary, flex: 2 }]}
            onPress={() => handleCreate('submitted')}
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تقديم واعتماد</Text>
            )}
          </Pressable>
        </View>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 16, padding: 16 },
  inputGroup: { marginBottom: 20 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 15, marginBottom: 12, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 52, borderWidth: 1, borderRadius: 8, paddingHorizontal: 16, fontSize: 16 },
  textArea: { fontFamily: 'Cairo_400Regular', height: 100, borderWidth: 1, borderRadius: 8, padding: 16, fontSize: 16, textAlignVertical: 'top' },
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button: { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center' }
});
