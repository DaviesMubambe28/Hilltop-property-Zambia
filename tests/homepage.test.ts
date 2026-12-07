import { describe, expect, it } from 'vitest';
import { propertyGridLayout, uniqueHomepageIds } from '../src/homepage';

describe('homepage listing uniqueness', () => {
  it('excludes every featured id from the new-this-week collection', () => {
    expect(uniqueHomepageIds(['a', 'b'], ['b', 'c', 'c', 'd'])).toEqual(['c', 'd']);
  });

  it('does not remove any collection item when none are featured', () => {
    expect(uniqueHomepageIds(['a'], ['b', 'c'])).toEqual(['b', 'c']);
  });
});

describe('adaptive property grid layout', () => {
  it.each([
    [0, 'empty'],
    [1, 'single'],
    [2, 'pair'],
    [3, 'standard'],
    [8, 'standard'],
  ] as const)('maps %i properties to the %s composition', (count, layout) => {
    expect(propertyGridLayout(count)).toBe(layout);
  });
});
