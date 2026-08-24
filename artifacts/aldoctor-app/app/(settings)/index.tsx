import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Alert, Switch } from 'react-native';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/contexts/AuthContext';
import { Feather } from '@expo/vector-icons';
import {
  SaveWhatsAppReportSettingsRequest,
  useChangePassword,
  useGetWhatsAppReportSettings,
  useListUsers,
  useListWhatsAppReportDeliveries,
  useSaveWhatsAppReportSettings,
  useSendWhatsAppReportNow,
  WhatsAppReportSettings,
} from '@workspace/api-client-react';
import { useRouter } from 'expo-router';
import { KeyboardAwareScrollViewCompat } from '@/components/KeyboardAwareScrollViewCompat';

export default function SettingsScreen() {
  const colors = useColors();
  const { user, logout } = useAuth();
  const router = useRouter();
  
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  
  const changePasswordMutation = useChangePassword();
  const isManager = user?.role === 'manager';

  const handleLogout = async () => {
    Alert.alert(
      "تسجيل الخروج",
      "هل أنت متأكد من تسجيل الخروج؟",
      [
        { text: "إلغاء", style: "cancel" },
        { 
          text: "تسجيل الخروج", 
          style: "destructive",
          onPress: async () => {
            await logout();
            router.replace('/(auth)/login');
          }
        }
      ]
    );
  };

  const handleChangePassword = () => {
    setError(null);
    
    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('الرجاء تعبئة جميع الحقول');
      return;
    }
    
    if (newPassword.length < 6) {
      setError('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }
    
    if (newPassword !== confirmPassword) {
      setError('كلمات المرور الجديدة غير متطابقة');
      return;
    }

    changePasswordMutation.mutate(
      { data: { currentPassword, newPassword } },
      {
        onSuccess: () => {
          setCurrentPassword('');
          setNewPassword('');
          setConfirmPassword('');
          Alert.alert("نجاح", "تم تغيير كلمة المرور بنجاح");
        },
        onError: (err) => {
          setError(err.message || 'فشل تغيير كلمة المرور');
        }
      }
    );
  };

  const getRoleName = (role?: string) => {
    switch(role) {
      case 'manager': return 'مدير النظام';
      case 'formwork_supervisor': return 'مسؤول الطوبار';
      case 'pour_supervisor': return 'مسؤول الصب';
      case 'accountant': return 'محاسب';
      case 'owner': return 'المالك';
      default: return 'مستخدم';
    }
  };

  return (
    <KeyboardAwareScrollViewCompat
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      bottomOffset={24}
    >
      <View style={styles.profileSection}>
        <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
          <Text style={[styles.avatarText, { color: colors.primaryForeground }]}>
            {user?.name?.charAt(0) || 'م'}
          </Text>
        </View>
        <Text style={[styles.userName, { color: colors.foreground }]}>{user?.name}</Text>
        <Text style={[styles.userRole, { color: colors.mutedForeground }]}>{getRoleName(user?.role)}</Text>
        <Text style={[styles.userUsername, { color: colors.mutedForeground }]}>@{user?.username}</Text>
      </View>

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>تغيير كلمة المرور</Text>
        
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور الحالية</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              placeholder="أدخل كلمة المرور الحالية"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              value={currentPassword}
              onChangeText={setCurrentPassword}
              textAlign="right"
            />
          </View>
          
          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.foreground }]}>كلمة المرور الجديدة</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              placeholder="أدخل كلمة المرور الجديدة"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              value={newPassword}
              onChangeText={setNewPassword}
              textAlign="right"
            />
          </View>
          
          <View style={[styles.inputGroup, { marginBottom: 0 }]}>
            <Text style={[styles.label, { color: colors.foreground }]}>تأكيد كلمة المرور الجديدة</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              placeholder="أعد إدخال كلمة المرور الجديدة"
              placeholderTextColor={colors.mutedForeground}
              secureTextEntry
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              textAlign="right"
            />
          </View>

          {error && (
            <Text style={[styles.errorText, { color: colors.destructive, marginTop: 16 }]}>{error}</Text>
          )}

          <Pressable 
            style={[styles.button, { backgroundColor: changePasswordMutation.isPending ? colors.muted : colors.primary, marginTop: 24 }]}
            onPress={handleChangePassword}
            disabled={changePasswordMutation.isPending}
          >
            {changePasswordMutation.isPending ? (
              <ActivityIndicator color={colors.primaryForeground} />
            ) : (
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>تحديث كلمة المرور</Text>
            )}
          </Pressable>
        </View>
      </View>

      {isManager && <WhatsAppReportsPanel />}

      <View style={[styles.section, { marginBottom: 40 }]}>
        <Pressable 
          style={({ pressed }) => [
            styles.logoutButton, 
            { backgroundColor: colors.card, borderColor: colors.destructive + '40', opacity: pressed ? 0.8 : 1 }
          ]}
          onPress={handleLogout}
        >
          <Feather name="log-out" size={20} color={colors.destructive} />
          <Text style={[styles.logoutText, { color: colors.destructive }]}>تسجيل الخروج</Text>
        </Pressable>
      </View>
    </KeyboardAwareScrollViewCompat>
  );
}

