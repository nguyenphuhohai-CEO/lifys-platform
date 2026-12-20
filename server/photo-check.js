// Contrôle photo par un service externe optionnel (PHOTO_MODERATION_URL).
// Le service reçoit l'image brute en POST et répond { "flagged": true|false }.
// Sans URL configurée, ou si le service est injoignable, la photo est acceptée.
export function createPhotoChecker({ url = '', key = '', timeoutMs = 4000, fetchImpl = globalThis.fetch } = {}) {
  return async function isPhotoAllowed(buffer) {
    if (!url) return true;
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
        },
        body: buffer,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) return true;
      const result = await response.json();
      return result?.flagged !== true;
    } catch {
      return true;
    }
  };
}
