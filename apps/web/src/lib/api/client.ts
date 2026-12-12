"use client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:4001";
export const TRANSCRIPTION_WS_URL =
  process.env.NEXT_PUBLIC_TRANSCRIPTION_WS_URL ?? "ws://localhost:5001";

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export function isSafeRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function saveAuthTokens(token: string, refreshToken?: string) {
  localStorage.setItem("motivecho_token", token);
  if (refreshToken) {
    localStorage.setItem("motivecho_refresh_token", refreshToken);
  }
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `motivecho_token=${encodeURIComponent(token)}; path=/; max-age=${7 * 24 * 3600}; SameSite=Lax${secure}`;
}

export function clearAuthTokens() {
  localStorage.removeItem("motivecho_token");
  localStorage.removeItem("motivecho_refresh_token");
  const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `motivecho_token=; path=/; max-age=0; SameSite=Lax${secure}`;
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (refreshPromise) return refreshPromise;

  const refreshToken = localStorage.getItem("motivecho_refresh_token");
  if (!refreshToken) {
    clearAuthTokens();
    return null;
  }

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) {
        clearAuthTokens();
        return null;
      }
      const data = (await res.json()) as { token?: string; refreshToken?: string };
      if (!data.token) {
        clearAuthTokens();
        return null;
      }
      saveAuthTokens(data.token, data.refreshToken);
      return data.token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = typeof window !== "undefined" ? localStorage.getItem("motivecho_token") : null;
  const headers = new Headers(init.headers);
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res = await fetch(`${API_URL}${path}`, { ...init, headers });
  if (res.status === 401 && typeof window !== "undefined") {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      headers.set("Authorization", `Bearer ${nextToken}`);
      res = await fetch(`${API_URL}${path}`, { ...init, headers });
    }
  }
  return res;
}

interface RequestOptions extends Omit<RequestInit, "body" | "method"> {
  skipAuth?: boolean;
}

async function parseError(res: Response): Promise<ApiError> {
  const data = (await res.json().catch(() => null)) as
    | { error?: string; message?: string }
    | null;
  const message = data?.error ?? data?.message ?? `Request failed (${res.status})`;
  return new ApiError(res.status, message, data);
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  options: RequestOptions = {}
): Promise<T> {
  const { skipAuth, headers: initHeaders, ...rest } = options;
  const headers = new Headers(initHeaders);

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (body instanceof FormData || typeof body === "string") {
      serializedBody = body;
    } else {
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      serializedBody = JSON.stringify(body);
    }
  }

  const res = skipAuth
    ? await fetch(`${API_URL}${path}`, { ...rest, method, headers, body: serializedBody })
    : await apiFetch(path, { ...rest, method, headers, body: serializedBody });

  if (!res.ok) {
    throw await parseError(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>("GET", path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("POST", path, body, options),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PATCH", path, body, options),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("PUT", path, body, options),
  delete: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>("DELETE", path, body, options),
  blob: async (path: string, options?: RequestOptions): Promise<Blob> => {
    const res = options?.skipAuth
      ? await fetch(`${API_URL}${path}`, options)
      : await apiFetch(path, options);
    if (!res.ok) {
      throw await parseError(res);
    }
    return res.blob();
  },
};
