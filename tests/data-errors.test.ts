import { describe, expect, it, vi } from 'vitest';
import { dataFailureMessage, reportDataFailure } from '../src/data-errors';

describe('safe data failure diagnostics', () => {
  it('logs only operation, HTTP status, and backend error code', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    reportDataFailure('property search', { status: 401, error: { code: '42501' } });

    expect(warning).toHaveBeenCalledWith('[Hilltop data]', {
      operation: 'property search',
      status: 401,
      code: '42501',
    });
    warning.mockRestore();
  });

  it('does not print the data warning in production', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv('DEV', false);
    try {
      reportDataFailure('featured properties', { status: 403, error: { code: '42501' } });
      expect(warning).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      warning.mockRestore();
    }
  });

  it.each([
    [{ status: 401, error: { code: '42501' } }, 'We could not access property search. Please retry, or contact support if this continues.'],
    [{ status: 403, error: { code: '42501' } }, 'We could not access property search. Please retry, or contact support if this continues.'],
    [{ status: 404, error: { code: 'PGRST202' } }, 'Property search is temporarily unavailable. Please try again later.'],
  ])('returns a clear message without exposing backend details', (result, message) => {
    expect(dataFailureMessage('property search', result)).toBe(message);
  });
});
