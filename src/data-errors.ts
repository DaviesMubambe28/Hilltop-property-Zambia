export interface DataFailureResult {
  status?: number;
  error: { code?: string | null } | null;
}

export function reportDataFailure(operation: string, result: DataFailureResult): void {
  if (!import.meta.env.DEV || !result.error) return;
  console.warn('[Hilltop data]', {
    operation,
    status: result.status ?? null,
    code: result.error.code ?? 'unknown',
  });
}

export function dataFailureMessage(operation: string, result: DataFailureResult): string {
  if (result.error?.code === 'PGRST202' && operation === 'property search') {
    return 'Property search is temporarily unavailable. Please try again later.';
  }
  if (result.status === 401 || result.status === 403 || result.error?.code === '42501') {
    return `We could not access ${operation}. Please retry, or contact support if this continues.`;
  }
  return `We could not load ${operation}. Please try again.`;
}
