import type { Theme } from "./theme";
export type { Theme } from "./theme";

export type Id = string;

export interface UserPublic {
  id: Id;
  email: string;
  name: string;
  avatarUrl: string | null;
  theme: Theme;
  createdAt: number;
}

export interface EcosystemApp {
  id: string;
  name: string;
  description: string;
  url: string;
}

export type ApiErrorCode =
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "validation_error"
  | "conflict"
  | "email_taken"
  | "invalid_credentials"
  | "email_not_verified"
  | "verification_invalid"
  | "verification_expired"
  | "oauth_failed"
  | "oauth_unavailable"
  | "too_many_attempts"
  | "upload_too_large"
  | "unsupported_media_type"
  | "internal_error";

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
  };
}
