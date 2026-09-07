import { Image } from 'react-native';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';

const MAX_INVOICE_IMAGE_DIMENSION = 1800;
const INVOICE_IMAGE_COMPRESSION = 0.7;

type ImageDimensions = {
  width: number;
  height: number;
};

function getImageDimensions(uri: string): Promise<ImageDimensions | null> {
  return new Promise((resolve) => {
    Image.getSize(
      uri,
      (width, height) => resolve({ width, height }),
      () => resolve(null),
    );
  });
}

/**
 * Creates the only copy of an invoice image that is sent to the API and
 * retained in App Storage. Text remains readable while large phone originals
 * are not uploaded or kept.
 */
export async function prepareInvoiceImage(uri: string): Promise<{
  uri: string;
  base64: string;
  type: 'image/jpeg';
}> {
  const dimensions = await getImageDimensions(uri);
  const maxDimension = dimensions ? Math.max(dimensions.width, dimensions.height) : 0;
  const scale = maxDimension > MAX_INVOICE_IMAGE_DIMENSION
    ? MAX_INVOICE_IMAGE_DIMENSION / maxDimension
    : 1;
  const actions = dimensions && scale < 1
    ? [{
        resize: {
          width: Math.max(1, Math.round(dimensions.width * scale)),
          height: Math.max(1, Math.round(dimensions.height * scale)),
        },
      }]
    : [];

  const result = await manipulateAsync(uri, actions, {
    compress: INVOICE_IMAGE_COMPRESSION,
    format: SaveFormat.JPEG,
    base64: true,
  });
  if (!result.base64) {
    throw new Error('تعذر تجهيز صورة الفاتورة');
  }

  return {
    uri: result.uri,
    base64: result.base64,
    type: 'image/jpeg',
  };
}