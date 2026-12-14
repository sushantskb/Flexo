import * as tus from "tus-js-client";
import {
  authorizeBunnyUpload,
  bunnyUploadOptions,
  bunnyUploadError,
  saveUploadSession,
} from "@/lib/bunnyUpload";
import { STAGING_PART_SIZE, useTemporaryStorage } from "@/lib/uploadPolicy";

export type TransferState = {
  id?: string;
  name?: string;
  state: string;
  progress: number;
  message: string;
  safeToClose: boolean;
  videoId?: string | null;
  encodeProgress?: number;
  error?: string | null;
};
export type VideoTransfer = { start: () => void; abort: () => Promise<void> };
export async function stagingRequest(action: string, data: object = {}) {
  const response = await fetch("/api/admin/staging", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...data }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(
      result.message || "Could not update the upload. Retry shortly.",
    );
  return result;
}
export async function getStagedUpload(query: Record<string, string>) {
  const response = await fetch(
    `/api/admin/staging?${new URLSearchParams(query)}`,
  );
  if (!response.ok)
    throw new Error("Could not restore upload progress. Retry shortly.");
  return response.json();
}
export function describeTransfer(job: any, progress = 0): TransferState {
  const messages: Record<string, string> = {
    initializing: "Preparing temporary storage…",
    waiting: "Waiting for temporary storage space. Keep this tab open.",
    uploading_temp: "Uploading to temporary storage…",
    stored: "Saved to temporary storage. Preparing server transfer…",
    submitting: "Handing the video to the video server…",
    transferring: "Transferring to the video server…",
    queued: "Queued for video processing. Waiting for the video server…",
    encoding: "Processing on the video server…",
    ready: "Video ready",
    failed: "Upload needs attention. Your saved progress is retained.",
    expired: "Temporary upload expired. Select the original file to restart.",
    cancelled: "Temporary upload cancelled.",
  };
  return {
    ...job,
    progress:
      job.state === "ready"
        ? 100
        : job.state === "encoding"
          ? job.encodeProgress || 0
          : progress,
    message: job.error || messages[job.state] || "Preparing upload…",
    safeToClose: !!job.safeToClose,
  };
}
export function createVideoTransfer(options: {
  file?: File;
  scope: string;
  slot: string;
  jobId?: string;
  method?: "direct" | "background";
  onUpdate: (state: TransferState) => void;
  onSuccess: (videoId: string) => void;
  onError: (message: string) => void;
}): VideoTransfer {
  let aborted = false,
    running = false,
    jobId = options.jobId;
  let upload: tus.Upload | null = null;
  let xhr: XMLHttpRequest | null = null;
  let wake: (() => void) | undefined;
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        wake = undefined;
        resolve();
      }, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  const emit = (state: TransferState) => {
    if (!aborted) options.onUpdate(state);
  };
  async function putPart(url: string, part: Blob, base: number, total: number) {
    await new Promise<void>((resolve, reject) => {
      xhr = new XMLHttpRequest();
      xhr.open("PUT", url);
      xhr.timeout = 15 * 60000;
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable)
          emit(
            describeTransfer(
              { id: jobId, state: "uploading_temp" },
              Math.min(99, ((base + event.loaded) / total) * 100),
            ),
          );
      };
      xhr.onload = () =>
        xhr!.status >= 200 && xhr!.status < 300
          ? resolve()
          : reject(
              new Error(
                "Temporary storage could not accept this part. Retry to resume.",
              ),
            );
      xhr.onerror = () =>
        reject(
          new Error(
            "Temporary storage connection interrupted. Check your connection and storage CORS settings, then resume.",
          ),
        );
      xhr.ontimeout = xhr.onerror;
      xhr.onabort = () => reject(new Error("Upload paused."));
      xhr.send(part);
    });
  }
  async function staged() {
    let job: any;
    if (jobId) job = await getStagedUpload({ id: jobId });
    else {
      const file = options.file!;
      do {
        if (aborted) return;
        job = await stagingRequest("start", {
          scope: options.scope,
          slot: options.slot,
          file: {
            name: file.name,
            size: file.size,
            lastModified: file.lastModified,
            type: file.type,
          },
        });
        if (job.mode === "direct") return direct(true);
        emit(describeTransfer(job));
        if (job.state === "waiting")
          await stagingRequest("maintain").catch(() => {});
        if (job.state === "waiting" || job.state === "initializing")
          await wait(5000);
      } while (job.state === "waiting" || job.state === "initializing");
      jobId = job.id;
    }
    if (job.state === "failed")
      job = await stagingRequest("retry", { id: jobId });
    if (job.state === "cancelled" && options.file) {
      jobId = undefined;
      return staged();
    }
    if (["expired", "cancelled"].includes(job.state))
      throw new Error(
        "Select the original file again to restart this temporary upload.",
      );
    if (job.state === "uploading_temp") {
      const restored = await getStagedUpload({ id: jobId! });
      if (restored.state !== "uploading_temp") job = restored;
      else {
        if (!options.file)
          throw new Error(
            "Select the original file again to resume uploading to temporary storage.",
          );
        const file = options.file;
        const completed = new Map<number, number>(
          (restored.parts || []).map((part: any) => [part.number, part.size]),
        );
        let uploaded = [...completed.values()].reduce(
          (sum, size) => sum + size,
          0,
        );
        emit(describeTransfer(job, (uploaded / file.size) * 100));
        for (
          let part = 1;
          part <= Math.ceil(file.size / STAGING_PART_SIZE);
          part++
        ) {
          if (aborted) return;
          if (completed.has(part)) continue;
          const blob = file.slice(
            (part - 1) * STAGING_PART_SIZE,
            part * STAGING_PART_SIZE,
          );
          let successful = false;
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              const signed = await stagingRequest("part", { id: jobId, part });
              if (aborted) return;
              await putPart(signed.url, blob, uploaded, file.size);
              successful = true;
              break;
            } catch (error) {
              if (aborted) return;
              if (attempt === 3) throw error;
              await wait(1000 * (attempt + 1));
            }
          }
          if (successful) uploaded += blob.size;
        }
        if (aborted) return;
        job = await stagingRequest("complete", { id: jobId });
      }
    }
    let failures = 0;
    while (!aborted) {
      emit(describeTransfer(job));
      if (job.state === "ready" && job.videoId) {
        options.onSuccess(job.videoId);
        return;
      }
      if (["failed", "expired", "cancelled"].includes(job.state))
        throw new Error(
          job.error || "Video transfer failed. Retry the saved transfer.",
        );
      await wait(5000);
      if (aborted) return;
      try {
        job = await stagingRequest("advance", { id: jobId });
        failures = 0;
      } catch (error) {
        failures++;
        emit({
          ...describeTransfer(job),
          message:
            "Connection interrupted. Server transfer is retained; reconnecting…",
        });
        if (failures >= 12) throw error;
      }
    }
  }
  async function direct(resuming = false) {
    const file = options.file!;
    emit({
      state: "uploading_main",
      progress: 0,
      message: resuming
        ? "Resuming the saved upload directly to the video server. Keep this tab open."
        : options.method === "background" && !useTemporaryStorage(file.size)
          ? "File exceeds 10 GB. Uploading directly to the video server; keep this tab open."
          : "Uploading directly to the video server. Keep this tab open.",
      safeToClose: false,
    });
    const credentials = await authorizeBunnyUpload(file, options.scope, options.slot);
    if (aborted) return;
    if (credentials.completed) {
      options.onSuccess(credentials.videoId);
      return;
    }
    await new Promise<void>((resolve, reject) => {
      upload = new tus.Upload(file, {
        ...bunnyUploadOptions(file, credentials),
        onProgress: (bytes, total) =>
          emit({
            state: "uploading_main",
            progress: (bytes / total) * 100,
            message:
              "Uploading directly to the video server. Keep this tab open.",
            safeToClose: false,
          }),
        onSuccess: () => {
          void saveUploadSession(credentials.videoId, { completed: true }).then(
            () => {
              if (!aborted) options.onSuccess(credentials.videoId);
              resolve();
            },
            reject,
          );
        },
        onError: (error) => reject(new Error(bunnyUploadError(error))),
      });
      upload.start();
    });
  }
  return {
    start() {
      if (running) return;
      aborted = false;
      running = true;
      void (
        jobId ||
        (options.method === "background" &&
          options.file &&
          useTemporaryStorage(options.file.size))
          ? staged()
          : direct()
      )
        .catch((error) => {
          if (!aborted)
            options.onError(
              error instanceof Error
                ? error.message
                : "Upload interrupted. Retry to resume.",
            );
        })
        .finally(() => {
          running = false;
        });
    },
    async abort() {
      aborted = true;
      wake?.();
      xhr?.abort();
      await upload?.abort();
    },
  };
}
