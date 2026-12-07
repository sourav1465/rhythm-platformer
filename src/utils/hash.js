/**
 * File identity for persistence.
 *
 * High scores are stored per song. Using the file *name* would collide between
 * two different songs called "track01.mp3", so we hash the bytes instead.
 * Hashing is chunked through `crypto.subtle.digest`, which keeps multi-hundred
 * megabyte files out of a single allocation.
 */

/** SHA-256 of an ArrayBuffer, as lowercase hex. Falls back to a cheap hash. */
export async function hashBuffer(arrayBuffer) {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', arrayBuffer);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return cheapHash(new Uint8Array(arrayBuffer));
}

/** FNV-1a over bytes; used when WebCrypto is unavailable (http:// origins). */
export function cheapHash(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Short, stable key for storage: first 16 hex chars of the digest. */
export function shortId(hash) {
  return String(hash).slice(0, 16);
}
