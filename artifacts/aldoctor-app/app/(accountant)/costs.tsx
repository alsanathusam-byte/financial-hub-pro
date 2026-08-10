import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';
import { useCreateCost, useListProjects, useUploadInvoicePhoto } from '@workspace/api-client-react';
import { useQueryClient } from '@tanstack/react-query';
import { getGetAccountantReportQueryKey, getListCostsQueryKey } from '@workspace/api-client-react';
import * as ImagePicker from 'expo-image-picker';

export default function NewCost() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const createCostMutation = useCreateCost();
  const uploadPhotoMutation = useUploadInvoicePhoto();
  const { data: projects } = useListProjects();

  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [category, setCategory] = useState('materials');
  const [invoiceImage, setInvoiceImage] = useState<{ uri: string, base64: string, type: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const categories = [
    { id: 'materials', label: 'مواد بناء' },
    { id: 'equipment', label: 'معدات' },
    { id: 'transport', label: 'نقل' },
    { id: 'other', label: 'أخرى' }
  ];

  const handlePickImage = async () => {
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.7,
      base64: true,
    });

    if (!result.canceled && result.assets[0].base64) {
      setInvoiceImage({
        uri: result.assets[0].uri,
        base64: result.assets[0].base64,
        type: 'image/jpeg',
      });
    }
  };

  const handleCreate = async () => {
    setError(null);
    
    if (!amount || isNaN(parseFloat(amount))) {
      setError('الرجاء إدخال مبلغ صحيح');
      return;
    }

    if (!description.trim()) {
      setError('الرجاء إدخال وصف المصروف');
      return;
    }

    if (!projectId) {
      setError('الرجاء اختيار المشروع');
      return;
    }

    let photoUrl;
    if (invoiceImage) {
      try {
        const uploadRes = await uploadPhotoMutation.mutateAsync({
          data: { imageBase64: invoiceImage.base64, mimeType: invoiceImage.type }
        });
        photoUrl = uploadRes.url;
      } catch (e) {
        setError('فشل رفع صورة الفاتورة');
        return;
      }
    }

    createCostMutation.mutate(
      {
        data: {
          amount: parseFloat(amount),
          date: new Date().toISOString(),
          projectId,
          description: description.trim(),
          category,
          invoicePhotoUrl: photoUrl
        }
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListCostsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetAccountantReportQueryKey() });
          router.back();
        },
        onError: (err) => setError(err.message || 'فشل تسجيل المصروف')
      }
    );
  };

  const isPending = createCostMutation.isPending || uploadPhotoMutation.isPending;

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
            placeholder="مثال: 450"
            placeholderTextColor={colors.mutedForeground}
            keyboardType="decimal-pad"
            textAlign="right"
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>وصف المصروف *</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
            value={description}
            onChangeText={setDescription}
            placeholder="مثال: شراء حديد تسليح"
            placeholderTextColor={colors.mutedForeground}
            textAlign="right"
          />
        </View>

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
          <Text style={[styles.label, { color: colors.foreground }]}>التصنيف *</Text>
          <View style={styles.chipContainer}>
            {categories.map(cat => (
              <Pressable
                key={cat.id}
                style={[
                  styles.chip,
                  { 
                    backgroundColor: category === cat.id ? colors.primary : colors.background,
                    borderColor: category === cat.id ? colors.primary : colors.border
                  }
                ]}
                onPress={() => setCategory(cat.id)}
              >
                <Text style={[
                  styles.chipText,
                  { color: category === cat.id ? colors.primaryForeground : colors.foreground }
                ]}>
                  {cat.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.inputGroup}>
          <Text style={[styles.label, { color: colors.foreground }]}>صورة الفاتورة (اختياري)</Text>
          <Pressable 
            style={[styles.photoButton, { backgroundColor: colors.background, borderColor: colors.border }]}
            onPress={handlePickImage}
          >
            <Feather name={invoiceImage ? "check-circle" : "camera"} size={32} color={invoiceImage ? colors.primary : colors.mutedForeground} />
            <Text style={{ fontFamily: 'Cairo_600SemiBold', color: invoiceImage ? colors.primary : colors.mutedForeground, marginTop: 8 }}>
              {invoiceImage ? 'تم التقاط الصورة (اضغط للتغيير)' : 'التقاط صورة'}
            </Text>
          </Pressable>
        </View>

        {error && (
          <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>
        )}

        <Pressable 
          style={[styles.button, { backgroundColor: isPending ? colors.muted : colors.primary, marginTop: 16 }]}
          onPress={handleCreate}
          disabled={isPending}
        >
          {isPending ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تسجيل المصروف</Text>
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
  photoButton: { borderWidth: 1, borderRadius: 8, height: 120, justifyContent: 'center', alignItems: 'center', borderStyle: 'dashed' },
  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  chipText: { fontFamily: 'Cairo_600SemiBold', fontSize: 14 },
  button: { height: 52, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16, textAlign: 'center' }
});
