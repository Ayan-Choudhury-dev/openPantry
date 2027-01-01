// OpenFoodFacts image URL helpers. The API exposes 100/200px thumbnails and
// 400px/full variants of the same path; the product card and detail view are
// large enough that thumbnails look blurry on modern screens.

export function upgradeImageResolution(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\.(?:100|200)\.jpg$/i, '.400.jpg');
}

/** 200px variant for list thumbnails (40-64dp) to avoid decoding 400px bitmaps. */
export function thumbnailImageResolution(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\.(?:100|400)\.jpg$/i, '.200.jpg');
}

/** 100px variant used as a blurred stand-in/backdrop while the photo loads. */
export function lowResImageResolution(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\.(?:200|400)\.jpg$/i, '.100.jpg');
}

export function pickOpenFoodFactsImage(product: Record<string, unknown>): string | undefined {
  const raw =
    (product.image_front_url as string | undefined) ||
    (product.image_url as string | undefined) ||
    (product.image_front_small_url as string | undefined);
  return upgradeImageResolution(raw);
}