type ReportType = SaveWhatsAppReportSettingsRequest['reportType'];
type ScheduleType = SaveWhatsAppReportSettingsRequest['scheduleType'];
type PeriodType = SaveWhatsAppReportSettingsRequest['periodType'];

function WhatsAppReportsPanel() {
  const colors = useColors();
  const save = useSaveWhatsAppReportSettings();
  const testSend = useSendWhatsAppReportNow();
  const reportSettings = useGetWhatsAppReportSettings();
  const deliveriesQuery = useListWhatsAppReportDeliveries();
  const usersQuery = useListUsers();
  const onRefresh = () => {
    reportSettings.refetch();
    deliveriesQuery.refetch();
  };

  if (reportSettings.isLoading || !reportSettings.data) {
    return (
      <View style={styles.section}>
        <View style={[styles.card, styles.panelLoading, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </View>
    );
  }

  return (
    <WhatsAppReportForm
      key={reportSettings.data.updatedAt}
      initial={reportSettings.data}
      users={usersQuery.data ?? []}
      deliveries={deliveriesQuery.data ?? []}
      saving={save.isPending}
      sending={testSend.isPending}
      onSave={(data) => save.mutate({ data }, {
        onSuccess: () => {
          Alert.alert('تم الحفظ', 'سيُطبّق موعد التقرير القادم بتوقيت عمّان.');
          onRefresh();
        },
        onError: (error) => Alert.alert('تعذر الحفظ', error.message || 'تحقق من الإعدادات المدخلة.'),
      })}
      onSendNow={() => testSend.mutate(undefined, {
        onSuccess: () => {
          Alert.alert('تم الإرسال', 'تم إنشاء ملف PDF وإرساله عبر واتساب.');
          onRefresh();
        },
        onError: (error) => {
          Alert.alert('تعذر الإرسال', error.message || 'تحقق من إعداد WhatsApp Business.');
          onRefresh();
        },
      })}
    />
  );
}

function WhatsAppReportForm({
  initial,
  users,
  deliveries,
  saving,
  sending,
  onSave,
  onSendNow,
}: {
  initial: WhatsAppReportSettings;
  users: { id: number; name: string; role: string; active: boolean }[];
  deliveries: { id: number; periodFrom: string; periodTo: string; status: string; attemptedAt: string; errorMessage?: string | null }[];
  saving: boolean;
  sending: boolean;
  onSave: (data: SaveWhatsAppReportSettingsRequest) => void;
  onSendNow: () => void;
}) {
  const colors = useColors();
  const [recipientPhone, setRecipientPhone] = useState(initial.recipientPhone);
  const [reportType, setReportType] = useState<ReportType>(initial.reportType);
  const [reportUserId, setReportUserId] = useState(initial.reportUserId);
  const [enabled, setEnabled] = useState(initial.enabled);
  const [scheduleType, setScheduleType] = useState<ScheduleType>(initial.scheduleType);
  const [scheduleDay, setScheduleDay] = useState(String(initial.scheduleDay));
  const [sendHour, setSendHour] = useState(String(initial.sendHour));
  const [sendMinute, setSendMinute] = useState(String(initial.sendMinute));
  const [periodType, setPeriodType] = useState<PeriodType>(initial.periodType);
  const [periodDays, setPeriodDays] = useState(String(initial.periodDays));
  const eligibleUsers = users.filter((item) => item.active && item.role === reportType);

  const selectReportType = (value: ReportType) => {
    setReportType(value);
    const nextUser = users.find((item) => item.active && item.role === value);
    setReportUserId(nextUser?.id ?? 0);
  };

  const submit = () => {
    const parsedDay = Number(scheduleDay);
    const parsedHour = Number(sendHour);
    const parsedMinute = Number(sendMinute);
    const parsedDays = Number(periodDays);
    if (!recipientPhone.trim() || !reportUserId || !Number.isInteger(parsedDay) || !Number.isInteger(parsedHour) || !Number.isInteger(parsedMinute) || !Number.isInteger(parsedDays)) {
      Alert.alert('بيانات ناقصة', 'أكمل رقم واتساب، صاحب التقرير، وموعد الإرسال.');
      return;
    }
    onSave({
      recipientPhone: recipientPhone.trim(),
      reportType,
      reportUserId,
      enabled,
      scheduleType,
      scheduleDay: scheduleType === 'daily' ? 0 : parsedDay,
      sendHour: parsedHour,
      sendMinute: parsedMinute,
      periodType,
      periodDays: parsedDays,
    });
  };

  return (
    <View style={styles.section}>
      <View style={[styles.reportHeader, { backgroundColor: colors.primary }]}>
        <View style={[styles.reportHeaderIcon, { backgroundColor: colors.primaryForeground + '24' }]}>
          <Feather name="send" size={22} color={colors.primaryForeground} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.reportHeaderTitle, { color: colors.primaryForeground }]}>التقارير الدورية عبر واتساب</Text>
          <Text style={[styles.reportHeaderSub, { color: colors.primaryForeground }]}>يرسل التقرير كملف PDF عربي بتوقيت عمّان</Text>
        </View>
        <Switch value={enabled} onValueChange={setEnabled} trackColor={{ false: colors.muted, true: colors.accent }} />
      </View>

      {!initial.whatsappConfigured && (
        <View style={[styles.notice, { backgroundColor: colors.secondary, borderColor: colors.destructive }]}>
          <Feather name="alert-triangle" size={18} color={colors.destructive} />
          <Text style={[styles.noticeText, { color: colors.foreground }]}>تم ربط واتساب، لكن يلزم إعداد رقم الإرسال وقالب PDF في إعدادات الخادم قبل الإرسال.</Text>
        </View>
      )}

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <FieldLabel label="رقم واتساب المستلم" icon="phone" />
        <TextInput
          testID="whatsapp-recipient-phone"
          style={[styles.input, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
          placeholder="+9627XXXXXXXX"
          placeholderTextColor={colors.mutedForeground}
          keyboardType="phone-pad"
          value={recipientPhone}
          onChangeText={setRecipientPhone}
          textAlign="left"
        />
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>اكتب الرقم بصيغة دولية مع + ورمز الدولة.</Text>

        <FieldLabel label="نوع التقرير وصاحبه" icon="file-text" />
        <View style={styles.choiceRow}>
          <Choice label="الطوبار" selected={reportType === 'formwork_supervisor'} onPress={() => selectReportType('formwork_supervisor')} colors={colors} />
          <Choice label="الصب" selected={reportType === 'pour_supervisor'} onPress={() => selectReportType('pour_supervisor')} colors={colors} />
          <Choice label="المحاسب" selected={reportType === 'accountant'} onPress={() => selectReportType('accountant')} colors={colors} />
        </View>
        <View style={styles.userChoices}>
          {eligibleUsers.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => setReportUserId(item.id)}
              style={[styles.userChoice, { borderColor: reportUserId === item.id ? colors.primary : colors.border, backgroundColor: reportUserId === item.id ? colors.secondary : colors.background }]}
            >
              <Feather name="user" size={15} color={reportUserId === item.id ? colors.primary : colors.mutedForeground} />
              <Text style={[styles.userChoiceText, { color: colors.foreground }]}>{item.name}</Text>
            </Pressable>
          ))}
          {!eligibleUsers.length && <Text style={[styles.hint, { color: colors.destructive }]}>لا يوجد مستخدم نشط لهذا الدور.</Text>}
        </View>

        <FieldLabel label="دورية ووقت الإرسال" icon="clock" />
        <View style={styles.choiceRow}>
          <Choice label="يومي" selected={scheduleType === 'daily'} onPress={() => { setScheduleType('daily'); setScheduleDay('0'); }} colors={colors} />
          <Choice label="أسبوعي" selected={scheduleType === 'weekly'} onPress={() => { setScheduleType('weekly'); setScheduleDay('0'); }} colors={colors} />
          <Choice label="شهري" selected={scheduleType === 'monthly'} onPress={() => { setScheduleType('monthly'); setScheduleDay('1'); }} colors={colors} />
        </View>
        {scheduleType !== 'daily' && (
          <View style={styles.inlineInputRow}>
            <Text style={[styles.inlineLabel, { color: colors.foreground }]}>{scheduleType === 'weekly' ? 'رقم اليوم (الأحد 0)' : 'يوم الشهر (1–28)'}</Text>
            <TextInput
              style={[styles.smallInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]}
              value={scheduleDay}
              onChangeText={setScheduleDay}
              keyboardType="number-pad"
              textAlign="center"
            />
          </View>
        )}
        <View style={styles.inlineInputRow}>
          <Text style={[styles.inlineLabel, { color: colors.foreground }]}>الوقت بتوقيت عمّان</Text>
          <View style={styles.timeInputs}>
            <TextInput style={[styles.smallInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]} value={sendHour} onChangeText={setSendHour} keyboardType="number-pad" placeholder="08" placeholderTextColor={colors.mutedForeground} textAlign="center" />
            <Text style={[styles.timeSeparator, { color: colors.foreground }]}>:</Text>
            <TextInput style={[styles.smallInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]} value={sendMinute} onChangeText={setSendMinute} keyboardType="number-pad" placeholder="00" placeholderTextColor={colors.mutedForeground} textAlign="center" />
          </View>
        </View>

        <FieldLabel label="مدة التقرير" icon="calendar" />
        <View style={styles.choiceRow}>
          <Choice label="عدد أيام" selected={periodType === 'days'} onPress={() => setPeriodType('days')} colors={colors} />
          <Choice label="من آخر تقرير" selected={periodType === 'since_last'} onPress={() => setPeriodType('since_last')} colors={colors} />
        </View>
        {periodType === 'days' && (
          <View style={styles.inlineInputRow}>
            <Text style={[styles.inlineLabel, { color: colors.foreground }]}>عدد الأيام السابقة</Text>
            <TextInput style={[styles.smallInput, { backgroundColor: colors.background, color: colors.foreground, borderColor: colors.input }]} value={periodDays} onChangeText={setPeriodDays} keyboardType="number-pad" textAlign="center" />
          </View>
        )}

        <Pressable
          testID="save-whatsapp-report-settings"
          style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: pressed || saving ? 0.78 : 1 }]}
          onPress={submit}
          disabled={saving}
        >
          {saving ? <ActivityIndicator color={colors.primaryForeground} /> : <><Feather name="check" size={18} color={colors.primaryForeground} /><Text style={[styles.buttonText, { color: colors.primaryForeground }]}>حفظ إعداد التقرير</Text></>}
        </Pressable>
        <Pressable
          testID="send-whatsapp-report-now"
          style={({ pressed }) => [styles.testButton, { borderColor: colors.primary, opacity: pressed || sending ? 0.7 : 1 }]}
          onPress={onSendNow}
          disabled={sending}
        >
          {sending ? <ActivityIndicator color={colors.primary} /> : <><Feather name="send" size={17} color={colors.primary} /><Text style={[styles.testButtonText, { color: colors.primary }]}>إرسال تجريبي PDF الآن</Text></>}
        </Pressable>
      </View>

      <Text style={[styles.sectionTitle, { color: colors.foreground, marginTop: 20 }]}>سجل الإرسال</Text>
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        {deliveries.length ? deliveries.slice(0, 5).map((delivery) => {
          const sent = delivery.status === 'sent';
          return (
            <View key={delivery.id} style={[styles.deliveryRow, { borderBottomColor: colors.border }]}>
              <Feather name={sent ? 'check-circle' : delivery.status === 'failed' ? 'x-circle' : 'clock'} size={18} color={sent ? colors.primary : delivery.status === 'failed' ? colors.destructive : colors.mutedForeground} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.deliveryTitle, { color: colors.foreground }]}>{sent ? 'تم الإرسال' : delivery.status === 'failed' ? 'تعذر الإرسال' : 'قيد الإرسال'} · {delivery.periodFrom} — {delivery.periodTo}</Text>
                {delivery.errorMessage && <Text style={[styles.deliveryError, { color: colors.destructive }]} numberOfLines={2}>{delivery.errorMessage}</Text>}
              </View>
            </View>
          );
        }) : <Text style={[styles.hint, { color: colors.mutedForeground }]}>لا توجد عمليات إرسال بعد.</Text>}
      </View>
    </View>
  );
}

