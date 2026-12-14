import type { Property } from './types';

/** Compact marker labels preserve the listing's original currency. */
export function mapPriceLabel(property: Pick<Property, 'price' | 'currency' | 'price_period'>): string {
  if (property.price === null || !Number.isFinite(property.price)) return 'Ask for price';
  const amount = new Intl.NumberFormat('en-ZM', { notation: 'compact', maximumFractionDigits: 1 }).format(property.price);
  const period = property.price_period === 'month' ? '/mo' : property.price_period === 'week' ? '/wk' : property.price_period === 'year' ? '/yr' : '';
  return `${property.currency === 'ZMW' ? 'K' : property.currency === 'USD' ? 'US$' : `${property.currency} `}${amount}${period}`;
}
