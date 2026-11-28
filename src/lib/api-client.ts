/** Thin fetch wrapper for the /api/v1 endpoints (browser). Never logs request bodies. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string[]>,
  ) {
    super(message);
  }
}

type UnauthorizedHandler = (reason: "timeout" | "signin") => void;
let onUnauthorized: UnauthorizedHandler | null = null;
/** Registered by <IdleGuard/> (present on every authenticated page) so a 401 returns the user to the login screen. */
export function setUnauthorizedHandler(fn: UnauthorizedHandler | null) {
  onUnauthorized = fn;
}

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    credentials: "same-origin",
    cache: "no-store",
  });
  const payload = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { code: string; message: string; fields?: Record<string, string[]> };
  } | null;
  if (!res.ok) {
    const e = payload?.error;
    if (res.status === 401 && e?.code !== "INVALID_CREDENTIALS") {
      onUnauthorized?.(e?.code === "SESSION_EXPIRED" ? "timeout" : "signin");
    }
    throw new ApiError(res.status, e?.code ?? "ERROR", e?.message ?? "Request failed.", e?.fields);
  }
  return payload?.data as T;
}

/** Multipart upload helper (KYC). Same error shape as api(); the browser sets the multipart boundary itself. */
export async function apiUpload<T = unknown>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: "POST",
    body: form,
    credentials: "same-origin",
    cache: "no-store",
  });
  const payload = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { code: string; message: string; fields?: Record<string, string[]> };
  } | null;
  if (!res.ok) {
    const e = payload?.error;
    if (res.status === 401) onUnauthorized?.(e?.code === "SESSION_EXPIRED" ? "timeout" : "signin");
    throw new ApiError(res.status, e?.code ?? "ERROR", e?.message ?? "Upload failed.", e?.fields);
  }
  return payload?.data as T;
}
