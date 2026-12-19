// GET Video uses VideoModelStatus, which differs from webhook event numbers.
export function videoProcessingState(video: { status: number; encodeProgress?: number; availableResolutions?: string }, uploaded: boolean) {
  const status = video.status;
  const failed = status === 5 || status === 6;
  const ready = status === 4 || status === 8;
  const accepted = uploaded || [1, 2, 3, 4, 7, 8].includes(status);
  const state = failed ? "failed" : ready ? "ready" : status === 3 ? "encoding" : [2, 7].includes(status) ? "processing" : accepted ? "queued" : "uploading_main";
  const progress = ready ? 100 : Math.max(0, Math.min(99, Number(video.encodeProgress) || 0));
  return {
    state, progress, encodeProgress: progress, safeToClose: accepted && !failed,
    message: failed ? "Video processing failed. Reselect the original file to retry."
      : ready ? "Video ready"
      : state === "encoding" ? "Encoding / transcoding on the video server…"
      : state === "processing" ? "Processing on the video server…"
      : accepted ? "Upload saved. Queued for video processing…"
      : "Upload interrupted. Select the original file to resume.",
    resolutions: video.availableResolutions || "",
  };
}
