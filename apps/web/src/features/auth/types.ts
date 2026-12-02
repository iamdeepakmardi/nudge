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
