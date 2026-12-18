import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetProjectSummaryQueryKey,
  getListCostsQueryKey,
  useCreateCost,
  useListCraftsmen,
  useListSupplierOptions,
  useProposeCostAction,
  useUpdateCost,
  type AssistantCostActionProposal,
  type AssistantCostActionProposalCategory,
} from "@workspace/api-client-react";
import { CraftsmanPicker } from "@/components/CraftsmanPicker";
import { KeyboardAwareScrollViewCompat } from "@/components/KeyboardAwareScrollViewCompat";
import { ProjectPicker } from "@/components/ProjectPicker";
import { SupplierPicker } from "@/components/SupplierPicker";
import { useColors } from "@/hooks/useColors";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const CATEGORY_OPTIONS: { id: AssistantCostActionProposalCategory; label: string }[] = [
  { id: "materials", label: "مواد" },
  { id: "other", label: "مصروف آخر" },
  { id: "other_craftsman", label: "أجرة صنايعي" },
];

function formatJod(value: number): string {
  return `${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} د.أ`;
}

export default function ManagerAssistantScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { data: craftsmen = [] } = useListCraftsmen();
  const { data: suppliers = [] } = useListSupplierOptions();
  const proposeMutation = useProposeCostAction();
  const createCostMutation = useCreateCost();
  const updateCostMutation = useUpdateCost();

  const [projectId, setProjectId] = useState<number | null>(null);
  const [prompt, setPrompt] = useState("");
  const [continuation, setContinuation] = useState<string | null>(null);
  const [assistantMessage, setAssistantMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<AssistantCostActionProposal | null>(null);
  const [draftDate, setDraftDate] = useState("");
  const [draftAmount, setDraftAmount] = useState("");
  const [draftDescription, setDraftDescription] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isSaving = createCostMutation.isPending || updateCostMutation.isPending;

  const askClaude = () => {
    const text = prompt.trim();
    if (!projectId) {
      setErrorMessage("اختر المشروع أولًا.");
      return;
    }
    if (text.length < 3) {
      setErrorMessage("اكتب وصفًا أوضح للمصروف المطلوب.");
      return;
    }
    const message = continuation
      ? `${continuation}\n\nتوضيح المدير: ${text}`
      : text;
    setErrorMessage(null);
    setDraft(null);
    setAssistantMessage(null);
    proposeMutation.mutate(
      { data: { projectId, message } },
      {
        onSuccess: (result) => {
          setAssistantMessage(result.message);
          setContinuation(result.status === "clarification" ? message : null);
          setDraft(result.proposal);
          if (result.proposal) {
            setDraftDate(result.proposal.date);
            setDraftAmount(String(result.proposal.amount));
            setDraftDescription(result.proposal.description);
          }
          setPrompt("");
        },
        onError: (error) => {
          setErrorMessage(error.message || "تعذر تحليل الطلب. لم يتم حفظ أي بيانات.");
        },
      },
    );
  };

  const invalidateRelatedData = () => {
    void queryClient.invalidateQueries({ queryKey: getGetProjectSummaryQueryKey(projectId!) });
    void queryClient.invalidateQueries({ queryKey: getListCostsQueryKey({ projectId: projectId! }) });
    void queryClient.invalidateQueries({
      predicate: (query) => typeof query.queryKey[0] === "string"
        && query.queryKey[0].startsWith("/api/reports/craftsman/"),
    });
  };

  const saveDraft = () => {
    if (!draft || !projectId) return;
    const amount = Number(draftAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setErrorMessage("أدخل مبلغًا أكبر من صفر.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draftDate)) {
      setErrorMessage("أدخل التاريخ بصيغة سنة-شهر-يوم.");
      return;
    }
    if (!draftDescription.trim()) {
      setErrorMessage("أدخل وصف المصروف.");
      return;
    }
    if (draft.category === "other_craftsman" && draft.craftsmanId === null) {
      setErrorMessage("اختر الصنايعي حتى تُضاف الأجرة إلى حسابه.");
      return;
    }

    const supplierName = draft.supplierId === null
      ? draft.supplierName
      : suppliers.find((supplier) => supplier.id === draft.supplierId)?.name ?? draft.supplierName;
    const payload = {
      date: draftDate,
      amount,
      description: draftDescription.trim(),
      category: draft.category,
      craftsmanId: draft.category === "other_craftsman" ? draft.craftsmanId : null,
      supplierId: draft.supplierId,
      supplierName: supplierName ?? null,
      isReturned: draft.isReturned,
    };

    const onSuccess = () => {
      invalidateRelatedData();
      setDraft(null);
      setContinuation(null);
      setAssistantMessage(draft.operation === "create" ? "تم حفظ المصروف في المشروع." : "تم حفظ تعديل المصروف.");
      setErrorMessage(null);
    };
    const onError = (error: Error) => {
      setErrorMessage(error.message || "تعذر حفظ المصروف. لم تُحفظ التغييرات.");
    };

    if (draft.operation === "update" && draft.costId !== null) {
      updateCostMutation.mutate(
        { id: draft.costId, data: payload },
        { onSuccess, onError },
      );
      return;
    }

    const { craftsmanId, ...createPayload } = payload;
    createCostMutation.mutate(
      { data: { ...createPayload, craftsmanId: craftsmanId ?? undefined, projectId } },
      { onSuccess, onError },
    );
  };

  const updateDraft = (changes: Partial<AssistantCostActionProposal>) => {
    setDraft((current) => current ? { ...current, ...changes } : current);
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 28, gap: 16 }}
      bottomOffset={100}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.introCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={[styles.introIcon, { backgroundColor: colors.primary + "18" }]}>
          <Feather name="message-circle" size={22} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.foreground }]}>مساعد Claude للمصاريف</Text>
          <Text style={[styles.hint, { color: colors.mutedForeground }]}>
            اطلب إضافة مصروف أو تعديل مصروف مباشر، وراجع المقترح قبل حفظه.
          </Text>
        </View>
      </View>

      <View style={[styles.notice, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
        <Feather name="shield" size={17} color={colors.primary} />
        <Text style={[styles.noticeText, { color: colors.mutedForeground }]}>
          لن يُحفظ أي تغيير قبل تأكيدك. يستخدم Claude تكامل Replit المُدار ولا يحتاج إلى مفتاح منك، وتُحسب الطلبات على أرصدة Replit. يُرسل طلبك وبيانات المصاريف المباشرة للمشروع المحدد إلى Claude.
        </Text>
      </View>

      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <ProjectPicker
          value={projectId}
          onChange={setProjectId}
          label="المشروع"
          allLabel="اختر المشروع"
        />
        <Text style={[styles.label, { color: colors.foreground }]}>ما الذي تريد إضافته أو تعديله؟</Text>
        <TextInput
          testID="assistant-cost-prompt"
          value={prompt}
          onChangeText={setPrompt}
          multiline
          maxLength={2000}
          placeholder="مثال: أضف أجرة قصارة ١٢٠ دينار للصنايعي أحمد"
          placeholderTextColor={colors.mutedForeground}
          textAlign="right"
          textAlignVertical="top"
          style={[styles.promptInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
        />
        {continuation ? (
          <Text style={[styles.followUpHint, { color: colors.mutedForeground }]}>
            أجب عن سؤال المساعد؛ سأضم توضيحك إلى الطلب السابق.
          </Text>
        ) : null}
        <Pressable
          testID="assistant-cost-ask"
          accessibilityRole="button"
          onPress={askClaude}
          disabled={proposeMutation.isPending}
          style={({ pressed }) => [
            styles.primaryButton,
            { backgroundColor: colors.primary, opacity: pressed || proposeMutation.isPending ? 0.78 : 1 },
          ]}
        >
          {proposeMutation.isPending ? <ActivityIndicator color={colors.primaryForeground} /> : <Feather name="send" size={17} color={colors.primaryForeground} />}
          <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>
            {proposeMutation.isPending ? "يحلل الطلب…" : "حلل الطلب"}
          </Text>
        </Pressable>
      </View>

      {assistantMessage ? (
        <View style={[styles.responseCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.responseHeader}>
            <Feather name={draft ? "check-circle" : "message-square"} size={18} color={draft ? colors.primary : colors.mutedForeground} />
            <Text style={[styles.responseTitle, { color: colors.foreground }]}>{draft ? "مقترح للمراجعة" : "رد المساعد"}</Text>
          </View>
          <Text style={[styles.responseMessage, { color: colors.mutedForeground }]}>{assistantMessage}</Text>
        </View>
      ) : null}

      {draft ? (
        <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={[styles.operationBadge, { backgroundColor: colors.primary + "14" }]}>
            <Text style={[styles.operationText, { color: colors.primary }]}>
              {draft.operation === "create" ? "إضافة مصروف جديد" : `تعديل المصروف رقم ${draft.costId}`}
            </Text>
          </View>

          <InputField label="التاريخ (سنة-شهر-يوم)" value={draftDate} onChangeText={setDraftDate} colors={colors} testID="assistant-cost-date" />
          <InputField label="الوصف" value={draftDescription} onChangeText={setDraftDescription} colors={colors} testID="assistant-cost-description" />
          <InputField label="المبلغ (د.أ)" value={draftAmount} onChangeText={setDraftAmount} keyboardType="decimal-pad" colors={colors} testID="assistant-cost-amount" />

          <Text style={[styles.label, { color: colors.foreground }]}>تصنيف المصروف</Text>
          <View style={styles.categoryWrap}>
            {CATEGORY_OPTIONS.map((option) => {
              const selected = draft.category === option.id;
              return (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => updateDraft({
                    category: option.id,
                    craftsmanId: option.id === "other_craftsman" ? draft.craftsmanId : null,
                    craftsmanName: option.id === "other_craftsman" ? draft.craftsmanName : null,
                  })}
                  style={[styles.categoryChip, { borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary + "14" : colors.background }]}
                >
                  <Text style={[styles.categoryText, { color: selected ? colors.primary : colors.foreground }]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {draft.category === "other_craftsman" ? (
            <View>
              <Text style={[styles.label, { color: colors.foreground }]}>الصنايعي المستحق</Text>
              {draft.craftsmanId !== null && !craftsmen.some((craftsman) => craftsman.id === draft.craftsmanId) && draft.craftsmanName ? (
                <Text style={[styles.hint, { color: colors.mutedForeground, marginBottom: 7 }]}>
                  الصنايعي الحالي: {draft.craftsmanName}
                </Text>
              ) : null}
              <CraftsmanPicker
                craftsmen={craftsmen}
                selectedId={draft.craftsmanId}
                onSelect={(craftsmanId) => updateDraft({
                  craftsmanId,
                  craftsmanName: craftsmen.find((craftsman) => craftsman.id === craftsmanId)?.name ?? null,
                })}
              />
            </View>
          ) : null}

          {draft.supplierId !== null && !suppliers.some((supplier) => supplier.id === draft.supplierId) && draft.supplierName ? (
            <Text style={[styles.hint, { color: colors.mutedForeground, marginBottom: -5 }]}>
              المورد الحالي: {draft.supplierName}
            </Text>
          ) : null}
          <SupplierPicker
            value={draft.supplierId}
            onChange={(supplierId) => updateDraft({
              supplierId,
              supplierName: supplierId === null ? null : suppliers.find((supplier) => supplier.id === supplierId)?.name ?? null,
            })}
            label="المورد (اختياري)"
          />

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.foreground, marginBottom: 0 }]}>مصروف مرتجع</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>يؤثر على إجمالي مصاريف المشروع</Text>
            </View>
            <Switch
              value={draft.isReturned}
              onValueChange={(isReturned) => updateDraft({ isReturned })}
              trackColor={{ false: colors.border, true: colors.destructive }}
              thumbColor={colors.primaryForeground}
            />
          </View>

          <View style={[styles.summaryBox, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>الإجمالي الذي سيُحفظ</Text>
            <Text style={[styles.summaryAmount, { color: colors.primary }]}>
              {formatJod(Number(draftAmount) || 0)}
            </Text>
          </View>

          <Pressable
            testID="assistant-cost-confirm"
            accessibilityRole="button"
            onPress={saveDraft}
            disabled={isSaving}
            style={({ pressed }) => [styles.primaryButton, { backgroundColor: colors.primary, opacity: pressed || isSaving ? 0.78 : 1 }]}
          >
            {isSaving ? <ActivityIndicator color={colors.primaryForeground} /> : <Feather name="check" size={18} color={colors.primaryForeground} />}
            <Text style={[styles.primaryButtonText, { color: colors.primaryForeground }]}>
              {isSaving ? "يحفظ…" : "تأكيد وحفظ"}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => { setDraft(null); setContinuation(null); }}
            style={styles.cancelButton}
          >
            <Text style={[styles.cancelText, { color: colors.mutedForeground }]}>إلغاء المقترح</Text>
          </Pressable>
        </View>
      ) : null}

      {errorMessage ? (
        <View style={[styles.errorCard, { backgroundColor: colors.destructive + "12", borderColor: colors.destructive + "55" }]}>
          <Feather name="alert-circle" size={17} color={colors.destructive} />
          <Text style={[styles.errorText, { color: colors.destructive }]}>{errorMessage}</Text>
        </View>
      ) : null}
    </KeyboardAwareScrollViewCompat>
  );
}

function InputField({
  label,
  value,
  onChangeText,
  keyboardType,
  colors,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  keyboardType?: "default" | "decimal-pad";
  colors: ReturnType<typeof useColors>;
  testID: string;
}) {
  return (
    <View style={styles.inputGroup}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType ?? "default"}
        placeholderTextColor={colors.mutedForeground}
        textAlign="right"
        style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.border }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  introCard: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 16, padding: 15 },
  introIcon: { width: 44, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: "Cairo_700Bold", fontSize: 17, textAlign: "right" },
  hint: { fontFamily: "Cairo_400Regular", fontSize: 12, lineHeight: 19, textAlign: "right", marginTop: 3 },
  notice: { flexDirection: "row", gap: 9, alignItems: "flex-start", borderWidth: 1, borderRadius: 12, padding: 12 },
  noticeText: { flex: 1, fontFamily: "Cairo_400Regular", fontSize: 11, lineHeight: 18, textAlign: "right" },
  panel: { borderWidth: 1, borderRadius: 16, padding: 14, gap: 12 },
  label: { fontFamily: "Cairo_600SemiBold", fontSize: 13, textAlign: "right", marginBottom: 6 },
  promptInput: { minHeight: 110, borderWidth: 1, borderRadius: 12, padding: 12, fontFamily: "Cairo_400Regular", fontSize: 14, lineHeight: 22 },
  followUpHint: { fontFamily: "Cairo_400Regular", fontSize: 11, textAlign: "right" },
  primaryButton: { minHeight: 48, borderRadius: 12, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  primaryButtonText: { fontFamily: "Cairo_700Bold", fontSize: 14 },
  responseCard: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 7 },
  responseHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  responseTitle: { fontFamily: "Cairo_700Bold", fontSize: 14 },
  responseMessage: { fontFamily: "Cairo_400Regular", fontSize: 13, lineHeight: 21, textAlign: "right" },
  operationBadge: { alignSelf: "flex-start", borderRadius: 10, paddingHorizontal: 11, paddingVertical: 6 },
  operationText: { fontFamily: "Cairo_700Bold", fontSize: 12 },
  inputGroup: { gap: 5 },
  input: { minHeight: 46, borderWidth: 1, borderRadius: 10, paddingHorizontal: 11, fontFamily: "Cairo_400Regular", fontSize: 14 },
  categoryWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  categoryChip: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  categoryText: { fontFamily: "Cairo_600SemiBold", fontSize: 11 },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 3 },
  summaryBox: { borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summaryLabel: { fontFamily: "Cairo_600SemiBold", fontSize: 12 },
  summaryAmount: { fontFamily: "Cairo_700Bold", fontSize: 18 },
  cancelButton: { minHeight: 36, alignItems: "center", justifyContent: "center" },
  cancelText: { fontFamily: "Cairo_600SemiBold", fontSize: 12 },
  errorCard: { borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  errorText: { flex: 1, fontFamily: "Cairo_600SemiBold", fontSize: 12, textAlign: "right" },
});
