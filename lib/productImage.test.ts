import { describe, it, expect } from 'vitest';
import { lowResImageResolution, pickOpenFoodFactsImage, thumbnailImageResolution, upgradeImageResolution } from './productImage';

describe('upgradeImageResolution', () => {
  it('raises OpenFoodFacts 100/200 thumbnails to 400px', () => {
    expect(
      upgradeImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.100.jpg'),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg');
    expect(
      upgradeImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg'),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg');
  });

  it('leaves 400px, full, and non-OFF URLs untouched', () => {
    const off400 = 'https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg';
    expect(upgradeImageResolution(off400)).toBe(off400);
    expect(upgradeImageResolution('https://cdn.example.com/photo.jpg')).toBe('https://cdn.example.com/photo.jpg');
    expect(upgradeImageResolution(undefined)).toBeUndefined();
  });
});

describe('thumbnailImageResolution', () => {
  it('downgrades 400/100 variants to the 200px variant', () => {
    expect(
      thumbnailImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg'),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg');
    expect(
      thumbnailImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.100.jpg'),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg');
  });

  it('leaves 200px, full, and unknown URLs untouched', () => {
    const off200 = 'https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg';
    expect(thumbnailImageResolution(off200)).toBe(off200);
    expect(thumbnailImageResolution('https://cdn.example.com/photo.jpg')).toBe('https://cdn.example.com/photo.jpg');
    expect(thumbnailImageResolution(undefined)).toBeUndefined();
  });
});

describe('lowResImageResolution', () => {
  it('downgrades 400/200 variants to the 100px variant', () => {
    expect(
      lowResImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg'),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.100.jpg');
    expect(
      lowResImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg'),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.100.jpg');
  });

  it('leaves local files and unknown URLs untouched', () => {
    expect(lowResImageResolution('file:///data/user/0/app/cache/photo.jpg')).toBe('file:///data/user/0/app/cache/photo.jpg');
    expect(lowResImageResolution('https://images.openfoodfacts.org/images/products/1/front_en.3.100.jpg')).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.100.jpg');
    expect(lowResImageResolution(undefined)).toBeUndefined();
  });
});

describe('pickOpenFoodFactsImage', () => {
  it('prefers the full front image over small and plain URLs', () => {
    expect(
      pickOpenFoodFactsImage({
        image_front_small_url: 'https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg',
        image_url: 'https://images.openfoodfacts.org/images/products/1/front_en.3.full.jpg',
        image_front_url: 'https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg',
      }),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg');
  });

  it('falls back to image_url and upgrades thumbnails', () => {
    expect(
      pickOpenFoodFactsImage({
        image_url: 'https://images.openfoodfacts.org/images/products/1/front_en.3.200.jpg',
      }),
    ).toBe('https://images.openfoodfacts.org/images/products/1/front_en.3.400.jpg');
  });

  it('returns undefined when the product has no image', () => {
    expect(pickOpenFoodFactsImage({})).toBeUndefined();
  });
});
