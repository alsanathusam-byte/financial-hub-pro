import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { WarehouseMaterial } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';

export type SimilarMaterialDecision = {
  materialId: number | null;
  updateMaterialPrice: boolean | null;
};

export type SimilarMaterialLine = {
  index: number;
  itemName: string;
  unitPrice: number;
  candidates: WarehouseMaterial[];
  forceMerge: boolean;
};

function formatAmount(value: number) {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} د.أ`;
}

export function SimilarMaterialReview({
  visible,
  lines,
  decisions,
  canChangePrice,
  onDecision,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  lines: SimilarMaterialLine[];
  decisions: Record<number, SimilarMaterialDecision>;
  canChangePrice: boolean;
  onDecision: (lineIndex: number, decision: SimilarMaterialDecision) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const colors = useColors();
  const ready = lines.every((line) => {
    const decision = decisions[line.index];
    if (!decision) return false;
    if (decision.materialId === null) return true;
    return decision.updateMaterialPrice !== null;
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: colors.foreground }]}>مراجعة البنود المتشابهة</Text>
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>اختر الدمج المناسب، ثم قرر بشأن السعر الجديد قبل حفظ التوريد.</Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8} style={styles.close}>
              <Feather name="x" size={20} color={colors.mutedForeground} />
            </Pressable>
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
            {lines.map((line) => {
              const decision = decisions[line.index];
              const selected = line.candidates.find((item) => item.id === decision?.materialId);
              const differentPrice = !!selected && Math.abs(selected.unitPrice - line.unitPrice) > 0.001;
              return (
                <View key={line.index} style={[styles.line, { borderColor: colors.border, backgroundColor: colors.background }]}>
                  <Text style={[styles.lineTitle, { color: colors.foreground }]}>{line.itemName}</Text>
                  <Text style={[styles.priceLine, { color: colors.mutedForeground }]}>سعر التوريد المدخل: {formatAmount(line.unitPrice)}</Text>
                  <Text style={[styles.question, { color: colors.foreground }]}>هل هذا البند من المواد المسجلة؟</Text>
                  {line.candidates.map((candidate) => {
                    const active = decision?.materialId === candidate.id;
                    return (
                      <View key={candidate.id} style={[styles.candidate, { borderColor: active ? colors.primary : colors.border }]}>
                        <Pressable
                          onPress={() => onDecision(line.index, {
                            materialId: candidate.id,
                            updateMaterialPrice: Math.abs(candidate.unitPrice - line.unitPrice) <= 0.001 ? false : canChangePrice ? null : false,
                          })}
                          style={styles.candidateButton}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.candidateName, { color: colors.foreground }]}>{candidate.name}</Text>
                            <Text style={[styles.priceLine, { color: colors.mutedForeground }]}>السعر المحفوظ: {formatAmount(candidate.unitPrice)}</Text>
                          </View>
                          <Feather name={active ? 'check-circle' : 'circle'} size={18} color={active ? colors.primary : colors.mutedForeground} />
                        </Pressable>
                        {active && differentPrice && (
                          <View style={[styles.comparison, { backgroundColor: colors.card, borderColor: colors.border }]}>
                            <Text style={[styles.compareText, { color: colors.foreground }]}>
                              فرق السعر: {formatAmount(Math.abs(line.unitPrice - candidate.unitPrice))}
                            </Text>
                            {canChangePrice ? (
                              <View style={styles.priceActions}>
                                <DecisionButton
                                  label="اعتماد السعر الجديد"
                                  active={decision?.updateMaterialPrice === true}
                                  onPress={() => onDecision(line.index, { materialId: candidate.id, updateMaterialPrice: true })}
                                  colors={colors}
                                />
                                <DecisionButton
                                  label="الإبقاء على السعر المحفوظ"
                                  active={decision?.updateMaterialPrice === false}
                                  onPress={() => onDecision(line.index, { materialId: candidate.id, updateMaterialPrice: false })}
                                  colors={colors}
                                />
                              </View>
                            ) : (
                              <Text style={[styles.priceLine, { color: colors.mutedForeground }]}>سيُدمج البند مع إبقاء السعر الذي اعتمده المدير.</Text>
                            )}
                          </View>
                        )}
                      </View>
                    );
                  })}
                  {!line.forceMerge && (
                    <Pressable
                      onPress={() => onDecision(line.index, { materialId: null, updateMaterialPrice: false })}
                      style={[styles.separateButton, { borderColor: decision?.materialId === null ? colors.primary : colors.border }]}
                    >
                      <Text style={[styles.separateText, { color: decision?.materialId === null ? colors.primary : colors.foreground }]}>ليس نفس المادة — أبقه بندًا مستقلًا</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </ScrollView>
          <View style={styles.footer}>
            <Pressable onPress={onClose} style={[styles.cancelButton, { borderColor: colors.border }]}>
              <Text style={[styles.buttonText, { color: colors.foreground }]}>رجوع للمراجعة</Text>
            </Pressable>
            <Pressable onPress={onConfirm} disabled={!ready} style={[styles.confirmButton, { backgroundColor: ready ? colors.primary : colors.muted }]}>
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>متابعة حفظ التوريد</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function DecisionButton({
  label, active, onPress, colors,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.decisionButton, { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '15' : colors.card }]}>
      <Text style={[styles.decisionText, { color: active ? colors.primary : colors.foreground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.48)' },
  sheet: { maxHeight: '90%', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 18, paddingHorizontal: 16, paddingBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18, textAlign: 'right' },
  helper: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'right', lineHeight: 19, marginTop: 3 },
  close: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  list: { marginTop: 12, flexShrink: 1 },
  listContent: { paddingBottom: 10, gap: 10 },
  line: { borderWidth: 1, borderRadius: 14, padding: 12 },
  lineTitle: { fontFamily: 'Cairo_700Bold', fontSize: 14, textAlign: 'right' },
  priceLine: { fontFamily: 'Cairo_400Regular', fontSize: 11, textAlign: 'right', marginTop: 2 },
  question: { fontFamily: 'Cairo_600SemiBold', fontSize: 12, textAlign: 'right', marginTop: 9 },
  candidate: { borderWidth: 1, borderRadius: 11, marginTop: 7, overflow: 'hidden' },
  candidateButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7 },
  candidateName: { fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'right' },
  comparison: { borderTopWidth: 1, padding: 9 },
  compareText: { fontFamily: 'Cairo_700Bold', fontSize: 12, textAlign: 'right' },
  priceActions: { gap: 7, marginTop: 7 },
  decisionButton: { minHeight: 37, borderWidth: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  decisionText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  separateButton: { minHeight: 37, borderWidth: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  separateText: { fontFamily: 'Cairo_600SemiBold', fontSize: 11 },
  footer: { flexDirection: 'row', gap: 8, marginTop: 10 },
  cancelButton: { flex: 1, minHeight: 45, borderWidth: 1, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  confirmButton: { flex: 1.3, minHeight: 45, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontFamily: 'Cairo_700Bold', fontSize: 12 },
});
