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
});
