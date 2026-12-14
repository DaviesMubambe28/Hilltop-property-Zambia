import { describe, expect, it } from 'vitest';
import { safeStorageName, validateVerificationFile, verificationFileLimit, verificationReviewChoices } from '../src/verification';

describe('verification documents', () => {
  it('accepts supported documents within the storage limit', () => {
    expect(validateVerificationFile({ name: 'title.pdf', type: 'application/pdf', size: verificationFileLimit })).toBeNull();
  });
  it('rejects unsupported, empty and oversized files', () => {
    expect(validateVerificationFile({ name: 'script.svg', type: 'image/svg+xml', size: 100 })).toMatch(/PDF/);
    expect(validateVerificationFile({ name: 'empty.pdf', type: 'application/pdf', size: 0 })).toMatch(/between/);
    expect(validateVerificationFile({ name: 'large.pdf', type: 'application/pdf', size: verificationFileLimit + 1 })).toMatch(/between/);
  });
  it('normalises unsafe storage names', () => expect(safeStorageName('../../title deed (final).pdf')).toBe('.._.._title_deed__final_.pdf'));
});

describe('verification review choices', () => {
  it('keeps database status values for an open review', () => {
    expect(verificationReviewChoices('submitted')).toEqual(['submitted', 'under_review', 'approved', 'rejected', 'expired']);
    expect(verificationReviewChoices('under_review')).toEqual(['under_review', 'approved', 'rejected', 'expired']);
  });
  it('does not reopen completed reviews', () => {
    expect(verificationReviewChoices('approved')).toEqual(['approved']);
    expect(verificationReviewChoices('rejected')).toEqual(['rejected']);
    expect(verificationReviewChoices('expired')).toEqual(['expired']);
  });
});
