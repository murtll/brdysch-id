import type { EcosystemApp, UserPublic } from "@shared/types";
import { api } from "./client";

export interface IdConfig {
  google: boolean;
  allowedOrigins: string[];
  apps: EcosystemApp[];
}

export async function fetchConfig(): Promise<IdConfig> {
  return api.get<IdConfig>("/config");
}

export async function fetchMe(): Promise<UserPublic> {
  const res = await api.get<{ user: UserPublic }>("/auth/me");
  return res.user;
}

export async function login(email: string, password: string): Promise<UserPublic> {
  const res = await api.post<{ user: UserPublic }>("/auth/login", { email, password });
  return res.user;
}

export async function register(email: string, name: string, password: string): Promise<void> {
  await api.post("/auth/register", { email, name, password });
}

export async function verifyEmail(email: string, code: string): Promise<UserPublic> {
  const res = await api.post<{ user: UserPublic }>("/auth/verify-email", { email, code });
  return res.user;
}

export async function resendVerification(email: string): Promise<void> {
  await api.post("/auth/resend-verification", { email });
}

export async function logout(): Promise<void> {
  await api.post("/auth/logout");
}
