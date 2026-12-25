import type { Theme, UserPublic } from "@shared/types";
import { api, toApiError } from "./client";

export async function updateAccountName(name: string): Promise<UserPublic> {
  const res = await api.patch<{ user: UserPublic }>("/account/name", { name });
  return res.user;
}

export async function updateAccountTheme(theme: Theme): Promise<UserPublic> {
  const res = await api.patch<{ user: UserPublic }>("/account/theme", { theme });
  return res.user;
}

export async function uploadAvatar(file: File): Promise<UserPublic> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/account/avatar", {
    method: "POST",
    credentials: "include",
    body: form,
  });
  const text = await res.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }
  if (!res.ok) throw toApiError(res.status, parsed);
  return (parsed as { user: UserPublic }).user;
}

export async function removeAvatar(): Promise<UserPublic> {
  const res = await api.del<{ user: UserPublic }>("/account/avatar");
  return res.user;
}

export async function requestEmailChange(email: string): Promise<{ newEmail: string }> {
  return api.post<{ newEmail: string }>("/account/email", { email });
}

export async function confirmEmailChange(code: string): Promise<UserPublic> {
  const res = await api.post<{ user: UserPublic }>("/account/email/confirm", { code });
  return res.user;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await api.post("/account/password", { currentPassword, newPassword });
}

export async function deleteAccount(): Promise<void> {
  await api.del("/account");
}
