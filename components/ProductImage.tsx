import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { lowResImageResolution } from '@/lib/productImage';

/**
 * Product photo that fills its container even when the source is letterboxed:
 * a blurred low-resolution copy sits behind the sharp, `contain`-fitted image.
 * While the sharp image loads, the blurred low-res copy is the stand-in.
 */
export function ProductImage({
  uri,
  style,
  recyclingKey,
}: {
  uri: string;
  style?: StyleProp<ViewStyle>;
  recyclingKey?: string;
}) {
  const backdropUri = lowResImageResolution(uri) ?? uri;

  return (
    <View style={[{ overflow: 'hidden' }, style]}>
      <ExpoImage
        source={{ uri: backdropUri }}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        blurRadius={20}
        cachePolicy="memory-disk"
        recyclingKey={recyclingKey ? `${recyclingKey}:backdrop` : undefined}
      />
      <ExpoImage
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
        cachePolicy="memory-disk"
        recyclingKey={recyclingKey}
      />
    </View>
  );
}
