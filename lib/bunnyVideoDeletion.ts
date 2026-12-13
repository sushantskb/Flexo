import prismadb from "@/lib/prismadb";
import { BunnyConfig, getBunnyConfig } from "@/lib/bunnyConfig";
// Stored playback URLs contain the Bunny video GUID, not a separate video ID.
export class BunnyDeletionError extends Error {}

export function bunnyVideoId(videoUrl: string, configuredHost = process.env.BUNNY_HOSTNAME?.trim()): string {
  if (!configuredHost) throw new BunnyDeletionError("Bunny video hostname is not configured.");
  let url: URL;
  let host: URL;
  try {
    url = new URL(videoUrl);
    host = new URL(configuredHost.includes("://") ? configuredHost : `https://${configuredHost}`);
  } catch {
    throw new BunnyDeletionError("Cannot identify this episode's Bunny video. No episode was deleted.");
  }
  const match = url.pathname.match(/^\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/playlist\.m3u8$/i);
  if (url.hostname !== host.hostname || !match) {
    throw new BunnyDeletionError("This episode does not have a recognized Bunny playback URL. No episode was deleted.");
  }
  return match[1];
}

export async function deleteBunnyVideo(videoId: string, config?: BunnyConfig): Promise<void> {
  const { libraryId, apiKey } = config ?? await getBunnyConfig();
  if (!libraryId || !apiKey) throw new BunnyDeletionError("Bunny video deletion is not configured.");
  let response: Response;
  try {
    response = await fetch(`https://video.bunnycdn.com/library/${encodeURIComponent(libraryId)}/videos/${encodeURIComponent(videoId)}`, {
      method: "DELETE",
      headers: { AccessKey: apiKey },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new BunnyDeletionError("Could not reach Bunny. The episode record was kept; retry deletion.");
  }
  // An already absent video is safe to retry after a previous partial failure.
  if (response.status !== 404 && !response.ok) throw new BunnyDeletionError(`Bunny rejected video deletion (${response.status}). The episode record was kept; retry deletion.`);
  const result = response.status === 404 ? null : await response.json().catch(() => null);
  if (result?.success === false) throw new BunnyDeletionError("Bunny did not delete the video. The episode record was kept; retry deletion.");
  await prismadb.adminUpload.deleteMany({ where: { id: videoId } });
}
