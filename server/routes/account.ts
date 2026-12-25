import type { FastifyInstance } from "fastify";
import type { Theme } from "../../shared/types";
import { clearSessionCookie, hashToken, requireUser, sessionToken } from "../auth/session";
import { ApiError, requireString } from "../lib/errors";
import { openObjectStream } from "../lib/objectStore";
import {
  AVATAR_MAX_AGE_SECONDS,
  avatarKeyFor,
  changePassword,
  confirmEmailChange,
  deleteAccount,
  removeAvatar,
  requestEmailChange,
  setAvatar,
  updateName,
  updateTheme,
} from "../services/account";
import {
  ChangePasswordBody,
  ConfirmEmailBody,
  ThemeBody,
  UpdateEmailBody,
  UpdateNameBody,
  USER_ID_PARAM,
} from "./schemas";

function isFileTooLarge(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { code?: unknown; statusCode?: unknown };
  return candidate.code === "FST_REQ_FILE_TOO_LARGE" || candidate.statusCode === 413;
}

export async function accountRoutes(app: FastifyInstance): Promise<void> {
  app.patch("/account/name", { schema: { body: UpdateNameBody } }, async (request, reply) => {
    const user = await requireUser(request, reply);
    const updated = await updateName(user.id, requireString(request.body, "name"));
    if (!updated) throw new ApiError("not_found");
    return { user: updated };
  });

  app.patch("/account/theme", { schema: { body: ThemeBody } }, async (request, reply) => {
    const user = await requireUser(request, reply);
    const updated = await updateTheme(user.id, (request.body as { theme: Theme }).theme);
    if (!updated) throw new ApiError("not_found");
    return { user: updated };
  });

  app.post("/account/avatar", async (request, reply) => {
    const user = await requireUser(request, reply);
    if (!request.isMultipart()) throw new ApiError("validation_error", "Expected multipart/form-data");
    let result: Awaited<ReturnType<typeof setAvatar>> | null = null;
    try {
      for await (const part of request.parts()) {
        if (part.type !== "file") continue;
        if (result !== null) {
          part.file.resume();
          continue;
        }
        result = await setAvatar(user.id, {
          filename: part.filename,
          mime: part.mimetype,
          stream: part.file,
        });
        if (!result.ok) part.file.resume();
      }
    } catch (error) {
      if (isFileTooLarge(error)) throw new ApiError("upload_too_large");
      throw error;
    }
    if (result === null) throw new ApiError("validation_error", "file is required");
    if (!result.ok) throw new ApiError(result.error);
    return { user: result.user };
  });

  app.delete("/account/avatar", async (request, reply) => {
    const user = await requireUser(request, reply);
    const updated = await removeAvatar(user.id);
    if (!updated) throw new ApiError("not_found");
    return { user: updated };
  });

  app.post("/account/email", { schema: { body: UpdateEmailBody } }, async (request, reply) => {
    const user = await requireUser(request, reply);
    return requestEmailChange(user.id, requireString(request.body, "email"));
  });

  app.post("/account/email/confirm", { schema: { body: ConfirmEmailBody } }, async (request, reply) => {
    const user = await requireUser(request, reply);
    return { user: await confirmEmailChange(user.id, requireString(request.body, "code")) };
  });

  app.post("/account/password", { schema: { body: ChangePasswordBody } }, async (request, reply) => {
    const user = await requireUser(request, reply);
    const token = sessionToken(request);
    await changePassword(
      user.id,
      requireString(request.body, "currentPassword"),
      requireString(request.body, "newPassword"),
      token === null ? null : hashToken(token),
    );
    return reply.code(204).send();
  });

  app.delete("/account", async (request, reply) => {
    const user = await requireUser(request, reply);
    await deleteAccount(user.id);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });
}

export async function avatarAssetRoutes(app: FastifyInstance): Promise<void> {
  app.get("/avatars/:userId", { schema: { params: USER_ID_PARAM } }, async (request, reply) => {
    await requireUser(request, reply);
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
