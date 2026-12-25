import type { ApiErrorCode } from "../../shared/types";

export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  validation_error: 400,
  conflict: 409,
  email_taken: 409,
  invalid_credentials: 401,
  email_not_verified: 403,
  verification_invalid: 400,
  verification_expired: 410,
  oauth_failed: 400,
  oauth_unavailable: 503,
  too_many_attempts: 429,
  upload_too_large: 413,
  unsupported_media_type: 415,
  internal_error: 500,
};

const DEFAULT_MESSAGES: Record<ApiErrorCode, string> = {
  unauthenticated: "Sign in to continue",
  forbidden: "You do not have access to this resource",
  not_found: "Not found",
  validation_error: "Invalid request",
  conflict: "That action is not allowed right now",
  email_taken: "An account with that email already exists",
  invalid_credentials: "Wrong email or password",
  email_not_verified: "Verify your email address to sign in",
  verification_invalid: "That verification code is not valid",
  verification_expired: "That verification code has expired. Request a new one",
  oauth_failed: "Google sign-in failed",
  oauth_unavailable: "Google sign-in is not configured",
  too_many_attempts: "Too many attempts, try again later",
  upload_too_large: "File is too large",
  unsupported_media_type: "That file type is not supported",
  internal_error: "Something went wrong",
};

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message?: string) {
    super(message ?? DEFAULT_MESSAGES[code]);
    this.name = "ApiError";
    this.code = code;
    this.status = ERROR_STATUS[code];
  }
}

export type Fail = { ok: false; error: ApiErrorCode };

export function fail(error: ApiErrorCode): Fail {
  return { ok: false, error };
}

function bodyRecord(body: unknown): Record<string, unknown> | null {
  return typeof body === "object" && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

export function requireString(body: unknown, key: string): string {
  const value = bodyRecord(body)?.[key];
  if (typeof value !== "string") throw new ApiError("validation_error", `${key} must be a string`);
  return value;
}
