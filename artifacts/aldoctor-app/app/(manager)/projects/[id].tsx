import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, TextInput, ActivityIndicator } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useGetProjectSummary, useCreateCost, useCreatePayment, useUploadInvoicePhoto } from '@workspace/api-client-react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import * as ImagePicker from 'expo-image-picker';
import { useQueryClient } from '@tanstack/react-query';
import { getGetProjectSummaryQueryKey } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

export default function ManagerProjectDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const queryClient = useQueryClient();
  const router = useRouter();

  const { data: summary, isLoading, refetch } = useGetProjectSummary(Number(id));
  const createCostMutation = useCreateCost();
  const uploadPhotoMutation = useUploadInvoicePhoto();

  const [activeTab, setActiveTab] = useState<'overview' | 'costs' | 'formwork' | 'pour'>('overview');
  const [isAddCostMode, setIsAddCostMode] = useState(false);

  const [costAmount, setCostAmount] = useState('');
  const [costDesc, setCostDesc] = useState('');
  const [costCategory, setCostCategory] = useState('materials');
  const [invoiceImage, setInvoiceImage] = useState<{ uri: string, base64: string, type: string } | null>(null);

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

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

  const handleAddCost = async () => {
    if (!costAmount || !costDesc) return;
    
    let photoUrl;
    if (invoiceImage) {
      try {
        const uploadRes = await uploadPhotoMutation.mutateAsync({
          data: { imageBase64: invoiceImage.base64, mimeType: invoiceImage.type }
        });
        photoUrl = uploadRes.url;
      } catch (e) {
        console.error("Upload failed", e);
        return;
      }
    }

    createCostMutation.mutate(
      {
        data: {
          projectId: Number(id),
          amount: parseFloat(costAmount),
          description: costDesc,
          category: costCategory,
          date: new Date().toISOString(),
          invoicePhotoUrl: photoUrl
        }
      },
      {
        onSuccess: () => {
          setIsAddCostMode(false);
          setCostAmount('');
          setCostDesc('');
          setInvoiceImage(null);
          queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(Number(id)) });
        }
      }
    );
  };

  if (isLoading || !summary) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
        <Text style={[styles.projectTitle, { color: colors.foreground }]}>{summary.project.name}</Text>
        <Text style={[styles.projectLocation, { color: colors.mutedForeground }]}>{summary.project.location || 'لا يوجد موقع'}</Text>
      </View>

      <View style={styles.tabsContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          {[
            { id: 'overview', label: 'نظرة عامة' },
            { id: 'costs', label: 'المصاريف والفواتير' },
            { id: 'formwork', label: 'الطوبار' },
            { id: 'pour', label: 'الصب' },
          ].map(tab => (
            <Pressable
              key={tab.id}
              style={[styles.tab, activeTab === tab.id && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
              onPress={() => setActiveTab(tab.id as any)}
            >
              <Text style={[styles.tabText, { color: activeTab === tab.id ? colors.primary : colors.mutedForeground }]}>
                {tab.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {isAddCostMode ? (
        <KeyboardAwareScrollViewCompat style={styles.addCostContainer}>
          <Text style={[styles.addCostTitle, { color: colors.foreground }]}>إضافة مصروف / فاتورة</Text>
          
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ)</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={costAmount}
              onChangeText={setCostAmount}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>الوصف</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={costDesc}
              onChangeText={setCostDesc}
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>صورة الفاتورة</Text>
            <Pressable 
              style={[styles.photoButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
              onPress={handlePickImage}
            >
              <Feather name={invoiceImage ? "check-circle" : "camera"} size={24} color={invoiceImage ? colors.primary : colors.mutedForeground} />
              <Text style={{ fontFamily: 'Cairo_600SemiBold', color: invoiceImage ? colors.primary : colors.mutedForeground, marginTop: 8 }}>
                {invoiceImage ? 'تم التقاط الصورة (اضغط للتغيير)' : 'التقاط صورة الفاتورة'}
              </Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 12, marginTop: 16 }}>
            <Pressable 
              style={[styles.btn, { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, flex: 1 }]}
              onPress={() => setIsAddCostMode(false)}
            >
              <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.foreground }}>إلغاء</Text>
            </Pressable>
            <Pressable 
              style={[styles.btn, { backgroundColor: colors.primary, flex: 2 }]}
              onPress={handleAddCost}
              disabled={createCostMutation.isPending || uploadPhotoMutation.isPending}
            >
              {(createCostMutation.isPending || uploadPhotoMutation.isPending) ? (
                <ActivityIndicator color={colors.primaryForeground} />
              ) : (
                <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primaryForeground }}>حفظ</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAwareScrollViewCompat>
      ) : (
        <ScrollView style={styles.content}>
          {activeTab === 'overview' && (
            <View style={styles.overviewGrid}>
              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>إجمالي التكاليف</Text>
                <Text style={[styles.summaryValue, { color: colors.primary }]}>{formatJOD(summary.totalCosts)}</Text>
              </View>
              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>مصاريف الطوبار</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(summary.totalFormwork)}</Text>
              </View>
              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>مصاريف الصب</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(summary.totalPours)}</Text>
              </View>
              <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>المواد المباشرة</Text>
                <Text style={[styles.summaryValue, { color: colors.foreground }]}>{formatJOD(summary.totalMaterials)}</Text>
              </View>
            </View>
          )}

          {activeTab === 'costs' && (
            <View style={{ paddingBottom: 80 }}>
              <Pressable 
                style={[styles.addBtn, { backgroundColor: colors.primary + '1A', borderColor: colors.primary }]}
                onPress={() => setIsAddCostMode(true)}
              >
                <Feather name="plus-circle" size={20} color={colors.primary} />
                <Text style={{ fontFamily: 'Cairo_700Bold', color: colors.primary }}>إضافة مصروف / فاتورة</Text>
              </Pressable>

              {summary.costs.map(cost => (
                <View key={cost.id} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.listItemHeader}>
                    <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{cost.description}</Text>
                    <Text style={[styles.listItemAmount, { color: colors.primary }]}>{formatJOD(cost.amount)}</Text>
                  </View>
                  <View style={styles.listItemFooter}>
                    <Text style={[styles.listItemDate, { color: colors.mutedForeground }]}>
                      {format(new Date(cost.date), 'dd MMM yyyy', { locale: ar })}
                    </Text>
                    {cost.invoicePhotoUrl && (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <Feather name="image" size={14} color={colors.accent} />
                        <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.accent }}>يوجد فاتورة</Text>
                      </View>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}

          {activeTab === 'formwork' && (
            <View style={{ paddingBottom: 80 }}>
              {summary.formworkEntries.map(entry => (
                <View key={entry.id} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.listItemHeader}>
                    <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{entry.craftsmanName}</Text>
                    <Text style={[styles.listItemAmount, { color: colors.foreground }]}>{formatJOD(entry.days * entry.dailyWage + entry.extraAmount)}</Text>
                  </View>
                  <View style={styles.listItemFooter}>
                    <Text style={[styles.listItemDate, { color: colors.mutedForeground }]}>
                      {format(new Date(entry.date), 'dd MMM yyyy', { locale: ar })}
                    </Text>
                    <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                      {entry.days} أيام • {entry.dailyWage} د.أ / يوم
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          {activeTab === 'pour' && (
            <View style={{ paddingBottom: 80 }}>
               {summary.pourEntries.map(entry => (
                <View key={entry.id} style={[styles.listItem, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <View style={styles.listItemHeader}>
                    <Text style={[styles.listItemTitle, { color: colors.foreground }]}>{entry.description}</Text>
                    <Text style={[styles.listItemAmount, { color: colors.foreground }]}>{formatJOD(entry.cost)}</Text>
                  </View>
                  <View style={styles.listItemFooter}>
                    <Text style={[styles.listItemDate, { color: colors.mutedForeground }]}>
                      {format(new Date(entry.date), 'dd MMM yyyy', { locale: ar })}
                    </Text>
                    <Text style={{ fontFamily: 'Cairo_400Regular', fontSize: 12, color: colors.mutedForeground }}>
                      عمال: {entry.numWorkers}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  header: { padding: 20, borderBottomWidth: 1 },
  projectTitle: { fontFamily: 'Cairo_700Bold', fontSize: 24, marginBottom: 4 },
  projectLocation: { fontFamily: 'Cairo_400Regular', fontSize: 16 },
  tabsContainer: { borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  tabsScroll: { paddingHorizontal: 16 },
  tab: { paddingVertical: 16, paddingHorizontal: 12, marginRight: 8 },
  tabText: { fontFamily: 'Cairo_600SemiBold', fontSize: 15 },
  content: { flex: 1, padding: 16 },
  overviewGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  summaryCard: { width: '48%', padding: 16, borderRadius: 12, borderWidth: 1 },
  summaryLabel: { fontFamily: 'Cairo_600SemiBold', fontSize: 13, marginBottom: 8 },
  summaryValue: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 16 },
  listItem: { padding: 16, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  listItemHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  listItemTitle: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  listItemAmount: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  listItemFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  listItemDate: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  addCostContainer: { padding: 16 },
  addCostTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20, marginBottom: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  photoButton: { borderWidth: 1, borderRadius: 8, height: 100, justifyContent: 'center', alignItems: 'center', borderStyle: 'dashed' },
  btn: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' }
});
