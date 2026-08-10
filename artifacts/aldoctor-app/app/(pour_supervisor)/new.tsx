import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useCreatePourEntry, useListProjects } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetSupervisorReportQueryKey, getListPourEntriesQueryKey } from '@workspace/api-client-react';

export default function NewPourEntry() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const createMutation = useCreatePourEntry();
  const { data: projects } = useListProjects();

  const [projectId, setProjectId] = useState<number | null>(null);
  const [numDays, setNumDays] = useState('1');
  const [numWorkers, setNumWorkers] = useState('');
  const [cost, setCost] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleCreate = (status: 'draft' | 'submitted') => {
    setError(null);
    
    if (!projectId) {
      setError('الرجاء اختيار المشروع');
      return;
    }

    if (!numDays || isNaN(parseFloat(numDays))) {
      setError('الرجاء إدخال عدد أيام صحيح');
      return;
    }

    if (!numWorkers || isNaN(parseFloat(numWorkers))) {
      setError('الرجاء إدخال عدد العمال صحيح');
      return;
    }

    if (!cost || isNaN(parseFloat(cost))) {
      setError('الرجاء إدخال تكلفة الصبة صحيحة');
      return;
    }

    if (!description.trim()) {
      setError('الرجاء إدخال وصف الصبة');
      return;
    }

    createMutation.mutate(
      {
        data: {
          date: new Date().toISOString(),
          projectId,
          numDays: parseFloat(numDays),
          numWorkers: parseInt(numWorkers, 10),
          cost: parseFloat(cost),
          description: description.trim(),
          status
        }
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListPourEntriesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetSupervisorReportQueryKey() });
          Alert.alert("نجاح", "تم حفظ يومية الصب بنجاح", [
            { text: "حسناً", onPress: () => router.back() }
          ]);
        },
        onError: (err) => setError(err.message || 'فشل حفظ اليومية')
      }
    );
  };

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
          <Text style={[styles.label, { color: colors.foreground }]}>وصف الصبة *</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={description}
            onChangeText={setDescription}
            placeholder="مثال: صبة عقدة الطابق الأول"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
          />
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={[styles.inputGroup, { flex: 1 }]}>
            <Text style={[styles.label, { color: colors.foreground }]}>عدد الأيام *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              value={numDays}
              onChangeText={setNumDays}
              placeholder="1"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={[styles.inputGroup, { flex: 1 }]}>
            <Text style={[styles.label, { color: colors.foreground }]}>عدد العمال *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              value={numWorkers}
              onChangeText={setNumWorkers}
              placeholder="مثال: 5"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              textAlign="right"
            />
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>التكلفة الإجمالية (د.أ) *</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={cost}
            onChangeText={setCost}
            placeholder="مثال: 120"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="decimal-pad"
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
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button: { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center' }
});
