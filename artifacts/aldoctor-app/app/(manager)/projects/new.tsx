import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useCreateProject } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getListProjectsQueryKey } from '@workspace/api-client-react';

export default function NewProject() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const createProjectMutation = useCreateProject();
  
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleCreate = () => {
    setError(null);
    
    if (!name.trim()) {
      setError('الرجاء إدخال اسم المشروع');
      return;
    }

    createProjectMutation.mutate(
      { data: { name: name.trim(), location: location.trim() || undefined } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          router.back();
        },
        onError: (err) => {
          setError(err.message || 'فشل إضافة المشروع');
        }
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
          <Text style={[styles.label, { color: colors.foreground }]}>اسم المشروع *</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            placeholder="مثال: مشروع إسكان عمان"
            placeholderTextColor={colors.mutedForeground}
            value={name}
            onChangeText={setName}
            textAlign="right"
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>موقع المشروع</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            placeholder="مثال: خلدا، شارع مكة"
            placeholderTextColor={colors.mutedForeground}
            value={location}
            onChangeText={setLocation}
            textAlign="right"
          />
        </View>

        {error && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        )}

        <Pressable 
          style={[styles.button, { backgroundColor: createProjectMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
          onPress={handleCreate}
          disabled={createProjectMutation.isPending}
        >
          {createProjectMutation.isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>إضافة المشروع</Text>
          )}
        </Pressable>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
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
  }
});
