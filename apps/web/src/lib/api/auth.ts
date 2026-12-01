import { api } from "./client";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  plan?: string;
}

export interface AuthResponse {
  token: string;
  refreshToken?: string;
  user: AuthUser;
}

export const authApi = {
  me: () => api.get<{ user: AuthUser }>("/auth/me"),

  updateProfile: (payload: { name?: string; email?: string }) =>
    api.patch<{ user: AuthUser }>("/auth/me", payload),

  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    api.patch<{ ok?: boolean }>("/auth/me", payload),

  deleteAccount: (payload: { password: string }) =>
    api.delete<{ ok?: boolean }>("/auth/me", payload),

  login: (payload: { email: string; password: string }) =>
    api.post<AuthResponse>("/auth/login", payload, { skipAuth: true }),

  signup: (payload: { name: string; email: string; password: string }) =>
    api.post<AuthResponse>("/auth/signup", payload, { skipAuth: true }),

  logout: (refreshToken?: string) =>
    api.post<void>("/auth/logout", { refreshToken }),

  resendVerification: () =>
    api.post<void>("/auth/resend-verification"),

  verifyEmail: (token: string) =>
    api.post<{ ok?: boolean }>("/auth/verify-email", { token }, { skipAuth: true }),

  forgotPassword: (email: string) =>
    api.post<{ message?: string; resetToken?: string }>(
      "/auth/forgot-password",
      { email },
      { skipAuth: true }
    ),

  resetPassword: (payload: { token: string; newPassword: string }) =>
    api.post<{ message?: string }>("/auth/reset-password", payload, { skipAuth: true }),
};
