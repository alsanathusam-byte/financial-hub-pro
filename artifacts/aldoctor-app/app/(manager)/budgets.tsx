import React, { useState } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, ActivityIndicator, Modal, TextInput } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useListBudgets, useCreateBudget, Budget } from '@workspace/api-client-react';
import { Feather } from '@expo/vector-icons';
import { format } from 'date-fns';
import { ar } from 'date-fns/locale';
import { useQueryClient } from '@tanstack/react-query';
import { getListBudgetsQueryKey } from '@workspace/api-client-react';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

export default function BudgetsScreen() {
  const colors = useColors();
  const queryClient = useQueryClient();
  
  const { data: budgets, isLoading, refetch, isRefetching } = useListBudgets();
  const createMutation = useCreateBudget();

  const [isModalVisible, setIsModalVisible] = useState(false);
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const formatJOD = (amount: number) => {
    return `${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
  };

  const handleCreate = () => {
    setError(null);
    if (!amount || isNaN(parseFloat(amount))) {
      setError('الرجاء إدخال مبلغ صحيح');
      return;
    }

    createMutation.mutate(
      {
        data: {
          amount: parseFloat(amount),
          date: new Date().toISOString(),
          notes: notes.trim() || undefined
        }
      },
      {
        onSuccess: () => {
          setIsModalVisible(false);
          setAmount('');
          setNotes('');
          queryClient.invalidateQueries({ queryKey: getListBudgetsQueryKey() });
        },
        onError: (err) => {
          setError(err.message || 'فشل إضافة الميزانية');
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
        data={budgets}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={styles.listContent}
        onRefresh={refetch}
        refreshing={isRefetching}
        renderItem={({ item }) => (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.cardHeader}>
              <View style={[styles.iconContainer, { backgroundColor: colors.primary + '1A' }]}>
                <Feather name="dollar-sign" size={20} color={colors.primary} />
              </View>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={[styles.amount, { color: colors.foreground }]}>{formatJOD(item.amount)}</Text>
                <Text style={[styles.date, { color: colors.mutedForeground }]}>
                  {format(new Date(item.date), 'dd MMMM yyyy - hh:mm a', { locale: ar })}
                </Text>
              </View>
            </View>
            {item.notes && (
              <View style={[styles.notesContainer, { backgroundColor: colors.secondary }]}>
                <Text style={[styles.notesText, { color: colors.secondaryForeground }]}>{item.notes}</Text>
              </View>
            )}
            <View style={styles.cardFooter}>
              <Text style={[styles.creator, { color: colors.mutedForeground }]}>بواسطة: {item.createdByName}</Text>
            </View>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Feather name="briefcase" size={48} color={colors.mutedForeground} style={{ marginBottom: 16 }} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>لا يوجد ميزانيات مسجلة</Text>
          </View>
        }
      />

      <Pressable 
        style={[styles.fab, { backgroundColor: colors.primary }]}
        onPress={() => setIsModalVisible(true)}
      >
        <Feather name="plus" size={24} color={colors.primaryForeground} />
      </Pressable>

      <Modal visible={isModalVisible} animationType="slide" presentationStyle="formSheet" onRequestClose={() => setIsModalVisible(false)}>
        <KeyboardAwareScrollViewCompat style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16 }}>
          <View style={styles.modalHeader}>
            <Text style={[styles.modalTitle, { color: colors.foreground }]}>تحويل ميزانية للمحاسب</Text>
            <Pressable onPress={() => setIsModalVisible(false)}>
              <Feather name="x" size={24} color={colors.foreground} />
            </Pressable>
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>المبلغ (د.أ) *</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={amount}
              onChangeText={setAmount}
              placeholder="مثال: 5000"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="decimal-pad"
              textAlign="right"
            />
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>ملاحظات</Text>
            <TextInput
              style={[styles.textArea, { backgroundColor: colors.card, color: colors.foreground, borderColor: colors.border }]}
              value={notes}
              onChangeText={setNotes}
              placeholder="وصف أو ملاحظات حول هذه الميزانية..."
              placeholderTextColor={colors.mutedForeground}
              multiline
              numberOfLines={4}
              textAlign="right"
              textAlignVertical="top"
            />
          </View>

          {error && <Text style={[styles.errorText, { color: colors.destructive }]}>{error}</Text>}

          <Pressable 
            style={[styles.button, { backgroundColor: createMutation.isPending ? colors.muted : colors.primary, marginTop: 16 }]}
            onPress={handleCreate}
            disabled={createMutation.isPending}
          >
            {createMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ وإرسال الميزانية</Text>
            )}
          </Pressable>
        </KeyboardAwareScrollViewCompat>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  container: { flex: 1 },
  listContent: { padding: 16, paddingBottom: 80 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 12 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  iconContainer: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  amount: { fontFamily: 'Cairo_700Bold', fontSize: 18, marginBottom: 2 },
  date: { fontFamily: 'Cairo_400Regular', fontSize: 13 },
  notesContainer: { padding: 12, borderRadius: 8, marginBottom: 12 },
  notesText: { fontFamily: 'Cairo_400Regular', fontSize: 14, lineHeight: 20 },
  cardFooter: { borderTopWidth: 1, borderTopColor: '#00000010', paddingTop: 12 },
  creator: { fontFamily: 'Cairo_600SemiBold', fontSize: 12 },
  emptyState: { alignItems: 'center', paddingVertical: 64 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 18 },
  fab: { position: 'absolute', bottom: 24, right: 24, width: 56, height: 56, borderRadius: 28, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 4 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, marginTop: 8 },
  modalTitle: { fontFamily: 'Cairo_700Bold', fontSize: 20 },
  inputGroup: { marginBottom: 16 },
  label: { fontFamily: 'Cairo_600SemiBold', fontSize: 14, marginBottom: 8, textAlign: 'left' },
  input: { fontFamily: 'Cairo_400Regular', height: 48, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, fontSize: 15 },
  textArea: { fontFamily: 'Cairo_400Regular', height: 100, borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 15 },
  button: { height: 48, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 16 },
  errorText: { fontFamily: 'Cairo_400Regular', fontSize: 14, marginBottom: 16 }
});
