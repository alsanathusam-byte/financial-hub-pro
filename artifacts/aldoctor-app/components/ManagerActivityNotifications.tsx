import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  type AppStateStatus,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getListActivityFeedQueryKey,
  useListActivityFeed,
  type ActivityFeedResponse,
} from '@workspace/api-client-react';
import { useAuth } from '@/contexts/AuthContext';
import { useColors } from '@/hooks/useColors';

type ActivityEvent = ActivityFeedResponse['events'][number];

type CursorState = {
  storageKey: string;
  cursor: number | null;
  ready: boolean;
};

const POLL_INTERVAL_MS = 12_000;
const TOAST_DURATION_MS = 7_000;

export function ManagerActivityNotifications() {
  const { user } = useAuth();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const managerId = user?.role === 'manager' ? user.id : null;
  const storageKey = `manager-activity-cursor-v1:${managerId ?? 'none'}`;

  const [cursorState, setCursorState] = useState<CursorState>({
    storageKey: '',
    cursor: null,
    ready: false,
  });
  const [appState, setAppState] = useState<AppStateStatus>(AppState.currentState);
  const [queuedEvents, setQueuedEvents] = useState<ActivityEvent[]>([]);
  const [visibleEvent, setVisibleEvent] = useState<ActivityEvent | null>(null);
  const seenEventIds = useRef<Set<number>>(new Set());

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let cancelled = false;
    seenEventIds.current.clear();
    setQueuedEvents([]);
    setVisibleEvent(null);
    setCursorState({ storageKey, cursor: null, ready: false });

    if (managerId === null) return () => { cancelled = true; };

    AsyncStorage.getItem(storageKey)
      .then((storedValue) => {
        if (cancelled) return;
        const parsedCursor = storedValue === null ? null : Number(storedValue);
        const cursor = parsedCursor !== null && Number.isSafeInteger(parsedCursor) && parsedCursor >= 0
          ? parsedCursor
          : null;
        setCursorState({ storageKey, cursor, ready: true });
      })
      .catch((error: unknown) => {
        console.error('Unable to load manager activity cursor', error);
        if (!cancelled) setCursorState({ storageKey, cursor: null, ready: true });
      });

    return () => { cancelled = true; };
  }, [managerId, storageKey]);

  const cursorReady = cursorState.storageKey === storageKey && cursorState.ready;
  const cursor = cursorReady ? cursorState.cursor : null;
  const params = useMemo(
    () => ({ ...(cursor === null ? {} : { afterId: cursor }), limit: 50 }),
    [cursor],
  );
  const isForeground = appState === 'active';
  const { data } = useListActivityFeed(params, {
    query: {
      queryKey: getListActivityFeedQueryKey(params),
      enabled: managerId !== null && cursorReady && isForeground,
      refetchInterval: isForeground ? POLL_INTERVAL_MS : false,
      refetchIntervalInBackground: false,
      refetchOnMount: true,
      refetchOnWindowFocus: true,
    },
  });

  useEffect(() => {
    if (!data || !cursorReady || managerId === null) return;

    if (cursor === null) {
      setCursorState((current) => current.storageKey === storageKey
        ? { ...current, cursor: data.cursor }
        : current);
      AsyncStorage.setItem(storageKey, String(data.cursor)).catch((error: unknown) => {
        console.error('Unable to save manager activity cursor', error);
      });
      return;
    }

    const newEvents = data.events.filter((event) =>
      event.id > cursor &&
      (event.action === 'create' || event.action === 'update') &&
      !seenEventIds.current.has(event.id),
    );

    if (newEvents.length > 0) {
      newEvents.forEach((event) => seenEventIds.current.add(event.id));
      setQueuedEvents((current) => [...current, ...newEvents]);
    }

    if (data.cursor > cursor) {
      setCursorState((current) => current.storageKey === storageKey
        ? { ...current, cursor: data.cursor }
        : current);
      AsyncStorage.setItem(storageKey, String(data.cursor)).catch((error: unknown) => {
        console.error('Unable to save manager activity cursor', error);
      });
    }
  }, [cursor, cursorReady, data, managerId, storageKey]);

  useEffect(() => {
    if (visibleEvent || queuedEvents.length === 0) return;
    setVisibleEvent(queuedEvents[0] ?? null);
    setQueuedEvents((current) => current.slice(1));
  }, [queuedEvents, visibleEvent]);

  useEffect(() => {
    if (!visibleEvent || appState !== 'active') return;
    const timeout = setTimeout(() => setVisibleEvent(null), TOAST_DURATION_MS);
    return () => clearTimeout(timeout);
  }, [appState, visibleEvent]);

  if (!visibleEvent || managerId === null) return null;

  const event = visibleEvent;
  const actionLabel = event.action === 'create' ? 'تمت إضافة' : 'تم تعديل';
  const entityLabel = getEntityLabel(event.entityType);

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View
        style={[
          styles.banner,
          {
            top: insets.top + 64,
            backgroundColor: colors.card,
            borderColor: colors.primary,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="فتح سجل الحركات"
          testID="manager-activity-notification"
          onPress={() => {
            setVisibleEvent(null);
            router.push('/(manager)/logs');
          }}
          style={({ pressed }) => [styles.content, { opacity: pressed ? 0.8 : 1 }]}
        >
          <View style={styles.titleRow}>
            <Feather name="bell" size={17} color={colors.primary} />
            <Text style={[styles.title, { color: colors.foreground }]}>
              {actionLabel} {entityLabel}
            </Text>
          </View>
          <Text style={[styles.actor, { color: colors.foreground }]} numberOfLines={1}>
            بواسطة {event.userName}
          </Text>
          <Text style={[styles.description, { color: colors.mutedForeground }]} numberOfLines={2}>
            {event.description}
          </Text>
          <Text style={[styles.linkHint, { color: colors.primary }]}>اضغط لفتح سجل الحركات</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="إغلاق التنبيه"
          testID="dismiss-manager-activity-notification"
          onPress={() => setVisibleEvent(null)}
          style={styles.dismiss}
          hitSlop={8}
        >
          <Feather name="x" size={18} color={colors.mutedForeground} />
        </Pressable>
      </View>
    </View>
  );
}

function getEntityLabel(entityType: string): string {
  const labels: Record<string, string> = {
    user: 'مستخدم',
    project: 'مشروع',
    craftsman: 'صنايعي',
    formwork_entry: 'يومية طوبار',
    pour_entry: 'يومية صب',
    cost: 'مصروف',
    budget: 'ميزانية',
    payment: 'دفعة',
    supplier: 'مورد',
    supplier_payment: 'دفعة مورد',
    accountant_payment: 'دفعة محاسب',
    employee: 'موظف',
    employee_payment: 'دفعة راتب',
    warehouse_receipt: 'توريد مستودع',
    warehouse_issue: 'صرف مواد',
    cost_inquiry: 'استفسار مصروف',
  };
  return labels[entityType] ?? 'بيانات';
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderWidth: 1,
    borderRadius: 14,
    elevation: 7,
  },
  content: {
    paddingVertical: 13,
    paddingLeft: 42,
    paddingRight: 14,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 2,
  },
  title: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 14,
  },
  actor: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
  description: {
    fontFamily: 'Cairo_400Regular',
    fontSize: 12,
  },
  linkHint: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 11,
    marginTop: 2,
  },
  dismiss: {
    position: 'absolute',
    left: 11,
    top: 10,
    padding: 4,
  },
});