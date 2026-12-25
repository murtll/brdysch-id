import type { FastifyInstance } from "fastify";
import type { Theme } from "../../shared/types";
import {
  SESSION_COOKIE,
  destroySession,
  formatClearSessionCookie,
  formatSessionSetCookie,
  parseCookie,
  resolveSession,
} from "../auth/session";
import { findUserByEmail, findUserById, findUsersByIds, updateUserTheme } from "../db/users";
import { ApiError } from "../lib/errors";
import { openObjectStream } from "../lib/objectStore";
import { AVATAR_MAX_AGE_SECONDS, avatarKeyFor } from "../services/account";
import { BatchUsersBody, EmailLookupBody, ThemeBody, USER_ID_PARAM } from "./schemas";

export async function internalRoutes(app: FastifyInstance): Promise<void> {
  app.get("/internal/session", async (request) => {
    const token =
      (typeof request.headers["x-session-token"] === "string" ? request.headers["x-session-token"] : null) ??
      parseCookie(request.headers.cookie, SESSION_COOKIE);
    if (!token) throw new ApiError("unauthenticated");
    const resolved = await resolveSession(token);
    if (!resolved) throw new ApiError("unauthenticated");
    return {
      user: resolved.user,
      renewed: resolved.renewed,
      ...(resolved.renewed ? { setCookie: formatSessionSetCookie(token) } : {}),
    };
  });

  app.post("/internal/logout", async (request) => {
    const token =
      (typeof request.headers["x-session-token"] === "string" ? request.headers["x-session-token"] : null) ??
      parseCookie(request.headers.cookie, SESSION_COOKIE);
    if (token) await destroySession(token);
    return { setCookie: formatClearSessionCookie() };
  });

  app.get("/internal/users/:userId", { schema: { params: USER_ID_PARAM } }, async (request) => {
    const { userId } = request.params as { userId: string };
    const user = await findUserById(userId);
    if (!user) throw new ApiError("not_found");
    return { user };
  });

  app.post("/internal/users/batch", { schema: { body: BatchUsersBody } }, async (request) => {
    const { ids } = request.body as { ids: string[] };
    const unique = Array.from(new Set(ids));
    const users = await findUsersByIds(unique);
    return { users };
  });

  app.post("/internal/users/by-email", { schema: { body: EmailLookupBody } }, async (request) => {
    const { email } = request.body as { email: string };
    const user = await findUserByEmail(email);
    if (!user) throw new ApiError("not_found");
    return { user };
  });

  app.patch(
    "/internal/users/:userId/theme",
    { schema: { params: USER_ID_PARAM, body: ThemeBody } },
    async (request) => {
      const { userId } = request.params as { userId: string };
      const { theme } = request.body as { theme: Theme };
      const user = await updateUserTheme(userId, theme);
      if (!user) throw new ApiError("not_found");
      return { user };
    },
  );

  app.get("/internal/avatars/:userId", { schema: { params: USER_ID_PARAM } }, async (request, reply) => {
    const { userId } = request.params as { userId: string };
    const key = await avatarKeyFor(userId);
    if (key === null) throw new ApiError("not_found");
    const opened = await openObjectStream(key);
    if (!opened.ok) throw new ApiError("not_found");
    const { body, meta } = opened.object;
    reply
      .code(200)
      .header("content-type", meta.contentType ?? "application/octet-stream")
      .header("cache-control", `private, max-age=${AVATAR_MAX_AGE_SECONDS}, immutable`)
      .header("x-content-type-options", "nosniff");
    if (meta.contentLength !== null) reply.header("content-length", String(meta.contentLength));
    if (meta.etag !== null) reply.header("etag", meta.etag);
    return reply.send(body);
  });
}
