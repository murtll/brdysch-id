import { resolve } from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;

function readInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function readBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return fallback;
  return raw === "1" || raw === "true" || raw === "yes";
}

function readCsv(name: string): string[] {
  const raw = process.env[name]?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

const nodeEnv = process.env.NODE_ENV?.trim() || "development";
const databaseUrl = process.env.DATABASE_URL?.trim() || "postgres://postgres:postgres@localhost:5432/brdysch_id";

const defaultBoardsUrl = process.env.APP_BOARDS_URL?.trim() || (nodeEnv === "production" ? "https://brdysch.online" : "http://localhost:5173");
const defaultOfficeUrl = process.env.APP_OFFICE_URL?.trim() || (nodeEnv === "production" ? "https://office.brdysch.online" : "http://localhost:5174");

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const configuredOrigins = readCsv("ALLOWED_REDIRECT_ORIGINS");
const derivedOrigins = [originOf(defaultBoardsUrl), originOf(defaultOfficeUrl)].filter(
  (v): v is string => v !== null,
);

export const config = {
  port: readInt("PORT", 3000),
  databaseUrl,
  database: {
    poolMax: readInt("DATABASE_POOL_MAX", 10),
    statementTimeoutMs: readInt("DATABASE_STATEMENT_TIMEOUT_MS", 10_000),
    idleInTransactionTimeoutMs: readInt("DATABASE_IDLE_TX_TIMEOUT_MS", 30_000),
    slowQueryMs: readInt("DATABASE_SLOW_QUERY_MS", 200),
  },
  s3: {
    endpoint: process.env.S3_ENDPOINT?.trim() || "http://localhost:9000",
    region: process.env.S3_REGION?.trim() || "us-east-1",
    bucket: process.env.S3_BUCKET?.trim() || "brdysch-id-avatars",
    accessKeyId: process.env.S3_ACCESS_KEY?.trim() || "rustfsadmin",
    secretAccessKey: process.env.S3_SECRET_KEY?.trim() || "rustfsadmin",
    forcePathStyle: readBool("S3_FORCE_PATH_STYLE", true),
  },
  mail: {
    url: process.env.MAIL_URL?.trim().replace(/\/+$/, "") || "",
    internalToken: process.env.MAIL_INTERNAL_TOKEN?.trim() || "",
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID?.trim() || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI?.trim() || "",
    allowedClientIds: Array.from(
      new Set(
        [process.env.GOOGLE_CLIENT_ID?.trim() || "", ...readCsv("GOOGLE_ALLOWED_CLIENT_IDS")].filter(
          (v) => v !== "",
        ),
      ),
    ),
  },
  cookieSecure: readBool("COOKIE_SECURE", nodeEnv === "production"),
  cookieDomain: process.env.COOKIE_DOMAIN?.trim() || "",
  sessionTtlDays: readInt("SESSION_TTL_DAYS", 30),
  allowedRedirectOrigins: Array.from(new Set([...configuredOrigins, ...derivedOrigins])),
  accountDeleteWebhooks: readCsv("ACCOUNT_DELETE_WEBHOOKS"),
  apps: [
    {
      id: "brdysch",
      name: "Brdysch",
      description: "Collaborative whiteboard and interactive lesson activities.",
      url: defaultBoardsUrl,
    },
    {
      id: "office",
      name: "Brdysch Office",
      description: "Teacher cabinet for students, balances, and lesson schedule.",
      url: defaultOfficeUrl,
    },
  ],
  nodeEnv,
} as const;

export const isProduction = config.nodeEnv === "production";
export const sessionTtlMs = config.sessionTtlDays * DAY_MS;
export const SESSION_RENEW_THRESHOLD_MS = 15 * DAY_MS;
export const CLIENT_DIST_DIR = resolve(process.cwd(), "dist/client");
