import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useCreatePayment, useListCraftsmen, useListProjects, Craftsman, Project } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getListPaymentsQueryKey } from '@workspace/api-client-react';

export default function NewPayment() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const createPaymentMutation = useCreatePayment();
  const { data: craftsmen } = useListCraftsmen();
  const { data: projects } = useListProjects();

  const [amount, setAmount] = useState('');
  const [craftsmanId, setCraftsmanId] = useState<number | null>(null);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleCreate = () => {
    setError(null);
    
    if (!amount || isNaN(parseFloat(amount))) {
      setError('الرجاء إدخال مبلغ صحيح');
      return;
    }

    if (!craftsmanId) {
      setError('الرجاء اختيار الصنايعي');
      return;
    }

    createPaymentMutation.mutate(
      {
        data: {
          amount: parseFloat(amount),
          date: new Date().toISOString(),
          craftsmanId,
          projectId: projectId || undefined,
          notes: notes.trim() || undefined
        }
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListPaymentsQueryKey() });
          router.back();
        },
        onError: (err) => setError(err.message || 'فشل تسجيل الدفعة')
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
          <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={amount}
            onChangeText={setAmount}
            placeholder="مثال: 150"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="decimal-pad"
            textAlign="right"
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>الصنايعي *</Text>
          <View style={styles.chipContainer}>
            {craftsmen?.map(craftsman => (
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

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>المشروع (اختياري)</Text>
          <View style={styles.chipContainer}>
            {projects?.map(project => (
              <Pressable
                key={project.id}
                style={[
                  styles.chip,
                  { 
                    backgroundColor: projectId === project.id ? colors.primary : colors.background,
                    borderColor: projectId === project.id ? colors.primary : colors.border
                  }
                ]}
                onPress={() => setProjectId(projectId === project.id ? null : project.id)} // Toggleable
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
          <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
          <TextInput
            style={[styles.textArea, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={notes}
            onChangeText={setNotes}
            placeholder="وصف إضافي أو رقم الإيصال..."
            placeholderTextColor={colors.mutedForeground}
            multiline
            numberOfLines={3}
            textAlign="right"
          />
        </View>

        {error && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        )}

        <Pressable 
          style={[styles.button, { backgroundColor: createPaymentMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
          onPress={handleCreate}
          disabled={createPaymentMutation.isPending}
        >
          {createPaymentMutation.isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل الدفعة</Text>
          )}
        </Pressable>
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
