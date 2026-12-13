import { describe, expect, it } from 'vitest';
import { canDisplayPublishedProperty, hasValidPrimaryPhoto, validateListingCompleteness } from '../src/property-completeness';

describe('property photo completeness', () => {
  it('flags an empty photo list and invalid paths', () => {
    expect(hasValidPrimaryPhoto([])).toBe(false);
    expect(hasValidPrimaryPhoto([{ storage_path: '', is_primary: true }])).toBe(false);
    expect(hasValidPrimaryPhoto([{ storage_path: '../missing.jpg', is_primary: true }])).toBe(false);
  });

  describe('listing completeness', () => {
    const complete = {
      reference: 'HILLTOP-001',
      title: 'Three bedroom family house in Lusaka',
      listing_type: 'sale',
      property_type: { name: 'House', slug: 'house' },
      price: 2_500_000,
      currency: 'ZMW',
      location: { name: 'Roma, Lusaka', slug: 'roma' },
      address: 'Roma residential area',
      description: 'A complete description that provides enough factual detail for a buyer to understand the property, location and available features.',
      agent: { name: 'Hilltop Agent', phone: '+260979972019', email: 'admin@hilltopproperties.co.zm' },
      images: [{ storage_path: 'property/house.jpg', is_primary: true }],
      latitude: -15.4,
      longitude: 28.3,
      verification_status: 'verified',
      verification_level: 'documents_checked',
    };

    it('allows public browsing with a known city and the company contact fallback', () => {
      const published = { ...complete, location: { name: 'Lusaka', slug: 'lusaka' }, address: null, agent: null };
      expect(validateListingCompleteness(published).missing).toEqual(['Contact route']);
      expect(canDisplayPublishedProperty(published)).toBe(true);
    });

    it('accepts a selected city without a separate address, matching database publication', () => {
      const listing = { ...complete, location: { name: 'Lusaka', slug: 'lusaka' }, address: null };
      expect(validateListingCompleteness(listing).publishable).toBe(true);
      expect(validateListingCompleteness(listing).missing).not.toContain('Location');
    });

    it('supports an honest missing-photo state but rejects missing identity or location', () => {
      expect(canDisplayPublishedProperty({ ...complete, images: [] })).toBe(true);
      expect(canDisplayPublishedProperty({ ...complete, title: '' })).toBe(false);
      expect(canDisplayPublishedProperty({ ...complete, location: null })).toBe(false);
      expect(canDisplayPublishedProperty({ ...complete, currency: '' })).toBe(false);
    });

    it('publishes a complete listing and reports soft warnings', () => {
      const result = validateListingCompleteness(complete);
      expect(result.publishable).toBe(true);
      expect(result.score).toBeGreaterThanOrEqual(90);
      expect(result.warnings).toContain('Fewer than 8 images');
    });

    it('does not lower the admin posting score for optional map or verification details', () => {
      const listing = { ...complete, images: Array.from({ length: 8 }, (_, index) => ({
        storage_path: `property/photo-${index}.jpg`, is_primary: index === 0,
      })), latitude: null, longitude: null, verification_status: 'unverified' };
      const adminResult = validateListingCompleteness(listing, { recommendMapAndVerification: false });
      expect(adminResult.publishable).toBe(true);
      expect(adminResult.warnings).toEqual([]);
      expect(adminResult.score).toBe(100);
      expect(validateListingCompleteness(listing).warnings).toEqual(['No map coordinates', 'No verification level']);
    });

    it('uses the database publication description threshold and a real agent contact route', () => {
      const listing = { ...complete, description: 'Short description.' };
      expect(validateListingCompleteness(listing).missing).toContain('Description of at least 20 characters');
      expect(validateListingCompleteness({ ...listing, description: 'A useful description of this home.' }).missing).not.toContain('Description of at least 20 characters');
      expect(validateListingCompleteness({ ...complete, agent: { name: 'Agent', phone: null, email: null } }).missing).toContain('Contact route');
    });

    it('blocks missing required fields and allows explicit price on request', () => {
      const result = validateListingCompleteness({
        ...complete,
        title: '',
        reference: '',
        price: null,
        description: 'Short',
        location: null,
        agent: null,
        images: [],
      });
      expect(result.publishable).toBe(false);
      expect(result.missing).toEqual(expect.arrayContaining([
        'Title',
        'Reference ID',
        'Location',
        'At least 1 valid image',
        'Description of at least 20 characters',
        'Contact route',
      ]));
    });
  });

  it('requires a valid primary photo record', () => {
    expect(hasValidPrimaryPhoto([{ storage_path: 'property/photo.jpg', is_primary: false }])).toBe(false);
    expect(hasValidPrimaryPhoto([{ storage_path: 'property/photo.jpg', is_primary: true }])).toBe(true);
  });
});
