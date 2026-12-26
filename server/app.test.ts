import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createTestBucket, createTestSchema, dropTestBucket, type TestSchema } from "./db/testHelpers";

const mailCalls: Array<{ to: string; template: string; vars: Record<string, string> }> = [];
vi.mock("./lib/mailClient", () => ({
  logMailClientMode: () => undefined,
  sendMailViaService: async (input: { to: string; template: string; vars: Record<string, string> }) => {
    mailCalls.push(input);
  },
}));

let testSchema: TestSchema;
let testBucket: string;
let app: FastifyInstance;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  testSchema = await createTestSchema("id_app");
  testBucket = createTestBucket("id");
  const [{ buildApp }, dbMod] = await Promise.all([import("./app"), import("./db/index")]);
  closeDb = dbMod.closeDb;
  app = await buildApp();
});

afterAll(async () => {
  await app?.close();
  await closeDb?.();
  await testSchema?.cleanup();
  await dropTestBucket(testBucket);
});

function extractSid(setCookie: string | string[] | undefined): string {
  const arr = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const item of arr) {
    if (item.startsWith("sid=")) return item.split(";")[0] ?? "";
  }
  return "";
}

describe("brdysch-id", () => {
  it("registers, verifies email via mail client, creates shared session, and serves internal endpoints", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: { email: "alice@example.com", name: "Alice", password: "password123" },
    });
    expect(reg.statusCode).toBe(201);
    expect(mailCalls).toHaveLength(1);
    const code = mailCalls[0]!.vars["code"]!;

    const verify = await app.inject({
      method: "POST",
      url: "/api/auth/verify-email",
      payload: { email: "alice@example.com", code },
    });
    expect(verify.statusCode).toBe(200);
    const cookie = extractSid(verify.headers["set-cookie"]);
    expect(cookie).toContain("sid=");
    const userId = verify.json().user.id as string;

    // Internal session resolution
    const sess = await app.inject({
      method: "GET",
      url: "/internal/session",
      headers: { cookie },
    });
    expect(sess.statusCode).toBe(200);
    expect(sess.json().user.email).toBe("alice@example.com");

    // Batch lookup + email lookup + theme sync
    const batch = await app.inject({
      method: "POST",
      url: "/internal/users/batch",
      payload: { ids: [userId] },
    });
    expect(batch.statusCode).toBe(200);
    expect(batch.json().users).toHaveLength(1);

    const byEmail = await app.inject({
      method: "POST",
      url: "/internal/users/by-email",
      payload: { email: "ALICE@example.com" },
    });
    expect(byEmail.statusCode).toBe(200);
    expect(byEmail.json().user.id).toBe(userId);

    const themeRes = await app.inject({
      method: "PATCH",
      url: `/internal/users/${userId}/theme`,
      payload: { theme: "dark" },
    });
    expect(themeRes.statusCode).toBe(200);
    expect(themeRes.json().user.theme).toBe("dark");

    // Internal logout invalidates session
    const logoutRes = await app.inject({
      method: "POST",
      url: "/internal/logout",
      headers: { cookie },
    });
    expect(logoutRes.statusCode).toBe(200);
    expect(logoutRes.json().setCookie).toContain("Max-Age=0");

    const afterLogout = await app.inject({
      method: "GET",
      url: "/internal/session",
      headers: { cookie },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it("supports cookie-less token auth for mobile clients including native Google idToken", async () => {
    const reg = await app.inject({
      method: "POST",
      url: "/api/auth/token/register",
      payload: { email: "bob@example.com", name: "Bob", password: "password123" },
    });
    expect(reg.statusCode).toBe(201);
    const code = mailCalls[mailCalls.length - 1]!.vars["code"]!;

    const verify = await app.inject({
      method: "POST",
      url: "/api/auth/token/verify-email",
      payload: { email: "bob@example.com", code },
    });
    expect(verify.statusCode).toBe(200);
    expect(verify.headers["set-cookie"]).toBeUndefined();
    const token = verify.json().token as string;
    expect(typeof token).toBe("string");
    expect(token.length).toBeGreaterThan(20);

    const me = await app.inject({
      method: "GET",
      url: "/api/auth/token/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe("bob@example.com");

    // Internal session check accepts x-session-token and Bearer
    const internal = await app.inject({
      method: "GET",
      url: "/internal/session",
      headers: { "x-session-token": token },
    });
    expect(internal.statusCode).toBe(200);
    expect(internal.json().user.email).toBe("bob@example.com");

    // Logout revokes token
    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/token/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode).toBe(204);

    const meAfter = await app.inject({
      method: "GET",
      url: "/api/auth/token/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meAfter.statusCode).toBe(401);

    // Password login returns fresh token
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/token/login",
      payload: { email: "bob@example.com", password: "password123" },
    });
    expect(login.statusCode).toBe(200);
    expect(login.headers["set-cookie"]).toBeUndefined();
    expect(typeof login.json().token).toBe("string");

    // Native Google idToken sign-in
    const { config } = await import("./lib/config");
    const { resetGoogleJwksCache } = await import("./auth/google");
    (config.google.allowedClientIds as string[]).push("mobile-google-client-id");
    resetGoogleJwksCache();

    const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const jwk = publicKey.export({ format: "jwk" }) as { kty: string; n: string; e: string };
    const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-kid" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        iss: "https://accounts.google.com",
        aud: "mobile-google-client-id",
        sub: "google-sub-123",
        email: "carol@example.com",
        email_verified: true,
        name: "Carol",
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url");
    const sig = cryptoSign("RSA-SHA256", Buffer.from(`${header}.${payload}`), privateKey).toString("base64url");
    const idToken = `${header}.${payload}.${sig}`;

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ keys: [{ ...jwk, kid: "test-kid", kty: "RSA" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    try {
      const gRes = await app.inject({
        method: "POST",
        url: "/api/auth/token/google",
        payload: { idToken },
      });
      expect(gRes.statusCode).toBe(200);
      expect(gRes.json().user.email).toBe("carol@example.com");
      expect(typeof gRes.json().token).toBe("string");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
