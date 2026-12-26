import { createHash, randomBytes } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { UserPublic } from "../../shared/types";
import { deleteExpiredSessions, deleteSession, extendSession, findSession, insertSession } from "../db/sessions";
import { findUserById } from "../db/users";
import { config, SESSION_RENEW_THRESHOLD_MS, sessionTtlMs } from "../lib/config";
import { ApiError } from "../lib/errors";

export const SESSION_COOKIE = "sid";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parseCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    return value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
  }
  return null;
}

export async function createSession(
  userId: string,
  userAgent: string | null,
): Promise<{ token: string; expiresAt: number }> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const expiresAt = now + sessionTtlMs;
  await insertSession({ tokenHash: hashToken(token), userId, createdAt: now, expiresAt, userAgent });
  return { token, expiresAt };
}

export interface ResolvedSession {
  user: UserPublic;
  renewed: boolean;
}

export async function resolveSession(token: string): Promise<ResolvedSession | null> {
  const tokenHash = hashToken(token);
  const record = await findSession(tokenHash);
  if (!record) return null;
  const now = Date.now();
  if (record.expiresAt <= now) {
    await deleteSession(tokenHash);
    return null;
  }
  let renewed = false;
  if (record.expiresAt - now < SESSION_RENEW_THRESHOLD_MS) {
    await extendSession(tokenHash, now + sessionTtlMs);
    renewed = true;
  }
  const user = await findUserById(record.userId);
  return user ? { user, renewed } : null;
}

export async function destroySession(token: string): Promise<void> {
  await deleteSession(hashToken(token));
}

const SESSION_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function startSessionSweeper(): void {
  void deleteExpiredSessions().catch(() => undefined);
  setInterval(() => void deleteExpiredSessions().catch(() => undefined), SESSION_SWEEP_INTERVAL_MS).unref();
}

function cookieOptions(maxAgeSec?: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.cookieSecure,
    path: "/",
    ...(config.cookieDomain !== "" ? { domain: config.cookieDomain } : {}),
    ...(maxAgeSec !== undefined ? { maxAge: maxAgeSec } : {}),
  };
}

export function formatSessionSetCookie(token: string): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    `Max-Age=${config.sessionTtlDays * 24 * 60 * 60}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (config.cookieDomain !== "") parts.push(`Domain=${config.cookieDomain}`);
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

export function formatClearSessionCookie(): string {
  const parts = [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (config.cookieDomain !== "") parts.push(`Domain=${config.cookieDomain}`);
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, cookieOptions(config.sessionTtlDays * 24 * 60 * 60));
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, cookieOptions());
}

export function bearerToken(request: FastifyRequest): string | null {
  const auth = request.headers.authorization;
  if (typeof auth === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (match?.[1]) return match[1].trim();
  }
  const headerToken = request.headers["x-session-token"];
  return typeof headerToken === "string" && headerToken.trim() !== "" ? headerToken.trim() : null;
}

export function sessionToken(request: FastifyRequest): string | null {
  return request.cookies[SESSION_COOKIE] ?? parseCookie(request.headers.cookie, SESSION_COOKIE);
}

export async function currentUser(
  request: FastifyRequest,
  onRenew?: (token: string) => void,
): Promise<UserPublic | null> {
  const token = sessionToken(request);
  if (token === null) return null;
  const resolved = await resolveSession(token);
  if (!resolved) return null;
  if (resolved.renewed) onRenew?.(token);
  return resolved.user;
}

export async function requireUser(request: FastifyRequest, reply?: FastifyReply): Promise<UserPublic> {
  const user = await currentUser(request, (token) => {
    if (reply) setSessionCookie(reply, token);
  });
  if (!user) throw new ApiError("unauthenticated");
  return user;
}
