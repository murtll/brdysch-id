import type { FastifyInstance, FastifyRequest } from "fastify";
import { timingSafeEqual } from "node:crypto";
import {
  OAUTH_STATE_TTL_MS,
  buildAuthUrl,
  createOAuthState,
  exchangeGoogleCode,
  googleAllowedClientIds,
  googleConfig,
  safeNextPath,
  verifyGoogleIdToken,
  type OAuthState,
} from "../auth/google";
import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from "../auth/password";
import {
  bearerToken,
  clearSessionCookie,
  createSession,
  destroySession,
  parseCookie,
  requireUser,
  resolveSession,
  sessionToken,
  setSessionCookie,
} from "../auth/session";
import { isVerificationCode } from "../auth/verification";
import { deleteUser, findCredentialByEmail, findUserByEmail, insertUser } from "../db/users";
import { config } from "../lib/config";
import { ApiError, requireString } from "../lib/errors";
import { newId } from "../lib/ids";
import { authRateLimiter, createRateLimiter } from "../lib/rateLimit";
import { signInWithGoogle } from "../services/oauth";
import { confirmEmail, requestVerificationResend, sendVerificationCode } from "../services/verification";
import {
  GoogleTokenBody,
  LoginBody,
  RegisterBody,
  ResendVerificationBody,
  VerifyEmailBody,
} from "./schemas";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function rateKey(email: string, ip: string): string {
  return `${email.trim().toLowerCase()}|${ip}`;
}

function validateEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    throw new ApiError("validation_error", "Enter a valid email address");
  }
  return email;
}

const verificationRateLimiter = createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });

const OAUTH_STATE_COOKIE = "oauth_state";
const OAUTH_COOKIE_PATH = "/api/auth/google";
const HOST_RE = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/;

function oauthStateCookie(reply: Parameters<typeof clearSessionCookie>[0], value: string, maxAgeSec: number): void {
  reply.setCookie(OAUTH_STATE_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.cookieSecure,
    path: OAUTH_COOKIE_PATH,
    maxAge: maxAgeSec,
  });
}

function encodeState(payload: OAuthState): string {
  return Buffer.from(JSON.stringify(payload)).toString("base64url");
}

function decodeState(raw: string): OAuthState | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<OAuthState>;
    if (
      typeof parsed.state !== "string" ||
      typeof parsed.verifier !== "string" ||
      typeof parsed.nonce !== "string" ||
      typeof parsed.next !== "string"
    ) {
      return null;
    }
    return { state: parsed.state, verifier: parsed.verifier, nonce: parsed.nonce, next: parsed.next };
  } catch {
    return null;
  }
}

function requestOrigin(request: { headers: Record<string, unknown> }): string | null {
  const host = typeof request.headers["host"] === "string" ? request.headers["host"] : "";
  if (!HOST_RE.test(host)) return null;
  return `${config.cookieSecure ? "https" : "http"}://${host}`;
}

function redirectUriFor(request: { headers: Record<string, unknown> }): string | null {
  const configured = config.google.redirectUri;
  if (configured !== "") return configured;
  const origin = requestOrigin(request);
  return origin === null ? null : `${origin}/api/auth/google/callback`;
}

