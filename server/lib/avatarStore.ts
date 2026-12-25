import { ApiError } from "./errors";
import { newId } from "./ids";

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

export function prepareAvatarUpload(input: { mime: string; filename: string }): {
  filename: string;
  mime: string;
} {
  const mime = input.mime.toLowerCase().split(";")[0]?.trim() ?? "";
  const ext = EXTENSION_BY_MIME[mime];
  if (!ext) {
    throw new ApiError("unsupported_media_type", `Unsupported image type: ${input.mime || "unknown"}`);
  }
  return { filename: `${newId()}.${ext}`, mime };
}
