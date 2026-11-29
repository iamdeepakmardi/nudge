"use client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "ws://localhost:4001";
export const TRANSCRIPTION_WS_URL =
  process.env.NEXT_PUBLIC_TRANSCRIPTION_WS_URL ?? "ws://localhost:5001";

export function saveAuthTokens(token: string, refreshToken?: string) {
  localStorage.setItem("nudge_token", token);
  if (refreshToken) {
    localStorage.setItem("nudge_refresh_token", refreshToken);
  }
  document.cookie = `nudge_token=${encodeURIComponent(token)}; path=/; max-age=${7 * 24 * 3600}; SameSite=Lax`;
}

export function clearAuthTokens() {
  localStorage.removeItem("nudge_token");
  localStorage.removeItem("nudge_refresh_token");
  document.cookie = "nudge_token=; path=/; max-age=0; SameSite=Lax";
}

export async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem("nudge_refresh_token");
  if (!refreshToken) return null;

  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { token?: string; refreshToken?: string };
    if (!data.token) return null;
    saveAuthTokens(data.token, data.refreshToken);
    return data.token;
  } catch {
    return null;
  }
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = typeof window !== "undefined" ? localStorage.getItem("nudge_token") : null;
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
