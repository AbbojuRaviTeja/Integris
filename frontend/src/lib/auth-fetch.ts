let pendingRefresh: Promise<boolean> | null = null;

async function requestRefresh(): Promise<boolean> {
  try {
    const response = await fetch("/api/auth/refresh", { method: "POST", cache: "no-store" });
    return response.ok;
  } catch {
    return false;
  }
}

// Refresh tokens are single-use, so refreshes must never overlap: parallel requests share
// one promise, and the Web Lock queues refreshes coming from other tabs.
function refreshSession(): Promise<boolean> {
  pendingRefresh ??= (async (): Promise<boolean> =>
    navigator.locks
      ? await navigator.locks.request("integris-session-refresh", requestRefresh)
      : await requestRefresh())().finally(() => {
    pendingRefresh = null;
  });
  return pendingRefresh;
}

/** `fetch` that renews an expired session once and retries the request. */
export async function authFetch(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, init);
  if (response.status !== 401 || !(await refreshSession())) return response;
  return fetch(url, init);
}
