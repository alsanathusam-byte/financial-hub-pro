import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  LayoutChangeEvent,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';

type InvoiceImageViewerProps = {
  visible: boolean;
  images: string[] | null;
  initialIndex: number;
  colors: any;
  onIndexChange: (index: number) => void;
  onClose: () => void;
};

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.5;
const SWIPE_THRESHOLD = 56;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function distanceBetweenTouches(touches: Array<{ pageX: number; pageY: number }>): number {
  if (touches.length < 2) return 0;
  const [first, second] = touches;
  return Math.hypot(second.pageX - first.pageX, second.pageY - first.pageY);
}

export function InvoiceImageViewer({
  visible,
  images,
  initialIndex,
  colors,
  onIndexChange,
  onClose,
}: InvoiceImageViewerProps) {
  const scale = useRef(new Animated.Value(MIN_ZOOM)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const scaleRef = useRef(MIN_ZOOM);
  const translateRef = useRef({ x: 0, y: 0 });
  const pinchStartDistance = useRef(0);
  const pinchStartScale = useRef(MIN_ZOOM);
  const panStartOffset = useRef({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [surfaceSize, setSurfaceSize] = useState({ width: 0, height: 0 });
  const imagesRef = useRef(images);
  const indexRef = useRef(initialIndex);
  const onIndexChangeRef = useRef(onIndexChange);

  useEffect(() => {
    imagesRef.current = images;
    indexRef.current = initialIndex;
    onIndexChangeRef.current = onIndexChange;
  }, [images, initialIndex, onIndexChange]);

  const resetTransform = (animated = true) => {
    scaleRef.current = MIN_ZOOM;
    translateRef.current = { x: 0, y: 0 };
    setZoom(MIN_ZOOM);
    if (animated) {
      Animated.parallel([
        Animated.spring(scale, { toValue: MIN_ZOOM, useNativeDriver: true }),
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true }),
      ]).start();
    } else {
      scale.setValue(MIN_ZOOM);
      translateX.setValue(0);
      translateY.setValue(0);
    }
  };

  useEffect(() => {
    if (visible) resetTransform(false);
  }, [visible, initialIndex, images]);

  const changeZoom = (nextZoom: number) => {
    const boundedZoom = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    scaleRef.current = boundedZoom;
    setZoom(boundedZoom);
    if (boundedZoom === MIN_ZOOM) {
      translateRef.current = { x: 0, y: 0 };
      Animated.parallel([
        Animated.spring(scale, { toValue: MIN_ZOOM, useNativeDriver: true }),
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true }),
        Animated.spring(translateY, { toValue: 0, useNativeDriver: true }),
      ]).start();
      return;
    }
    Animated.spring(scale, { toValue: boundedZoom, useNativeDriver: true }).start();
  };

  const moveToAdjacentImage = (direction: 'previous' | 'next') => {
    const currentImages = imagesRef.current;
    if (!currentImages || currentImages.length < 2) return;
    const nextIndex = direction === 'next'
      ? (indexRef.current + 1) % currentImages.length
      : (indexRef.current - 1 + currentImages.length) % currentImages.length;
    onIndexChangeRef.current(nextIndex);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const touches = (event.nativeEvent as { touches?: Array<{ pageX: number; pageY: number }> }).touches ?? [];
        const distance = distanceBetweenTouches(touches);
        pinchStartDistance.current = distance;
        pinchStartScale.current = scaleRef.current;
        panStartOffset.current = { ...translateRef.current };
      },
      onPanResponderMove: (event, gestureState) => {
        const touches = (event.nativeEvent as { touches?: Array<{ pageX: number; pageY: number }> }).touches ?? [];
        if (touches.length >= 2) {
          const currentDistance = distanceBetweenTouches(touches);
          if (pinchStartDistance.current === 0) {
            pinchStartDistance.current = currentDistance;
            pinchStartScale.current = scaleRef.current;
          }
          if (currentDistance > 0 && pinchStartDistance.current > 0) {
            const nextZoom = clamp(
              pinchStartScale.current * (currentDistance / pinchStartDistance.current),
              MIN_ZOOM,
              MAX_ZOOM,
            );
            scaleRef.current = nextZoom;
            setZoom(Number(nextZoom.toFixed(1)));
            scale.setValue(nextZoom);
            if (nextZoom === MIN_ZOOM) {
              translateRef.current = { x: 0, y: 0 };
              translateX.setValue(0);
              translateY.setValue(0);
            }
          }
          return;
        }

        if (pinchStartDistance.current > 0) return;

        if (scaleRef.current > MIN_ZOOM) {
          const nextX = panStartOffset.current.x + gestureState.dx;
          const nextY = panStartOffset.current.y + gestureState.dy;
          translateRef.current = { x: nextX, y: nextY };
          translateX.setValue(nextX);
          translateY.setValue(nextY);
        }
      },
      onPanResponderRelease: (_event, gestureState) => {
        const wasPinching = pinchStartDistance.current > 0;
        pinchStartDistance.current = 0;
        if (wasPinching || scaleRef.current > MIN_ZOOM) return;

        if (
          imagesRef.current &&
          imagesRef.current.length > 1 &&
          Math.abs(gestureState.dx) > SWIPE_THRESHOLD &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy)
        ) {
          moveToAdjacentImage(gestureState.dx > 0 ? 'previous' : 'next');
        }
      },
      onPanResponderTerminate: () => {
        pinchStartDistance.current = 0;
      },
    }),
  ).current;

  const handleSurfaceLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSurfaceSize({ width, height });
  };

  const handleClose = () => {
    resetTransform(false);
    onClose();
  };

  const currentImage = images?.[initialIndex];

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.viewer, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.foreground }]}>
              صور الفاتورة {images && images.length > 1 ? `(${initialIndex + 1}/${images.length})` : ''}
            </Text>
            <Pressable
              accessibilityLabel="إغلاق عارض صور الفاتورة"
              onPress={handleClose}
              hitSlop={8}
            >
              <Feather name="x" size={22} color={colors.foreground} />
            </Pressable>
          </View>

          <View
            style={styles.imageSurface}
            onLayout={handleSurfaceLayout}
            {...panResponder.panHandlers}
            accessibilityLabel="صورة الفاتورة، اسحب للتنقل أو التحريك واضغط بإصبعين للتكبير"
          >
            {currentImage && (
              <Animated.Image
                source={{ uri: currentImage }}
                style={[
                  styles.image,
                  {
                    width: surfaceSize.width || '100%',
                    height: surfaceSize.height || '100%',
                    transform: [
                      { translateX },
                      { translateY },
                      { scale },
                    ],
                  },
                ]}
                resizeMode="contain"
              />
            )}
          </View>

          <View style={styles.controls}>
            <Pressable
              accessibilityLabel="تصغير صورة الفاتورة"
              accessibilityRole="button"
              testID="invoice-viewer-zoom-out"
              disabled={zoom <= MIN_ZOOM}
              onPress={() => changeZoom(zoom - ZOOM_STEP)}
              style={[styles.controlButton, { backgroundColor: colors.primary + '1A', opacity: zoom <= MIN_ZOOM ? 0.45 : 1 }]}
            >
              <Feather name="minus" size={20} color={colors.primary} />
            </Pressable>
            <Pressable
              accessibilityLabel="إعادة ملاءمة صورة الفاتورة"
              accessibilityRole="button"
              testID="invoice-viewer-zoom-reset"
              onPress={() => resetTransform()}
              style={[styles.zoomLabel, { borderColor: colors.border }]}
            >
              <Text style={[styles.zoomText, { color: colors.foreground }]}>{Math.round(zoom * 100)}%</Text>
            </Pressable>
            <Pressable
              accessibilityLabel="تكبير صورة الفاتورة"
              accessibilityRole="button"
              testID="invoice-viewer-zoom-in"
              disabled={zoom >= MAX_ZOOM}
              onPress={() => changeZoom(zoom + ZOOM_STEP)}
              style={[styles.controlButton, { backgroundColor: colors.primary + '1A', opacity: zoom >= MAX_ZOOM ? 0.45 : 1 }]}
            >
              <Feather name="plus" size={20} color={colors.primary} />
            </Pressable>
          </View>

          {images && images.length > 1 && (
            <View style={styles.navigation}>
              <Pressable
                accessibilityLabel="الصورة السابقة"
                accessibilityRole="button"
                style={[styles.controlButton, { backgroundColor: colors.primary + '1A' }]}
                onPress={() => moveToAdjacentImage('previous')}
              >
                <Feather name="chevron-right" size={22} color={colors.primary} />
              </Pressable>
              <Pressable
                accessibilityLabel="الصورة التالية"
                accessibilityRole="button"
                style={[styles.controlButton, { backgroundColor: colors.primary + '1A' }]}
                onPress={() => moveToAdjacentImage('next')}
              >
                <Feather name="chevron-left" size={22} color={colors.primary} />
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: '#000000B8',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
  },
  viewer: {
    width: '100%',
    maxWidth: 560,
    borderRadius: 16,
    padding: 14,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: {
    fontFamily: 'Cairo_700Bold',
    fontSize: 18,
  },
  imageSurface: {
    width: '100%',
    height: 460,
    borderRadius: 10,
    backgroundColor: '#00000012',
    overflow: 'hidden',
  },
  image: {
    position: 'absolute',
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  navigation: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    marginTop: 12,
  },
  controlButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  zoomLabel: {
    minWidth: 62,
    height: 36,
    borderWidth: 1,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  zoomText: {
    fontFamily: 'Cairo_600SemiBold',
    fontSize: 12,
  },
});