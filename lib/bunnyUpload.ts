import type { UploadOptions } from "tus-js-client";

export interface UploadCredentials {
  videoId: string;
  transport?: "browser" | "relay";
  libraryId: string;
  expires: number;
  signature: string;
  uploadUrl?: string;
  completed?: boolean;
  uploadedBytes?: number;
}

export async function authorizeBunnyUpload(
  file: File,
  scope = "series:new",
  slot?: string,
): Promise<UploadCredentials> {
  const response = await fetch("/api/admin/create-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: file.name,
      scope,
      slot,
      file: {
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        type: file.type,
      },
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      result.error || result.message || "Could not authorize video upload.",
    );
  if (
    !result.videoId ||
    !result.libraryId ||
    !result.expires ||
    !result.signature
  )
    throw new Error(
      "The video service returned incomplete upload credentials. Try again.",
    );
  return result;
}

export function bunnyUploadOptions(
  file: File,
  credentials: UploadCredentials,
  onRetry?: (message: string) => void,
): UploadOptions {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const filetype =
    file.type ||
    (
      {
        mkv: "video/x-matroska",
        mp4: "video/mp4",
        mov: "video/quicktime",
        webm: "video/webm",
        avi: "video/x-msvideo",
      } as Record<string, string>
    )[extension || ""] ||
    "application/octet-stream";
  const browserDirect = credentials.transport === "browser";
  const endpoint = browserDirect ? "https://video.bunnycdn.com/tusupload" : `/api/admin/tus/${credentials.videoId}`;
  return {
    endpoint,
    ...(browserDirect ? {
      headers: {
        AuthorizationSignature: credentials.signature,
        AuthorizationExpire: String(credentials.expires),
        VideoId: credentials.videoId,
        LibraryId: credentials.libraryId,
      },
      onAfterResponse: async (request, response) => {
        if (request.getMethod() === "POST" && response.getStatus() === 201) {
          const location = response.getHeader("Location");
          const uploadUrl = location ? new URL(location, endpoint).href : "";
          if (!/^https:\/\/video\.bunnycdn\.com\/tusupload\/[a-f\d-]+$/i.test(uploadUrl)) throw new Error("The video server returned an invalid upload session.");
          await saveUploadSession(credentials.videoId, { uploadUrl });
        }
      },
    } : {}),
    chunkSize: 2 * 1024 * 1024,
    retryDelays: [
      0, 1000, 3000, 5000, 10000, 20000, 30000, 60000, 120000, 120000,
    ],
    onShouldRetry: (error, attempt, options) => {
      const status = error.originalResponse?.getStatus() || 0;
      const retry =
        status === 0 || status >= 500 || [408, 409, 423, 429].includes(status);
      if (retry) {
        const wait = Math.ceil((options.retryDelays?.[attempt] || 0) / 1000);
        onRetry?.(
          `Connection interrupted. Uploaded chunks are saved; retrying${wait ? ` in ${wait}s` : ""}…`,
        );
      }
      return retry;
    },
    metadata: { filetype, title: file.name },
    storeFingerprintForResuming: false,
    ...(credentials.uploadUrl ? { uploadUrl: browserDirect ? credentials.uploadUrl : endpoint } : {}),
  };
}

export function bunnyUploadError(error: unknown): string {
  const detail = error as {
    originalResponse?: { getStatus?: () => number };
    message?: string;
  };
  const status = detail?.originalResponse?.getStatus?.();
  if (status === 401 || status === 403)
    return "Video server rejected the upload credentials. Select the file again to authorize a new upload.";
  if (status === 413)
    return "Video server rejected the upload size. Check the video and your library limits.";
  if (status === 429)
    return "Video server is limiting uploads. Wait a moment, then resume.";
  if (!status)
    return "The upload connection to Video server was interrupted. Uploaded chunks are still saved. Resume to continue from the saved position; if it repeatedly fails, reselect the original local file.";
  return `Video server could not complete the upload (HTTP ${status}). Retry to resume the saved upload.`;
}

export async function saveUploadSession(
  videoId: string,
  patch: { uploadUrl?: string; completed?: boolean },
) {
  const response = await fetch("/api/admin/upload-session", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoId, ...patch }),
  });
  if (!response.ok)
    throw new Error(
      "The upload checkpoint could not be saved. Retry before leaving this page.",
    );
}
