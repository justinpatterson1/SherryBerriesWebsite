"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Fetch one page of an admin list from `url`, refetching whenever it changes.
 *
 * The last page stays on screen while the next one loads, so flipping pages
 * dims the table instead of blanking it. A response for a URL that is no
 * longer current is dropped, so a slow page 2 can't land on top of page 3.
 */
export function useAdminPage<T>(url: string) {
  const [result, setResult] = useState<{ url: string; data: T | null; failed: boolean } | null>(
    null,
  );
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal, cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<T>) : Promise.reject()))
      .then((data) => setResult({ url, data, failed: false }))
      .catch(() => {
        if (!ctrl.signal.aborted) setResult((prev) => ({ url, data: prev?.data ?? null, failed: true }));
      });
    return () => ctrl.abort();
  }, [url, nonce]);

  /** Patch the rows on screen after an action, without a refetch. */
  const update = useCallback((fn: (data: T) => T) => {
    setResult((prev) => (prev?.data ? { ...prev, data: fn(prev.data) } : prev));
  }, []);

  return {
    data: result?.data ?? null,
    loading: result?.url !== url,
    failed: result?.url === url && result.failed,
    reload: useCallback(() => setNonce((n) => n + 1), []),
    update,
  };
}
