import { Client } from "pg";

const DEFAULT_URL = "postgres://postgres:postgres@localhost:5432/brdysch_id";
const FALLBACK_URL = "postgres://postgres:postgres@localhost:5432/postgres";

function baseUrl(): string {
  return process.env["DATABASE_URL_TEST"]?.trim() || process.env["DATABASE_URL"]?.trim() || DEFAULT_URL;
}

async function connectAdmin(url: string): Promise<{ client: Client; effectiveUrl: string }> {
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    return { client, effectiveUrl: url };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "3D000" && url !== FALLBACK_URL) {
      await client.end().catch(() => undefined);
      const fallback = new Client({ connectionString: FALLBACK_URL });
      await fallback.connect();
      return { client: fallback, effectiveUrl: FALLBACK_URL };
    }
    throw error;
  }
}

export interface TestSchema {
  schema: string;
  cleanup: () => Promise<void>;
}

export async function createTestSchema(prefix: string): Promise<TestSchema> {
  const schema = `${prefix}_${Math.random().toString(36).slice(2, 10)}`.replace(/[^a-z0-9_]/gi, "_").toLowerCase();
  const { client: admin, effectiveUrl } = await connectAdmin(baseUrl());
  await admin.query(`CREATE SCHEMA "${schema}"`);
  await admin.end();

  const scoped = new URL(effectiveUrl);
  scoped.searchParams.set("options", `-c search_path=${schema}`);
  process.env["DATABASE_URL"] = scoped.toString();
  process.env["DATABASE_URL_TEST"] = effectiveUrl;

  return {
    schema,
    cleanup: async () => {
      const drop = new Client({ connectionString: effectiveUrl });
      await drop.connect();
      await drop.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await drop.end();
    },
  };
}

export function createTestBucket(prefix: string): string {
  const suffix = Math.random().toString(36).slice(2, 10);
  const bucket = `brdysch-id-test-${prefix}-${suffix}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  process.env["S3_BUCKET"] = bucket;
  return bucket;
}

export async function dropTestBucket(bucket: string): Promise<void> {
  const { DeleteBucketCommand, DeleteObjectsCommand, ListObjectsV2Command, S3Client } = await import(
    "@aws-sdk/client-s3"
  );
  const client = new S3Client({
    endpoint: process.env["S3_ENDPOINT"]?.trim() || "http://localhost:9000",
    region: process.env["S3_REGION"]?.trim() || "us-east-1",
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env["S3_ACCESS_KEY"]?.trim() || "rustfsadmin",
      secretAccessKey: process.env["S3_SECRET_KEY"]?.trim() || "rustfsadmin",
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  try {
    const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket }));
    const keys = (listed.Contents ?? []).map((item) => ({ Key: item.Key ?? "" })).filter((item) => item.Key !== "");
    if (keys.length > 0) {
      await client.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys, Quiet: true } }));
    }
    await client.send(new DeleteBucketCommand({ Bucket: bucket }));
  } catch {
    // ignore
  } finally {
    client.destroy();
  }
}
