import { describe, expect, it } from 'vitest';
import { publicMapCoordinates } from '../src/property-map';
import { mapPriceLabel } from '../src/map-price';

describe('public property map coordinates', () => {
  it('uses only shared location coordinates', () => expect(publicMapCoordinates({ latitude: -15.9, longitude: 28.9, location: { latitude: -15.416789, longitude: 28.283456 } } as never)).toEqual([-15.42, 28.28]));
  it('ignores exact property coordinates when no public location point exists', () => expect(publicMapCoordinates({ latitude: -15.9, longitude: 28.9, location: null } as never)).toBeNull());
});

describe('map price labels', () => {
  it('preserves the listing currency and avoids inventing missing prices', () => {
    expect(mapPriceLabel({ price: 4_850_000, currency: 'ZMW', price_period: null })).toBe('K4.9M');
    expect(mapPriceLabel({ price: 250_000, currency: 'USD', price_period: null })).toBe('US$250K');
    expect(mapPriceLabel({ price: 28_000, currency: 'ZMW', price_period: 'month' })).toBe('K28K/mo');
    expect(mapPriceLabel({ price: null, currency: 'ZMW', price_period: null })).toBe('Ask for price');
  });
});
