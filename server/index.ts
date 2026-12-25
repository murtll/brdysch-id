import { buildApp } from "./app";
import { startSessionSweeper } from "./auth/session";
import { config } from "./lib/config";
import { logMailClientMode } from "./lib/mailClient";

const app = await buildApp();
logMailClientMode();
startSessionSweeper();

try {
  await app.listen({ port: config.port, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  app.log.info(`${signal} received, shutting down`);
  await app.close();
  process.exit(0);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
