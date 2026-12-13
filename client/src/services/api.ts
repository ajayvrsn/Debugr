export async function api<T>(url: `/api/${string}`, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Debugr-Request', '1');
  const response = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  if (response.status === 204) return undefined as T;
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    throw new Error(typeof result?.error === 'string' ? result.error : 'The request could not be completed.');
  }
  return result as T;
}

export function post<T>(url: `/api/${string}`, input: unknown, signal?: AbortSignal) {
  return api<T>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal,
  });
}
