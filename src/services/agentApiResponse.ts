export async function readAgentResponse<T>(response: Response): Promise<T> {
  const data: unknown = await response.json().catch(() => null);
  const isObject = typeof data === 'object' && data !== null && !Array.isArray(data);

  if (!response.ok) {
    const error = isObject && 'error' in data ? data.error : null;
    throw new Error(typeof error === 'string' && error.trim() ? error : `Request failed (${response.status})`);
  }
  if (!isObject || Object.keys(data).length === 0) {
    throw new Error('The agent service returned an invalid response. Please try again.');
  }
  return data as T;
}
