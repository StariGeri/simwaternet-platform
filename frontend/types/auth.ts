export interface AuthUser {
  id: number;
  email: string;
  role: string;
}

export interface LoginFormData {
  email: string;
  password: string;
}

export interface RegisterFormData {
  email: string;
  password: string;
  confirmPassword: string;
}

export interface AuthResponse {
  access_token: string;
  refresh_token: string;
  user: AuthUser;
}

export interface ValidateResponse {
  valid: boolean;
  user_id: number;
  email: string;
  role: string;
}
