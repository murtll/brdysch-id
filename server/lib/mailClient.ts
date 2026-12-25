import { config } from "./config";

export interface SendTemplateMailInput {
  to: string;
  subject: string;
  text: string;
  template: "verification" | "email-change";
  vars: Record<string, string>;
}

export function logMailClientMode(): void {
  if (config.mail.url !== "") console.info(`[mail-client] using brdysch-mail at ${config.mail.url}`);
  else if (config.nodeEnv === "production") console.error("[mail-client] MAIL_URL is not set — email verification will fail");
  else console.info("[mail-client] MAIL_URL not set — confirmation codes are printed to this log");
}

export async function sendMailViaService(input: SendTemplateMailInput): Promise<void> {
  if (config.mail.url === "") {
    if (config.nodeEnv === "production") {
      throw new Error("MAIL_URL is not configured");
    }
    console.info(`[mail:dev] to=${input.to} subject=${input.subject}\n${input.text}`);
    return;
  }

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.mail.internalToken !== "") {
    headers["X-Internal-Token"] = config.mail.internalToken;
  }

  const res = await fetch(`${config.mail.url}/internal/send`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`brdysch-mail rejected send (${res.status}): ${body}`);
  }
}