function FieldLabel({ label, icon }: { label: string; icon: keyof typeof Feather.glyphMap }) {
  const colors = useColors();
  return (
    <View style={styles.fieldLabel}>
      <Feather name={icon} size={15} color={colors.primary} />
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
    </View>
  );
}

function Choice({ label, selected, onPress, colors }: { label: string; selected: boolean; onPress: () => void; colors: ReturnType<typeof useColors> }) {
  return (
    <Pressable onPress={onPress} style={[styles.choice, { backgroundColor: selected ? colors.primary : colors.background, borderColor: selected ? colors.primary : colors.border }]}>
      <Text style={[styles.choiceText, { color: selected ? colors.primaryForeground : colors.foreground }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 32,
  },
  profileSection: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 32,
  },
  userName: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 20,
    marginBottom: 4,
  },
  userRole: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
    marginBottom: 4,
  },
  userUsername: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 14,
  },
  section: {
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  sectionTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
    marginBottom: 12,
  },
  card: {
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
  },
  panelLoading: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  reportHeader: {
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  reportHeaderIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportHeaderTitle: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 15,
  },
  reportHeaderSub: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 11,
    opacity: 0.86,
  },
  notice: {
    flexDirection: 'row',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    alignItems: 'flex-start',
  },
  noticeText: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
    flex: 1,
    lineHeight: 20,
  },
  fieldLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 20,
    marginBottom: 8,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 8,
  },
  choice: {
    flex: 1,
    borderWidth: 1,
    minHeight: 39,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  choiceText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
  userChoices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  userChoice: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  userChoiceText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
  hint: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 11,
    marginTop: 6,
    lineHeight: 18,
  },
  inlineInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  inlineLabel: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
    flex: 1,
  },
  smallInput: {
    width: 58,
    height: 40,
    borderWidth: 1,
    borderRadius: 8,
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 14,
    padding: 0,
  },
  timeInputs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeSeparator: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  },
  testButton: {
    height: 46,
    borderWidth: 1,
    borderRadius: 8,
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  testButtonText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 14,
  },
  deliveryRow: {
    flexDirection: 'row',
    gap: 9,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'flex-start',
  },
  deliveryTitle: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 11,
  },
  deliveryError: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 10,
    marginTop: 2,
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
    textAlign: 'center',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderWidth: 1,
    borderRadius: 16,
  },
  logoutText: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 16,
  }
});