async function registerUser(request: FastifyRequest) {
  const email = validateEmail(requireString(request.body, "email"));
  const name = requireString(request.body, "name").trim();
  if (name.length < 1 || name.length > 60) {
    throw new ApiError("validation_error", "Name must be 1 to 60 characters");
  }
  const password = requireString(request.body, "password");
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError("validation_error", `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }

  const key = rateKey(email, request.ip);
  if (await authRateLimiter.isLimited(key)) throw new ApiError("too_many_attempts");
  if (await findUserByEmail(email)) {
    await authRateLimiter.recordFailure(key);
    throw new ApiError("email_taken");
  }

  const user = await insertUser({
    id: newId(),
    email,
    name,
    passwordHash: hashPassword(password),
    createdAt: Date.now(),
  });
  try {
    await sendVerificationCode(user, { requireCooldown: false });
  } catch (error) {
    await deleteUser(user.id).catch(() => undefined);
    throw error;
  }
  return user;
}

async function authenticateWithPassword(request: FastifyRequest) {
  const email = requireString(request.body, "email").trim().toLowerCase();
  const password = requireString(request.body, "password");
  if (email === "" || password === "") throw new ApiError("validation_error", "Email and password are required");

  const key = rateKey(email, request.ip);
  if (await authRateLimiter.isLimited(key)) throw new ApiError("too_many_attempts");
  const credential = await findCredentialByEmail(email);
  if (!credential || !verifyPassword(password, credential.passwordHash)) {
    await authRateLimiter.recordFailure(key);
    throw new ApiError("invalid_credentials");
  }
  if (credential.emailVerifiedAt === null) throw new ApiError("email_not_verified");
  await authRateLimiter.reset(key);

  const session = await createSession(credential.user.id, request.headers["user-agent"] ?? null);
  return { user: credential.user, session };
}

async function verifyEmailCode(request: FastifyRequest) {
  const email = validateEmail(requireString(request.body, "email"));
  const code = requireString(request.body, "code").trim();
  if (!isVerificationCode(code)) throw new ApiError("verification_invalid");

  const key = rateKey(email, request.ip);
  if (await verificationRateLimiter.isLimited(key)) throw new ApiError("too_many_attempts");
  const result = await confirmEmail({ email, code });
  if (!result.ok) {
    await verificationRateLimiter.recordFailure(key);
    throw new ApiError(result.error);
  }
  await verificationRateLimiter.reset(key);

  const session = await createSession(result.user.id, request.headers["user-agent"] ?? null);
  return { user: result.user, session };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get("/config", async () => ({
    google: googleConfig() !== null || googleAllowedClientIds().length > 0,
    allowedOrigins: config.allowedRedirectOrigins,
    apps: config.apps,
  }));

  app.post("/auth/register", { schema: { body: RegisterBody } }, async (request, reply) => {
    const user = await registerUser(request);
    return reply.code(201).send({ user, verificationRequired: true });
  });

  app.post("/auth/login", { schema: { body: LoginBody } }, async (request, reply) => {
    const { user, session } = await authenticateWithPassword(request);
    setSessionCookie(reply, session.token);
    return reply.send({ user });
  });

  app.post("/auth/verify-email", { schema: { body: VerifyEmailBody } }, async (request, reply) => {
    const { user, session } = await verifyEmailCode(request);
    setSessionCookie(reply, session.token);
    return reply.send({ user });
  });

  app.post("/auth/resend-verification", { schema: { body: ResendVerificationBody } }, async (request, reply) => {
    const email = validateEmail(requireString(request.body, "email"));
    const key = rateKey(email, request.ip);
    if (await verificationRateLimiter.isLimited(key)) throw new ApiError("too_many_attempts");
    await verificationRateLimiter.recordFailure(key);
    await requestVerificationResend(email);
    return reply.code(204).send();
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = sessionToken(request);
    if (token !== null) await destroySession(token);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });

  app.get("/auth/me", async (request, reply) => ({ user: await requireUser(request, reply) }));

  // Token-based auth endpoints for native mobile clients (no cookies, no browser required).
  app.post("/auth/token/register", { schema: { body: RegisterBody } }, async (request, reply) => {
    const user = await registerUser(request);
    return reply.code(201).send({ user, verificationRequired: true });
  });

  app.post("/auth/token/login", { schema: { body: LoginBody } }, async (request) => {
    const { user, session } = await authenticateWithPassword(request);
    return { user, token: session.token, expiresAt: session.expiresAt };
  });

  app.post("/auth/token/verify-email", { schema: { body: VerifyEmailBody } }, async (request) => {
    const { user, session } = await verifyEmailCode(request);
    return { user, token: session.token, expiresAt: session.expiresAt };
  });

  app.post("/auth/token/resend-verification", { schema: { body: ResendVerificationBody } }, async (request, reply) => {
    const email = validateEmail(requireString(request.body, "email"));
    const key = rateKey(email, request.ip);
    if (await verificationRateLimiter.isLimited(key)) throw new ApiError("too_many_attempts");
    await verificationRateLimiter.recordFailure(key);
    await requestVerificationResend(email);
    return reply.code(204).send();
  });

  app.post("/auth/token/google", { schema: { body: GoogleTokenBody } }, async (request) => {
    const allowedClientIds = googleAllowedClientIds();
    if (allowedClientIds.length === 0) {
      throw new ApiError("forbidden", "Google sign-in is not configured");
    }
    const { idToken } = request.body as { idToken: string };
    const claims = await verifyGoogleIdToken(idToken, { clientIds: allowedClientIds, nonce: null });
    if (!claims) throw new ApiError("invalid_credentials", "Invalid Google ID token");
    if (!claims.emailVerified) throw new ApiError("invalid_credentials", "Google email is not verified");
    const user = await signInWithGoogle(claims);
    const session = await createSession(user.id, request.headers["user-agent"] ?? null);
    return { user, token: session.token, expiresAt: session.expiresAt };
  });

  app.post("/auth/token/logout", async (request, reply) => {
    const token = bearerToken(request);
    if (token !== null) await destroySession(token);
    return reply.code(204).send();
  });

  app.get("/auth/token/me", async (request) => {
    const token = bearerToken(request);
    if (token === null) throw new ApiError("unauthenticated");
    const resolved = await resolveSession(token);
    if (!resolved) throw new ApiError("unauthenticated");
    return { user: resolved.user };
  });

  app.get("/auth/providers", async () => ({ google: googleConfig() !== null }));

  app.get("/auth/google/start", async (request, reply) => {
    const next = safeNextPath(
      typeof request.query === "object" && request.query !== null
        ? ((request.query as Record<string, unknown>)["next"] as string | undefined)
        : undefined,
    );
    const google = googleConfig();
    const redirectUri = redirectUriFor(request);
    if (google === null || redirectUri === null) {
      return reply.redirect(`/login?error=oauth_unavailable&next=${encodeURIComponent(next)}`);
    }
    const state = createOAuthState(next);
    oauthStateCookie(reply, encodeState(state), Math.floor(OAUTH_STATE_TTL_MS / 1000));
    return reply.redirect(
      buildAuthUrl({
        clientId: google.clientId,
        redirectUri,
        state: state.state,
        nonce: state.nonce,
        verifier: state.verifier,
      }),
    );
  });

  app.get("/auth/google/callback", async (request, reply) => {
    const query = (typeof request.query === "object" && request.query !== null ? request.query : {}) as Record<
      string,
      unknown
    >;
    const rawState = parseCookie(request.headers.cookie, OAUTH_STATE_COOKIE);
    oauthStateCookie(reply, "", 0);
    const saved = rawState === null ? null : decodeState(rawState);
    const next = safeNextPath(saved?.next);
    const failRedirect = () => reply.redirect(`/login?error=oauth_failed&next=${encodeURIComponent(next)}`);

    const google = googleConfig();
    const redirectUri = redirectUriFor(request);
    const code = typeof query["code"] === "string" ? query["code"] : "";
    const state = typeof query["state"] === "string" ? query["state"] : "";
    if (google === null || redirectUri === null || saved === null || code === "" || state === "") return failRedirect();
    const expected = Buffer.from(saved.state);
    const actual = Buffer.from(state);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return failRedirect();
    if (typeof query["error"] === "string") return failRedirect();

    try {
      const tokens = await exchangeGoogleCode({
        code,
        clientId: google.clientId,
        clientSecret: google.clientSecret,
        redirectUri,
        verifier: saved.verifier,
      });
      if (tokens === null) return failRedirect();
      const claims = await verifyGoogleIdToken(tokens.idToken, { clientId: google.clientId, nonce: saved.nonce });
      if (claims === null) return failRedirect();
      const user = await signInWithGoogle(claims);
      const session = await createSession(user.id, request.headers["user-agent"] ?? null);
      setSessionCookie(reply, session.token);
      return reply.redirect(next);
    } catch (error) {
      request.log.error(error, "google oauth failed");
      return failRedirect();
    }
  });
}
