import { describe, expect, it } from 'vitest';
import { propertyFacts, propertyPrice, renderPropertyCard, renderPropertyPriceMarkup, verificationBadge } from '../src/property-presentation';
import { demoProperty } from '../src/demo-property';

describe('category-aware property presentation', () => {
  it('renders same-origin demonstration images immediately while retaining hydration metadata', () => {
    const markup = renderPropertyCard(demoProperty, true, true, false, true);
    expect(markup).toContain('src="/assets/hero-villa.webp"');
    expect(markup).toContain('data-storage-path="/assets/hero-villa.webp"');
    expect(markup).not.toContain('Loading photograph');
  });

  it('renders one temporary loading state for images that still require resolution', () => {
    const markup = renderPropertyCard({
      ...demoProperty,
      images: [{
        storage_path: 'properties/example/remote.webp',
        alt_text: 'Example property',
        is_primary: true,
        position: 0,
      }],
    }, true, true, false, true);
    expect(markup.match(/property-image-loading/g)).toHaveLength(1);
    expect(markup.match(/Loading photograph/g)).toHaveLength(1);
  });

  it('discloses an unknown rental period instead of inventing monthly terms', () => {
    const markup = renderPropertyPriceMarkup({ ...demoProperty, listing_type: 'rent', price_period: null });
    expect(markup).toContain('Rental period on enquiry');
    expect(markup).toContain('ZMW 4,850,000');
    expect(markup).not.toContain('/ month');
    expect(renderPropertyPriceMarkup({ ...demoProperty, listing_type: 'rent', price_period: 'month' })).toContain('/ month');
  });
  it.each([
    ['house', 'House', ['Bedrooms', 'Bathrooms']],
    ['apartment', 'Apartment', ['Bedrooms', 'Bathrooms']],
    ['plot', 'Plot', ['Land area']],
    ['farm', 'Farm', ['Land area']],
    ['commercial', 'Commercial', ['Floor area', 'Washrooms', 'Land area']],
    ['land', 'Land', ['Land area']],
  ])('renders the expected facts for %s listings', (slug, name, expectedLabels) => {
    const facts = propertyFacts({
      ...demoProperty,
      property_type: { slug, name },
    });
    expect(facts.map(fact => fact.label)).toEqual(expect.arrayContaining(expectedLabels));
  });
  it('never presents bedrooms or washrooms as land specifications', () => {
    const facts = propertyFacts({ ...demoProperty, property_type: { slug: 'plot', name: 'Plot' }, land_size: 0, bedrooms: 0 });
    expect(facts).toContainEqual({ label: 'Land area', value: '0 m²' });
    expect(facts.some(fact => /bed|bath|washroom/i.test(fact.label))).toBe(false);
  });
  it('separates commercial floor area from residential room counts', () => {
    const facts = propertyFacts({ ...demoProperty, property_type: { slug: 'office', name: 'Office' } });
    expect(facts).toContainEqual({ label: 'Floor area', value: '310 m²' });
    expect(facts.some(fact => fact.label === 'Bedrooms')).toBe(false);
  });
  it('distinguishes missing data from a supplied zero', () => {
    expect(propertyFacts({ ...demoProperty, bedrooms: null })).not.toContainEqual({ label: 'Bedrooms', value: 'Not provided' });
    expect(propertyFacts({ ...demoProperty, bedrooms: null })).not.toContainEqual(expect.objectContaining({ label: 'Bedrooms' }));
    expect(propertyFacts({ ...demoProperty, bedrooms: 0 })).toContainEqual({ label: 'Bedrooms', value: '0' });
  });
  it('omits unavailable room and area facts instead of publishing placeholders', () => {
    const facts = propertyFacts({ ...demoProperty, bedrooms: null, bathrooms: null, land_size: null, floor_size: null });
    expect(facts).toEqual([]);
  });
  it('uses only land facts for land listings and hides missing measurements', () => {
    const facts = propertyFacts({
      ...demoProperty,
      property_type: { slug: 'plot', name: 'Plot' },
      bedrooms: 3,
      bathrooms: 2,
      land_size: null,
      floor_size: null,
    });
    expect(facts).toEqual([]);
  });
  it('includes the period in rent and preserves price on enquiry', () => {
    expect(propertyPrice({ ...demoProperty, price_period: 'month' })).toContain('/ month');
    expect(propertyPrice({ ...demoProperty, price: null })).toBe('Price on request');
  });
});

it('labels kwacha and US dollars explicitly and preserves fractional prices', () => {
  expect(propertyPrice({ ...demoProperty, currency: 'ZMW', price: 6500.5 })).toBe('K6,500.5');
  expect(propertyPrice({ ...demoProperty, currency: 'USD', price: 1500000 })).toBe('US$1,500,000');
});

it('renders a reference card with one detail action and a separate save control', () => {
  const card = renderPropertyCard(demoProperty, false, true);
  expect(card).toContain('hp-reference-card');
  expect(card).toContain('Demo Advisor — Lusaka');
  expect(card).toContain('ZMW 4,850,000');
  expect(card).toContain('data-save=');
  expect(card).toContain('data-save-slug=');
  expect(card).toContain('View property');
  expect(card).not.toContain('data-compare=');
  expect(card).not.toContain('WhatsApp');
  expect(card).toContain('Featured');
});

it('renders only explicitly defined verification levels', () => {
  expect(verificationBadge('documents_checked', 'verified')?.title).toContain('Documents checked');
  expect(verificationBadge('inspected_by_hilltop', 'verified')?.title).toContain('Inspected by Hilltop');
  expect(verificationBadge(undefined, 'verified')).toBeNull();
});

it('does not invent agents, portraits or a featured label for incomplete listings', () => {
  const card = renderPropertyCard({ ...demoProperty, agent: null, is_featured: false, price: null, images: [] });
  expect(card).toContain('Hilltop Properties');
  expect(card).toContain('Price on request');
  expect(card).not.toContain('data-request-price=');
  expect(card).toContain('>HP</span>');
  expect(card).toContain('/contact.html?property=');
  expect(card).not.toContain('hp-reference-featured');
  expect(card).toContain('House image unavailable');
  expect(card).not.toContain('Not yet available');
});

it('escapes agent names before inserting them in property cards', () => {
  const card = renderPropertyCard({ ...demoProperty, agent: { name: '<script>alert(1)</script>', phone: null, email: null } });
  expect(card).not.toContain('<script>');
  expect(card).toContain('&lt;script&gt;');
});

it('uses the Hilltop enquiry fallback when the assigned agent is not public', () => {
  const card = renderPropertyCard({ ...demoProperty, agent: {
    name: 'Private Agent', phone: '+260979972019', email: 'private@example.invalid',
    public_card_visible: false,
  } });
  expect(card).not.toContain('Private Agent');
  expect(card).not.toContain('private@example.invalid');
  expect(card).toContain('Hilltop Properties');
  expect(card).toContain('/contact.html?property=');
});

it('shows a published assigned agent photograph beside the agent name', () => {
  const photoPath = 'avatars/20000000-0000-4000-8000-000000000005/30000000-0000-4000-8000-000000000005.webp';
  const card = renderPropertyCard({ ...demoProperty, agent: {
    name: 'Mwamba Chanda', title: 'Property Consultant', phone: '+260979972019', email: null,
    photo_path: photoPath, public_card_visible: true,
  } });
  expect(card).toContain(`data-agent-photo="${photoPath}"`);
  expect(card).toContain('<strong>Mwamba Chanda</strong>');
  expect(card).toContain('Property Consultant');
  expect(card).not.toContain('Hilltop Properties</strong>');
});
