import type { Readable } from "node:stream";
import type { Theme, UserPublic } from "../../shared/types";
import { MIN_PASSWORD_LENGTH, hashPassword, verifyPassword } from "../auth/password";
import {
  VERIFICATION_CODE_TTL_MS,
  VERIFICATION_MAX_ATTEMPTS,
  VERIFICATION_RESEND_COOLDOWN_MS,
  emailChangeMailPayload,
  generateVerificationCode,
  hashVerificationCode,
  isVerificationCode,
  verificationCodesMatch,
} from "../auth/verification";
import {
  deleteEmailChange,
  findEmailChange,
  incrementEmailChangeAttempts,
  upsertEmailChange,
} from "../db/emailChangeCodes";
import { withTransaction } from "../db/index";
import { deleteOtherSessions } from "../db/sessions";
import {
  deleteUser,
  findAvatarKey as findAvatarRecord,
  findCredentialById,
  findUserByEmail,
  findUserById,
  normalizeEmail,
  setUserAvatar,
  updateUserEmail,
  updateUserName,
  updateUserPasswordHash,
  updateUserTheme,
} from "../db/users";
import { prepareAvatarUpload } from "../lib/avatarStore";
import { config } from "../lib/config";
import { ApiError, fail, type Fail } from "../lib/errors";
import { sendMailViaService } from "../lib/mailClient";
import {
  UploadTooLargeError,
  avatarObjectKey,
  avatarObjectPrefix,
  deleteObject,
  deleteObjectsByPrefix,
  putObjectStream,
} from "../lib/objectStore";

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
export const AVATAR_MAX_AGE_SECONDS = 31536000;

export function cleanName(value: string): string {
  const name = value.trim();
  if (name.length < 1 || name.length > 60) {
    throw new ApiError("validation_error", "Name must be 1 to 60 characters");
  }
  return name;
}

export async function updateName(userId: string, nextName: string): Promise<UserPublic | null> {
  return updateUserName(userId, cleanName(nextName));
}

export async function updateTheme(userId: string, theme: Theme): Promise<UserPublic | null> {
  return updateUserTheme(userId, theme);
}

export async function setAvatar(
  userId: string,
  file: { filename: string; mime: string; stream: Readable },
): Promise<{ ok: true; user: UserPublic } | Fail> {
  let prepared;
  try {
    prepared = prepareAvatarUpload({ mime: file.mime, filename: file.filename });
  } catch (error) {
    if (error instanceof ApiError) return fail(error.code);
    throw error;
  }
  const key = avatarObjectKey(userId, prepared.filename.replace(/\.[^.]+$/, ""), prepared.filename.split(".").pop() ?? "png");
  try {
    await putObjectStream({ key, body: file.stream, mime: prepared.mime, maxBytes: MAX_AVATAR_BYTES });
  } catch (error) {
    if (error instanceof UploadTooLargeError) return fail("upload_too_large");
    throw error;
  }
  try {
    const previous = (await findAvatarRecord(userId))?.key ?? null;
    const user = await setUserAvatar(userId, key, Date.now());
    if (previous !== null && previous !== key) await deleteObject(previous).catch(() => undefined);
    if (!user) return fail("not_found");
    return { ok: true, user };
  } catch (error) {
    await deleteObject(key).catch(() => undefined);
    throw error;
  }
}

export async function removeAvatar(userId: string): Promise<UserPublic | null> {
  const previous = await findAvatarRecord(userId);
  const user = await setUserAvatar(userId, null, Date.now());
  if (previous !== null) await deleteObject(previous.key).catch(() => undefined);
  return user;
}

export async function avatarKeyFor(userId: string): Promise<string | null> {
  return (await findAvatarRecord(userId))?.key ?? null;
}

export async function requestEmailChange(
  userId: string,
  rawNewEmail: string,
): Promise<{ newEmail: string }> {
  const newEmail = normalizeEmail(rawNewEmail);
  if (newEmail.length === 0 || newEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    throw new ApiError("validation_error", "Enter a valid email address");
  }
  const user = await findUserById(userId);
  if (!user) throw new ApiError("not_found");
  if (newEmail === normalizeEmail(user.email)) {
    throw new ApiError("validation_error", "That is already your email address");
  }
  if (await findUserByEmail(newEmail)) throw new ApiError("email_taken");

  const now = Date.now();
  const previous = await findEmailChange(userId);
  if (previous && now - previous.sentAt < VERIFICATION_RESEND_COOLDOWN_MS) {
    throw new ApiError("too_many_attempts");
  }

  const code = generateVerificationCode();
  await upsertEmailChange({
    userId,
    newEmail,
    codeHash: hashVerificationCode(userId, code),
    expiresAt: now + VERIFICATION_CODE_TTL_MS,
    sentAt: now,
  });

  try {
    await sendMailViaService(emailChangeMailPayload(user.name, code, newEmail));
  } catch (error) {
    if (previous === null) await deleteEmailChange(userId).catch(() => undefined);
    else await upsertEmailChange({ userId, ...previous }).catch(() => undefined);
    throw error;
  }
  return { newEmail };
}

export async function confirmEmailChange(userId: string, rawCode: string): Promise<UserPublic> {
  const code = rawCode.trim();
  if (!isVerificationCode(code)) throw new ApiError("verification_invalid");

  const record = await findEmailChange(userId);
  if (!record) throw new ApiError("verification_invalid");

  const now = Date.now();
  if (record.expiresAt <= now) {
    await deleteEmailChange(userId);
    throw new ApiError("verification_expired");
  }
  if (record.attempts >= VERIFICATION_MAX_ATTEMPTS) {
    await deleteEmailChange(userId);
    throw new ApiError("verification_invalid");
  }
  if (!verificationCodesMatch(record.codeHash, userId, code)) {
    const attempts = await incrementEmailChangeAttempts(userId);
    if (attempts >= VERIFICATION_MAX_ATTEMPTS) await deleteEmailChange(userId);
    throw new ApiError("verification_invalid");
  }

  const taken = await findUserByEmail(record.newEmail);
  if (taken && taken.id !== userId) throw new ApiError("email_taken");

  const updated = await withTransaction(async (trx) => {
    const next = await updateUserEmail(userId, record.newEmail, now, trx);
    await deleteEmailChange(userId, trx);
    return next;
  });
  if (!updated) throw new ApiError("not_found");
  return updated;
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  keepTokenHash: string | null,
): Promise<void> {
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new ApiError("validation_error", `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const cred = await findCredentialById(userId);
  if (!cred) throw new ApiError("not_found");
  if (!verifyPassword(currentPassword, cred.passwordHash)) {
    throw new ApiError("invalid_credentials", "Current password is incorrect");
  }
  const nextHash = hashPassword(newPassword);
  await withTransaction(async (trx) => {
    await updateUserPasswordHash(userId, nextHash, trx);
    if (keepTokenHash !== null) {
      await deleteOtherSessions(userId, keepTokenHash, trx);
    }
  });
}

export async function deleteAccount(userId: string): Promise<void> {
  await deleteUser(userId);
  await deleteObjectsByPrefix(avatarObjectPrefix(userId)).catch(() => undefined);
  await Promise.allSettled(
    config.accountDeleteWebhooks.map((baseUrl) =>
      fetch(`${baseUrl.replace(/\/+$/, "")}/internal/users/${encodeURIComponent(userId)}`, {
        method: "DELETE",
      }),
    ),
  );
}
