import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import type { SendTemplateMailInput } from "../lib/mailClient";

export const VERIFICATION_CODE_TTL_MS = 15 * 60 * 1000;
export const VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
export const VERIFICATION_MAX_ATTEMPTS = 5;

const CODE_RE = /^\d{6}$/;

export function generateVerificationCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export function isVerificationCode(value: string): boolean {
  return CODE_RE.test(value);
}

export function hashVerificationCode(userId: string, code: string): string {
  return createHash("sha256").update(`${userId}:${code}`).digest("hex");
}

export function verificationCodesMatch(expectedHash: string, userId: string, code: string): boolean {
  const actual = Buffer.from(hashVerificationCode(userId, code), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function verificationMailPayload(name: string, code: string, to: string): SendTemplateMailInput {
  return {
    to,
    subject: `Your Brdysch confirmation code: ${code}`,
    text: [
      `Hi ${name},`,
      "",
      `Your email confirmation code is ${code}.`,
      "It expires in 15 minutes.",
      "",
      "If you did not create a Brdysch account, you can ignore this email.",
    ].join("\n"),
    template: "verification",
    vars: { name, code },
  };
}

export function emailChangeMailPayload(
  name: string,
  code: string,
  newEmail: string,
): SendTemplateMailInput {
  return {
    to: newEmail,
    subject: `Confirm your new Brdysch email address: ${code}`,
    text: [
      `Hi ${name},`,
      "",
      `Use code ${code} to confirm ${newEmail} as your new Brdysch email address.`,
      "It expires in 15 minutes.",
      "",
      "If you did not ask for this change, ignore this email.",
    ].join("\n"),
    template: "email-change",
    vars: { name, code, email: newEmail },
  };
}
