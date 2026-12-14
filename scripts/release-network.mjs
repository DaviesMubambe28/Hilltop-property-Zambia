const transientStatus = status => status === 429 || status >= 500 && status <= 599;
const transientError = error => error?.name === 'TimeoutError' || error instanceof TypeError;

export async function fetchReleaseResource(fetcher, url, options, {stage, timeoutMs = 15000, attempts = 3, log = console.info}) {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const started = performance.now();
    try {
      const signal = options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs);
      const response = await fetcher(url, {...options, signal});
      log(`${stage}: HTTP ${response.status} in ${Math.round(performance.now() - started)} ms (attempt ${attempt}/${attempts})`);
      if (!transientStatus(response.status) || attempt === attempts) return response;
    } catch (error) {
      log(`${stage}: ${error?.name ?? 'Error'} in ${Math.round(performance.now() - started)} ms (attempt ${attempt}/${attempts})`);
      if (!transientError(error) || attempt === attempts) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(2000, 250 * 2 ** (attempt - 1))));
  }
}
