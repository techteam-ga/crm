/**
 * Tiny browser-side GET cache with in-flight de-duplication (Stream E). Module-level, so it lives for the tab's session and is shared by every
 * component: two components asking for the same key at once share ONE request, and a repeat within `ttlMs` is served from memory.
 * Only successful results are cached; a failure is never cached (the next call retries). Never cache anything secret here.
 *
 *   cachedGet(key, fn, ttlMs)      -> the cached / in-flight / fresh value of fn()
 *   peekCached(key)                -> the cached value if still fresh, else undefined (no request)
 *   invalidateCached(keyOrPrefix)  -> drop one key, or every key starting with the prefix when it ends with "*"
 */
type Entry = { at: number; ttl: number; value: unknown };
const done = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();

export function cachedGet<T>(key: string, fn: () => Promise<T>, ttlMs: number): Promise<T> {
  const hit = done.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.value as T);
  const running = inflight.get(key);
  if (running) return running as Promise<T>;
  const p = fn().then(
    (value) => {
      // an invalidation while this request was running wins: do not store a result it already declared stale
      if (inflight.get(key) === p) done.set(key, { at: Date.now(), ttl: ttlMs, value });
      inflight.delete(key);
      return value;
    },
    (err: unknown) => {
      if (inflight.get(key) === p) inflight.delete(key);
      throw err;
    },
  );
  inflight.set(key, p);
  return p;
}

export function peekCached<T>(key: string): T | undefined {
  const hit = done.get(key);
  return hit && Date.now() - hit.at < hit.ttl ? (hit.value as T) : undefined;
}

export function invalidateCached(keyOrPrefix: string) {
  const prefix = keyOrPrefix.endsWith("*") ? keyOrPrefix.slice(0, -1) : null;
  for (const m of [done, inflight] as Map<string, unknown>[])
    for (const k of [...m.keys()]) if (prefix === null ? k === keyOrPrefix : k.startsWith(prefix)) m.delete(k);
}

/** Test-only: forget everything. */
export function clearFetchCache() {
  done.clear();
  inflight.clear();
}
