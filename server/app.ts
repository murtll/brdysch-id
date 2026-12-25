import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import cookie from "@fastify/cookie";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { TypeBoxValidatorCompiler, type TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { ApiErrorCode } from "../shared/types";
import { applyMigrations } from "./db/index";
import { CLIENT_DIST_DIR, config, isProduction } from "./lib/config";
import { ApiError } from "./lib/errors";
import { ensureBucket } from "./lib/objectStore";
import { accountRoutes, avatarAssetRoutes } from "./routes/account";
import { authRoutes } from "./routes/auth";
import { internalRoutes } from "./routes/internal";
import { MAX_AVATAR_BYTES } from "./services/account";

const JSON_BODY_LIMIT = 2 * 1024 * 1024;

function csrfGuard(request: FastifyRequest): void {
  if (request.url.startsWith("/internal/")) return;
  if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS") return;

  const origin = request.headers.origin;
  if (origin !== undefined) {
    const host = request.headers.host;
    const allowed = host === undefined ? [] : [`http://${host}`, `https://${host}`];
    if (!allowed.includes(origin)) throw new ApiError("forbidden", "Cross-origin request rejected");
  }

  const contentLength = Number(request.headers["content-length"] ?? 0);
  const hasBody = contentLength > 0 || request.headers["transfer-encoding"] !== undefined;
  if (!hasBody) return;

  const contentType = (request.headers["content-type"] ?? "").toLowerCase();
  if (!contentType.startsWith("application/json") && !contentType.startsWith("multipart/form-data")) {
    throw new ApiError("unsupported_media_type", "Expected a JSON body");
  }
}

export async function buildApp(): Promise<FastifyInstance> {
  await applyMigrations();
  await ensureBucket().catch((err) => {
    if (config.nodeEnv === "production") throw err;
    console.warn("[s3] bucket init skipped in dev:", err instanceof Error ? err.message : err);
  });

  const app = Fastify({
    logger: config.nodeEnv === "test" ? false : { level: "info" },
    bodyLimit: JSON_BODY_LIMIT,
  })
    .withTypeProvider<TypeBoxTypeProvider>()
    .setValidatorCompiler(TypeBoxValidatorCompiler);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    }
    const candidate = error as { statusCode?: unknown; code?: unknown; message?: string };
    const status = typeof candidate.statusCode === "number" ? candidate.statusCode : 500;
    const message = error instanceof Error ? error.message : "Request failed";
    if (status < 500) {
      const code: ApiErrorCode =
        status === 413 && candidate.code === "FST_REQ_FILE_TOO_LARGE"
          ? "upload_too_large"
          : status === 415
            ? "unsupported_media_type"
            : "validation_error";
      return reply.code(status).send({ error: { code, message } });
    }
    request.log.error(error);
    return reply.code(500).send({ error: { code: "internal_error", message: "Something went wrong" } });
  });

  await app.register(cookie);
  await app.register(multipart, {
    limits: { fileSize: MAX_AVATAR_BYTES + 64 * 1024, files: 1, fields: 5, parts: 8 },
  });

  const clientDist = isProduction && existsSync(join(CLIENT_DIST_DIR, "index.html")) ? CLIENT_DIST_DIR : null;
  if (clientDist !== null) {
    await app.register(fastifyStatic, { root: clientDist, prefix: "/", decorateReply: false, wildcard: false });
  }
  const indexHtml = clientDist === null ? null : readFileSync(join(clientDist, "index.html"), "utf8");

  app.addHook("onRequest", async (request) => csrfGuard(request));

  app.setNotFoundHandler((request, reply) => {
    const wantsDocument = request.method === "GET" || request.method === "HEAD";
    const reserved =
      request.url.startsWith("/api") ||
      request.url.startsWith("/avatars") ||
      request.url.startsWith("/internal");
    if (wantsDocument && !reserved && indexHtml !== null) {
      return reply.type("text/html; charset=utf-8").send(indexHtml);
    }
    return reply.code(404).send({ error: { code: "not_found", message: "Not found" } });
  });

  app.get("/api/health", async () => ({ ok: true }));

  await app.register(
    async (api) => {
      await api.register(authRoutes);
      await api.register(accountRoutes);
    },
    { prefix: "/api" },
  );

  await app.register(avatarAssetRoutes);
  await app.register(internalRoutes);

  return app;
}
