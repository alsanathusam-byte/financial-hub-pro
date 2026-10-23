import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, Animated } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';

/** Skeleton placeholder shown while a screen's primary data loads. */
export function LoadingState({ rows = 4 }: { rows?: number }) {
  const colors = useColors();
  const pulse = useRef(new Animated.Value(0.45)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <View
      style={[styles.fill, { backgroundColor: colors.background, padding: 16 }]}
      accessibilityRole="progressbar"
      accessibilityLabel="جارٍ تحميل البيانات"
    >
      <Animated.View style={{ opacity: pulse }}>
        <View style={[styles.hero, { backgroundColor: colors.muted }]} />
        {Array.from({ length: rows }).map((_, i) => (
          <View key={i} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={[styles.dot, { backgroundColor: colors.muted }]} />
            <View style={{ flex: 1, gap: 8 }}>
              <View style={[styles.line, { width: '60%', backgroundColor: colors.muted }]} />
              <View style={[styles.line, { width: '35%', backgroundColor: colors.muted }]} />
            </View>
          </View>
        ))}
      </Animated.View>
      <Text style={[styles.loadingText, { color: colors.mutedForeground }]}>جارٍ تحميل البيانات...</Text>
    </View>
  );
}

function errorMessage(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'message' in error) {
    const m = (error as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) return m;
  }
  return undefined;
}

/** Full-screen error with a retry action. Never hides or clears data. */
export function ErrorState({ error, onRetry, title = 'تعذر تحميل البيانات' }: { error?: unknown; onRetry: () => void; title?: string }) {
  const colors = useColors();
  const detail = errorMessage(error);
  return (
    <View style={[styles.fill, styles.center, { backgroundColor: colors.background }]}>
      <View style={[styles.badge, { backgroundColor: colors.destructive + '14' }]}>
        <Feather name="wifi-off" size={28} color={colors.destructive} />
      </View>
      <Text style={[styles.title, { color: colors.foreground }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.mutedForeground }]}>
        تحقق من الاتصال بالإنترنت ثم أعد المحاولة. بياناتك المحفوظة لم تتأثر.
      </Text>
      {detail ? <Text style={[styles.detail, { color: colors.mutedForeground }]} numberOfLines={3}>{detail}</Text> : null}
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel="إعادة المحاولة"
        testID="retry-button"
        style={({ pressed }) => [styles.retry, { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 }]}
      >
        <Feather name="refresh-cw" size={18} color={colors.primaryForeground} />
        <Text style={[styles.retryText, { color: colors.primaryForeground }]}>إعادة المحاولة</Text>
      </Pressable>
    </View>
  );
}

/** Inline composed empty state for lists. */
export function EmptyState({ icon = 'inbox', title, hint }: { icon?: React.ComponentProps<typeof Feather>['name']; title: string; hint?: string }) {
  const colors = useColors();
  return (
    <View style={[styles.empty, { borderColor: colors.border }]}>
      <View style={[styles.badge, { backgroundColor: colors.secondary, width: 52, height: 52, borderRadius: 26 }]}>
        <Feather name={icon} size={22} color={colors.mutedForeground} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{title}</Text>
      {hint ? <Text style={[styles.body, { color: colors.mutedForeground, marginBottom: 0 }]}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center', padding: 28 },
  hero: { height: 110, borderRadius: 16, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10 },
  dot: { width: 40, height: 40, borderRadius: 20 },
  line: { height: 10, borderRadius: 5 },
  loadingText: { fontFamily: 'Cairo_400Regular', fontSize: 13, textAlign: 'center', marginTop: 8 },
  badge: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  title: { fontFamily: 'Cairo_700Bold', fontSize: 18, textAlign: 'center', marginBottom: 6 },
  body: { fontFamily: 'Cairo_400Regular', fontSize: 14, textAlign: 'center', lineHeight: 22, marginBottom: 8 },
  detail: { fontFamily: 'Cairo_400Regular', fontSize: 12, textAlign: 'center', marginBottom: 8 },
  retry: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 24, borderRadius: 12, marginTop: 10 },
  retryText: { fontFamily: 'Cairo_700Bold', fontSize: 15 },
  empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20, borderWidth: 1, borderStyle: 'dashed', borderRadius: 16 },
  emptyTitle: { fontFamily: 'Cairo_700Bold', fontSize: 15, textAlign: 'center', marginBottom: 4 },
});
