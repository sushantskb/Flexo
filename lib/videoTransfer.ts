import * as tus from "tus-js-client";
import { authorizeBunnyUpload, bunnyUploadOptions, bunnyUploadError, saveUploadSession } from "@/lib/bunnyUpload";

export type TransferState = {
  name?: string; state: string; progress: number; message: string;
  safeToClose: boolean; videoId?: string | null; encodeProgress?: number;
};
export type VideoTransfer = { start: () => void; abort: () => Promise<void> };
export async function getVideoStatus(query: Record<string, string>): Promise<TransferState | null> {
  const response = await fetch(`/api/admin/video-status?${new URLSearchParams(query)}`);
  if (!response.ok) throw new Error("Could not refresh video processing status. Your uploaded video is retained.");
  return response.json();
}
export function createVideoTransfer(options: {
  file?: File; scope: string; slot: string; videoId?: string;
  onUpdate: (state: TransferState) => void;
  onSuccess: (videoId: string) => void; onError: (message: string) => void;
}): VideoTransfer {
  let aborted = false, running = false;
  let upload: tus.Upload | null = null;
  let wake: (() => void) | undefined;
  const emit = (state: TransferState) => { if (!aborted) options.onUpdate(state); };
  const wait = () => new Promise<void>(resolve => {
    const timer = setTimeout(resolve, 5000);
    wake = () => { clearTimeout(timer); resolve(); };
  });
  async function monitor(videoId: string) {
    // Completion means bytes are saved; encoding continues without this browser.
    if (!aborted) options.onSuccess(videoId);
    while (!aborted) {
      try {
        const state = await getVideoStatus({ videoId });
        if (aborted) return;
        if (!state) throw new Error("Upload status unavailable.");
        emit(state);
        if (["ready", "failed"].includes(state.state)) return;
      } catch {
        emit({ videoId, state: "queued", progress: 0, safeToClose: true,
          message: "Upload saved. Processing status is temporarily unavailable; reconnecting…" });
      }
      await wait();
    }
  }
  async function run() {
    if (options.videoId && !options.file) return monitor(options.videoId);
    const file = options.file;
    if (!file) throw new Error("Select the original file to resume uploading.");
    emit({ state: "uploading_main", progress: 0, name: file.name, safeToClose: false,
      message: "Uploading to the video server. Keep this tab open." });
    const credentials = await authorizeBunnyUpload(file, options.scope, options.slot);
    if (aborted) return;
    if (!credentials.completed) {
      await new Promise<void>((resolve, reject) => {
        upload = new tus.Upload(file, {
          ...bunnyUploadOptions(file, credentials),
          onProgress: (bytes, total) => emit({ name: file.name, videoId: credentials.videoId,
            state: "uploading_main", progress: Math.min(99, bytes / total * 100), safeToClose: false,
            message: "Uploading to the video server. Keep this tab open." }),
          onSuccess: () => { void saveUploadSession(credentials.videoId, { completed: true }).then(resolve, reject); },
          onError: error => reject(new Error(bunnyUploadError(error))),
        });
        upload.start();
      });
    }
    if (!aborted) await monitor(credentials.videoId);
  }
  return {
    start() {
      if (running) return;
      running = true;
      void run().catch(error => { if (!aborted) options.onError(error.message || "Upload interrupted. Resume to continue."); }).finally(() => { running = false; });
    },
    async abort() { aborted = true; wake?.(); await upload?.abort(); },
  };
}
