import crypto from "crypto";
import { BunnyMigration } from "@prisma/client";
import prismadb from "@/lib/prismadb";
import { BunnyConfig, BunnyConfigError, getBunnyConfig, openConfig, sealConfig, signBunnyPath, validateBunnyConfig } from "@/lib/bunnyConfig";

export class MigrationError extends Error {
  constructor(message: string, public readonly rejected = false, public readonly statusCode?: number) { super(message); }
}
const guidPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export const ACTIVE_MIGRATION_STATES = ["scanning", "copying", "blocked", "paused", "switching"];
const epoch = new Date(0);

type Video = { guid: string; title: string; status: number; length?: number; hasMP4Fallback?: boolean; availableResolutions?: string; encodeProgress?: number };

export async function bunnyRequest(config: BunnyConfig, path: string, init: RequestInit = {}) {
  let response: Response;
  try {
    response = await fetch(`https://video.bunnycdn.com/library/${config.libraryId}/${path}`, {
      ...init,
      headers: { AccessKey: config.apiKey, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
  } catch { throw new MigrationError("Could not reach Bunny. Your progress is saved; retry when the connection is available."); }
  if (!response.ok) throw new MigrationError(`Bunny returned ${response.status}. Check the library ID and library API key, then retry.`, response.status >= 400 && response.status < 500 && response.status !== 408, response.status);
  const result = await response.json().catch(() => null);
  if (!result) throw new MigrationError("Bunny returned an unreadable response. Progress is saved; retry to recover the operation.");
  if (result.success === false) throw new MigrationError("Bunny rejected the operation. Check library permissions and the source file, then retry.", true);
  return result;
}

async function listPage(config: BunnyConfig, page: number, search?: string): Promise<{ items: Video[]; totalItems: number }> {
  const result = await bunnyRequest(config, `videos?page=${page}&itemsPerPage=100${search ? `&search=${encodeURIComponent(search)}` : ""}`);
  if (!Array.isArray(result.items) || result.items.some((item: Video) => !guidPattern.test(item.guid))) throw new MigrationError("Bunny returned an invalid video inventory.");
  return result;
}

async function probeFile(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "HEAD", redirect: "error", signal: AbortSignal.timeout(8000) });
    if (response.status === 404) return false;
    if (response.status === 403) throw new MigrationError("Source CDN denied access (HTTP 403). Check the source library's CDN token authentication key and Block Direct URL File Access / Allowed Domains settings. The library API key does not authorize CDN file downloads. No library switch has occurred.");
    if (!response.ok) throw new MigrationError(`A video file returned ${response.status}. Check CDN token authentication and referrer restrictions.`);
    if (response.headers.get("content-type")?.includes("text/html")) return false;
    return true;
  } catch (error) {
    if (error instanceof MigrationError) throw error;
    throw new MigrationError("Cannot reach the video file on the CDN. Check its hostname, token key, and access restrictions.");
  }
}

export async function chooseSourceFile(source: BunnyConfig, videoId: string, allowMp4: boolean): Promise<{ url: string; kind: string }> {
  const original = signBunnyPath(source, videoId, "original", 86400);
  let originalAccessError: MigrationError | undefined;
  try {
    if (await probeFile(original)) return { url: original, kind: "original" };
  } catch (error) {
    // Some libraries deny original downloads while allowing encoded MP4 files.
    // Try only the explicitly approved fallback, without relaxing CDN security.
    if (!allowMp4 || !(error instanceof MigrationError) || !error.message.startsWith("Source CDN denied access")) throw error;
    originalAccessError = error;
  }
  if (allowMp4) {
    const video: Video = await bunnyRequest(source, `videos/${videoId}`);
    if (video.hasMP4Fallback) {
      const resolutions = (video.availableResolutions ?? "").split(",").map((r) => parseInt(r, 10)).filter((r) => [1080, 720, 480, 360, 240].includes(r)).sort((a, b) => b - a);
      for (const resolution of resolutions) {
        const filename = `play_${resolution}p.mp4`;
        const url = signBunnyPath(source, videoId, filename, 86400);
        if (await probeFile(url)) return { url, kind: `${resolution}p MP4` };
      }
    }
  }
  if (originalAccessError) throw originalAccessError;
  throw new MigrationError("Original file is unavailable. Re-upload the original to the source library, or allow MP4 fallback if one exists. An HLS playlist cannot replace the source file.");
}

export async function verifyPlayback(config: BunnyConfig, videoId: string) {
  let response: Response;
  try {
    response = await fetch(signBunnyPath(config, videoId), { redirect: "error", signal: AbortSignal.timeout(8000) });
  } catch { throw new MigrationError("Destination playback is not reachable. Check the destination CDN hostname and token key, then retry."); }
  if (!response.ok) throw new MigrationError(`Destination playback returned ${response.status}. Check its hostname, token key, and referrer restrictions.`);
  const playlist = await response.text();
  if (!playlist.trimStart().startsWith("#EXTM3U") || !/#EXT-X-STREAM-INF|#EXTINF/.test(playlist)) throw new MigrationError("The destination did not return a playable HLS playlist.");
}

// Verify encoded MP4 migrations against the actual completed video timeline.
// Container/API duration can include longer auxiliary tracks than the video.
async function vodDuration(config: BunnyConfig, videoId: string, height: number): Promise<number> {
  const read = async (filename: string) => {
    let response: Response;
    try { response = await fetch(signBunnyPath(config, videoId, filename, 3600), { redirect: "error", signal: AbortSignal.timeout(8000) }); }
    catch { throw new MigrationError("Could not verify the encoded video duration. Progress is retained; retry when playback is reachable."); }
    if (!response.ok) throw new MigrationError(`Duration verification returned HTTP ${response.status}. Check playback access and retry.`);
    const text = await response.text();
    if (text.length > 2_000_000 || !text.trimStart().startsWith("#EXTM3U")) throw new MigrationError("Duration verification did not return a valid video playlist.");
    return text;
  };
  let playlist = await read("playlist.m3u8");
  if (!/^#EXTINF:/m.test(playlist)) {
    const lines = playlist.split(/\r?\n/);
    let variant: string | undefined;
    for (let index = 0; index < lines.length; index++) {
      if (!lines[index].startsWith("#EXT-X-STREAM-INF:")) continue;
      const resolution = lines[index].match(/RESOLUTION=\d+x(\d+)/);
      if (!resolution || Number(resolution[1]) !== height) continue;
      variant = lines.slice(index + 1).find(line => line.trim() && !line.startsWith("#"))?.trim();
      break;
    }
    if (!variant) throw new MigrationError("The expected video resolution is unavailable for duration verification. Keep the source library and review this copy.");
    const resolved = new URL(variant, `${config.hostname}/${videoId}/`);
    const prefix = `/${videoId}/`;
    if (resolved.origin !== new URL(config.hostname).origin || !resolved.pathname.startsWith(prefix) || resolved.search || resolved.hash) throw new MigrationError("Unexpected video playlist path. Duration verification was stopped.");
    const filename = resolved.pathname.slice(prefix.length);
    if (!/^(?:[a-z\d_-]+\/)*[a-z\d_.-]+$/i.test(filename) || filename.includes("..")) throw new MigrationError("Unexpected video playlist path. Duration verification was stopped.");
    playlist = await read(filename);
  }
  if (!/^#EXT-X-ENDLIST\s*$/m.test(playlist)) throw new MigrationError("The video playlist is not complete yet. Wait for processing to finish and retry.");
  const segments = [...playlist.matchAll(/^#EXTINF:([\d.]+),/gm)].map(match => Number(match[1]));
  const duration = segments.reduce((sum, segment) => sum + segment, 0);
  if (!segments.length || !segments.every(segment => Number.isFinite(segment) && segment > 0) || !Number.isFinite(duration)) throw new MigrationError("The video playlist has no valid duration. Review the copy before retrying.");
  return duration;
}

export async function verifyCopiedDuration(source: BunnyConfig, destination: BunnyConfig, item: { oldId: string; newId: string; sourceKind?: string | null }, originalLength?: number, copiedLength?: number) {
  const matches = (expected: number, actual?: number) => Number.isFinite(actual) && actual! > 0 && Math.abs(expected - actual!) <= Math.max(3, expected * 0.01);
  if (!originalLength || matches(originalLength, copiedLength)) return;
  const fallback = item.sourceKind?.match(/^(\d+)p MP4$/);
  if (fallback && copiedLength && copiedLength > 0) {
    const height = Number(fallback[1]);
    const [sourceDuration, destinationDuration] = await Promise.all([vodDuration(source, item.oldId, height), vodDuration(destination, item.newId, height)]);
    if (matches(sourceDuration, destinationDuration) && matches(destinationDuration, copiedLength)) return;
  }
  throw new MigrationError("The copied video's duration does not match its source. Review it before retrying.");
}

export function rewriteBunnyValue(value: unknown, source: BunnyConfig, destination: BunnyConfig, mapping: Map<string, string>): any {
  if (typeof value === "string") {
    let url: URL;
    try { url = new URL(value); } catch { return value; }
    if (url.hostname !== new URL(source.hostname).hostname) return value;
    const [oldId, ...path] = url.pathname.slice(1).split("/");
    if (!guidPattern.test(oldId)) return value;
    const newId = mapping.get(oldId);
    if (!newId) throw new MigrationError(`A catalogue video (${oldId}) is missing from the migration. Nothing has switched; restore it in the source library and retry.`);
    const filename = path.join("/") || "playlist.m3u8";
    // Custom/numbered source thumbnails are not guaranteed to exist after
    // re-encoding. Use the destination's generated default thumbnail instead.
    return signBunnyPath(destination, newId, /\.(?:jpe?g|png|webp|gif|avif)$/i.test(filename) ? "thumbnail.jpg" : filename);
  }
  if (Array.isArray(value)) return value.map((entry) => rewriteBunnyValue(entry, source, destination, mapping));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rewriteBunnyValue(entry, source, destination, mapping)]));
  return value;
}

export async function migrationStatus() {
  if (!prismadb.bunnyMigration || !prismadb.bunnyConfiguration) {
    throw new BunnyConfigError("The admin server is using an outdated database client. Restart the admin server to load the new video hosting models.");
  }
  let active: { libraryId: string; hostname: string } | null = null;
  let configurationError: string | null = null;
  try { const config = await getBunnyConfig(); active = { libraryId: config.libraryId, hostname: config.hostname }; }
  catch (error) { configurationError = error instanceof BunnyConfigError ? error.message : "Could not read Bunny settings."; }
  const job = await prismadb.bunnyMigration.findUnique({ where: { id: "current" } });
  if (!job) return { active, configurationError, job: null };
  const destination = openConfig(job.destinationConfig);
  const items = await prismadb.bunnyMigrationItem.findMany({ where: { runId: job.runId }, orderBy: { title: "asc" }, select: { oldId: true, newId: true, title: true, status: true, sourceKind: true, lastError: true } });
  return {
    active, configurationError,
    job: { runId: job.runId, status: job.status, allowMp4: job.allowMp4, lastError: job.lastError, updatedAt: job.updatedAt, destination: { libraryId: destination.libraryId, hostname: destination.hostname }, items },
  };
}

export async function startMigration(raw: unknown, allowMp4: boolean) {
  const pendingUploads = await prismadb.stagedUpload.count({ where: { state: { notIn: ["ready", "cancelled", "expired"] } } });
  if (pendingUploads) throw new MigrationError("Finish or cancel pending video uploads before moving the video library.");
  const destination = validateBunnyConfig(raw);
  const source = await getBunnyConfig();
  if (source.libraryId === destination.libraryId || source.hostname === destination.hostname) throw new MigrationError("Choose a different destination library and CDN hostname.");
  const encryptedSource = sealConfig(source);
  const encryptedDestination = sealConfig(destination);
  // Validate credentials before persisting or locking the catalogue.
  await Promise.all([listPage(source, 1), listPage(destination, 1)]);
  await prismadb.$transaction(async (tx) => {
    const previous = await tx.bunnyMigration.findUnique({ where: { id: "current" } });
    if (previous && ACTIVE_MIGRATION_STATES.includes(previous.status)) throw new MigrationError("A migration is already active. Resume or cancel it before starting another.");
    const data = { runId: crypto.randomUUID(), sourceConfig: encryptedSource, destinationConfig: encryptedDestination, status: "scanning", allowMp4, nextPage: 1, lastError: null, lockToken: null, lockUntil: epoch, createdAt: new Date() };
    await tx.bunnyMigration.upsert({ where: { id: "current" }, create: { id: "current", ...data }, update: data });
  });
}

async function scanPage(job: BunnyMigration, source: BunnyConfig) {
  const { items, totalItems } = await listPage(source, job.nextPage);
  const existing = await prismadb.bunnyMigrationItem.findMany({ where: { runId: job.runId, oldId: { in: items.map((item) => item.guid) } }, select: { oldId: true } });
  const known = new Set(existing.map((item) => item.oldId));
  const added = items.filter((item) => !known.has(item.guid));
  if (added.length) await prismadb.bunnyMigrationItem.createMany({ data: added.map((item) => ({ id: `${job.runId}:${item.guid}`, runId: job.runId, oldId: item.guid, title: item.title || item.guid, status: "pending" })) });
  const done = items.length < 100 || job.nextPage * 100 >= totalItems;
  await prismadb.bunnyMigration.update({ where: { id: job.id }, data: { nextPage: job.nextPage + 1, status: done ? "copying" : "scanning", lastError: null } });
}

async function processItem(job: BunnyMigration, source: BunnyConfig, destination: BunnyConfig) {
  const item = await prismadb.bunnyMigrationItem.findFirst({ where: { runId: job.runId, status: { in: ["pending", "locating", "encoding"] } }, orderBy: { updatedAt: "asc" } });
  if (!item) return false;
  try {
    let newId = item.newId;
    if (!newId) {
      // A deterministic title recovers imports whose response was lost before
      // their new GUID could be saved, instead of importing duplicates.
      const marker = `flexo-${job.runId}-${item.oldId}`;
      const recovered = (await listPage(destination, 1, marker)).items.find((video) => video.title === marker && ![5, 6].includes(video.status));
      if (recovered) {
        newId = recovered.guid;
      } else {
        if (item.importSubmittedAt) {
          if (Date.now() - item.importSubmittedAt.getTime() > 30 * 60 * 1000) throw new MigrationError("The import was submitted but is not visible in the destination library yet. Check Bunny, then retry to search again. A new copy will not be submitted automatically.");
          await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { status: "locating" } });
          return true;
        }
        const file = await chooseSourceFile(source, item.oldId, job.allowMp4);
        // Persist submission intent before the external side effect. If the
        // response is lost, subsequent steps only search for the unique title.
        await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { sourceKind: file.kind, importSubmittedAt: new Date() } });
        let result;
        try {
          result = await bunnyRequest(destination, "videos/fetch", { method: "POST", body: JSON.stringify({ url: file.url, title: marker }) });
          if (result.success === false) throw new MigrationError("Bunny rejected this video import. Check the source file and retry.", true);
        } catch (error) {
          if (error instanceof MigrationError && error.rejected) await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { importSubmittedAt: null } });
          throw error;
        }
        // Fetch Video documents a success envelope, rather than guaranteeing a
        // GUID. Discover the created video by its unique migration title.
        if (guidPattern.test(result.guid)) newId = result.guid;
        else {
          await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { status: "locating", lastError: null } });
          return true;
        }
      }
      await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { newId, status: "encoding", lastError: null } });
      return true;
    }
    const video: Video = await bunnyRequest(destination, `videos/${newId}`);
    if ([5, 6].includes(video.status)) {
      await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { newId: null, importSubmittedAt: null } });
      throw new MigrationError("Bunny could not process this copy. Retry to fetch the source video again.");
    }
    if (video.status === 4 && video.encodeProgress === 100) {
      await verifyPlayback(destination, newId);
      const original: Video = await bunnyRequest(source, `videos/${item.oldId}`);
      await verifyCopiedDuration(source, destination, { oldId: item.oldId, newId, sourceKind: item.sourceKind }, original.length, video.length);
      await bunnyRequest(destination, `videos/${newId}`, { method: "POST", body: JSON.stringify({ title: item.title }) });
      await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { status: "ready", lastError: null } });
    } else {
      await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { status: "encoding" } });
    }
  } catch (error) {
    const message = error instanceof MigrationError || error instanceof BunnyConfigError ? error.message : "Could not finish this video. Progress is saved; retry it.";
    await prismadb.bunnyMigrationItem.update({ where: { id: item.id }, data: { status: "error", lastError: message } });
    // A shared source-access failure cannot be repaired by attempting every video.
    if (error instanceof MigrationError && message.startsWith("Source CDN denied access")) {
      await prismadb.bunnyMigration.update({ where: { id: job.id }, data: { status: "blocked", lastError: message } });
    }
  }
  return true;
}

// The catalogue changes and active credentials commit in the same transaction.
// Any missing mapping or database failure leaves the original library active.
export async function switchLibrary(job: BunnyMigration, source: BunnyConfig, destination: BunnyConfig) {
  const items = await prismadb.bunnyMigrationItem.findMany({ where: { runId: job.runId } });
  if (items.some((item) => item.status !== "ready" || !item.newId)) throw new MigrationError("Every video must be ready before switching libraries.");
  const mapping = new Map(items.map((item) => [item.oldId, item.newId!]));
  // Legacy interrupted uploads can leave checkpoints after their remote video
  // was removed. Keep those records, but do not let them block a valid switch.
  // Catalogue/draft references are still validated inside the transaction below.
  const staleCheckpoints = new Set<string>();
  for (const upload of await prismadb.adminUpload.findMany({ where: { libraryId: source.libraryId } })) {
    if (mapping.has(upload.id) || upload.completed) continue;
    try { await bunnyRequest(source, `videos/${upload.id}`); }
    catch (error) {
      if (error instanceof MigrationError && error.statusCode === 404) staleCheckpoints.add(upload.id);
      else throw error;
    }
  }
  await prismadb.$transaction(async (tx) => {
    const locked = await tx.bunnyMigration.findUnique({ where: { id: job.id } });
    if (!locked || locked.runId !== job.runId || locked.lockToken !== job.lockToken || locked.status !== "switching") throw new MigrationError("The migration changed. Refresh and retry.");
    const rewrite = (value: unknown) => rewriteBunnyValue(value, source, destination, mapping);
    const changes = (record: Record<string, any>, fields: string[]) => Object.fromEntries(fields.flatMap((key) => {
      if (record[key] === null || record[key] === undefined) return [];
      const next = rewrite(record[key]);
      return JSON.stringify(next) === JSON.stringify(record[key]) ? [] : [[key, next]];
    }));
    const movies = await tx.movie.findMany({ select: { id: true, videoUrl: true, trailerUrl: true, thumbnailUrl: true, posterUrl: true, extras: true, cast: true } });
    for (const movie of movies) {
      const data = changes(movie, ["videoUrl", "trailerUrl", "thumbnailUrl", "posterUrl", "extras", "cast"]);
      if (Object.keys(data).length) await tx.movie.update({ where: { id: movie.id }, data });
    }
    const series = await tx.series.findMany({ select: { id: true, trailerUrl: true, thumbnailUrl: true, posterUrl: true, extras: true, castDetails: true } });
    for (const show of series) {
      const data = changes(show, ["trailerUrl", "thumbnailUrl", "posterUrl", "extras", "castDetails"]);
      if (Object.keys(data).length) await tx.series.update({ where: { id: show.id }, data });
    }
    for (const episode of await tx.episode.findMany({ select: { id: true, videoUrl: true } })) {
      const data = changes(episode, ["videoUrl"]);
      if (Object.keys(data).length) await tx.episode.update({ where: { id: episode.id }, data });
    }
    for (const season of await tx.season.findMany({ select: { id: true, thumbnailUrl: true } })) {
      const data = changes(season, ["thumbnailUrl"]);
      if (Object.keys(data).length) await tx.season.update({ where: { id: season.id }, data });
    }
    for (const progress of await tx.watchProgress.findMany({ select: { id: true, thumbnailUrl: true, updatedAt: true } })) {
      const data = changes(progress, ["thumbnailUrl"]);
      if (Object.keys(data).length) await tx.watchProgress.update({ where: { id: progress.id }, data: { ...data, updatedAt: progress.updatedAt } });
    }
    const rewriteDraft = (value: any, key = ""): any => {
      if (typeof value === "string" && ["videoId", "trailerId"].includes(key) && guidPattern.test(value)) {
        const next = mapping.get(value);
        if (!next) throw new MigrationError("A saved draft references a video missing from the migration. Restore that video before switching libraries.");
        return next;
      }
      if (Array.isArray(value)) return value.map((entry) => rewriteDraft(entry));
      if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, rewriteDraft(entry, name)]));
      return rewrite(value);
    };
    for (const draft of await tx.adminDraft.findMany({ where: { publishedId: null } })) {
      const next = rewriteDraft(draft.data);
      if (JSON.stringify(next) !== JSON.stringify(draft.data)) await tx.adminDraft.update({ where: { id: draft.id }, data: { data: next, revision: { increment: 1 } } });
    }
    for (const staged of await tx.stagedUpload.findMany({ where: { state: "ready", videoId: { in: [...mapping.keys()] } } })) {
      await tx.stagedUpload.update({ where: { id: staged.id }, data: { videoId: mapping.get(staged.videoId!)!, config: sealConfig(destination) } });
    }
    for (const upload of await tx.adminUpload.findMany({ where: { libraryId: source.libraryId } })) {
      const nextId = mapping.get(upload.id);
      if (!nextId) {
        if (!upload.completed && staleCheckpoints.has(upload.id)) continue;
        throw new MigrationError("An upload checkpoint is missing from the migration. Finish or remove that upload before switching.");
      }
      await tx.adminUpload.upsert({ where: { id: nextId }, create: { id: nextId, ownerId: upload.ownerId, scope: upload.scope, fingerprint: upload.fingerprint, slot: upload.slot, name: upload.name, libraryId: destination.libraryId, completed: true }, update: { libraryId: destination.libraryId, completed: true, uploadUrl: null } });
      await tx.adminUpload.delete({ where: { id: upload.id } });
    }
    await tx.bunnyConfiguration.upsert({ where: { id: "active" }, create: { id: "active", encryptedConfig: job.destinationConfig }, update: { encryptedConfig: job.destinationConfig } });
    await tx.bunnyMigration.update({ where: { id: job.id }, data: { status: "completed", lastError: null } });
  }, { maxWait: 10000, timeout: 60000 });
}

export async function advanceMigration() {
  const token = crypto.randomUUID();
  const acquired = await prismadb.bunnyMigration.updateMany({ where: { id: "current", status: { in: ["scanning", "copying", "switching"] }, lockUntil: { lt: new Date() } }, data: { lockToken: token, lockUntil: new Date(Date.now() + 120000) } });
  if (!acquired.count) return;
  try {
    const job = (await prismadb.bunnyMigration.findUnique({ where: { id: "current" } }))!;
    const source = openConfig(job.sourceConfig);
    const destination = openConfig(job.destinationConfig);
    if (job.status === "scanning") await scanPage(job, source);
    else if (job.status === "switching") await switchLibrary(job, source, destination);
    else if (!(await processItem(job, source, destination))) {
      const errors = await prismadb.bunnyMigrationItem.count({ where: { runId: job.runId, status: "error" } });
      await prismadb.bunnyMigration.update({ where: { id: job.id }, data: { status: errors ? "blocked" : "switching", lastError: errors ? "Some videos need attention. Resolve the errors and retry before switching." : null } });
    }
  } catch (error) {
    const message = error instanceof MigrationError || error instanceof BunnyConfigError ? error.message : "The migration could not continue. Progress is saved; retry to resume.";
    await prismadb.bunnyMigration.updateMany({ where: { id: "current", lockToken: token }, data: { status: "blocked", lastError: message } });
  } finally {
    await prismadb.bunnyMigration.updateMany({ where: { id: "current", lockToken: token }, data: { lockToken: null, lockUntil: epoch } });
  }
}

export async function controlMigration(action: string) {
  const job = await prismadb.bunnyMigration.findUnique({ where: { id: "current" } });
  if (!job || !ACTIVE_MIGRATION_STATES.includes(job.status)) throw new MigrationError("No active migration to update.");
  // A separate tab cannot cancel or retry while a worker holds the lease.
  if (job.lockUntil > new Date()) throw new MigrationError("A migration step is still finishing. Wait a moment and try again.");
  if (action === "cancel") {
    if (job.status === "switching") throw new MigrationError("The library switch is finishing; refresh to see its result.");
    const result = await prismadb.bunnyMigration.updateMany({ where: { id: job.id, runId: job.runId, status: job.status, lockUntil: { lt: new Date() } }, data: { status: "cancelled", lastError: null } });
    if (!result.count) throw new MigrationError("A migration step is still finishing. Try again shortly.");
    return;
  }
  if (action !== "retry") throw new MigrationError("Unknown migration action.");
  if (job.status !== "blocked") throw new MigrationError("Wait for the in-progress batch to finish before retrying failed steps.");
  await prismadb.$transaction(async (tx) => {
    const updated = await tx.bunnyMigration.updateMany({ where: { id: job.id, runId: job.runId, status: job.status, lockUntil: { lt: new Date() } }, data: { status: "scanning", nextPage: 1, lastError: null } });
    if (!updated.count) throw new MigrationError("A migration step is still finishing. Try again shortly.");
    // Existing GUIDs are preserved, so retries recover rather than duplicate copies.
    await tx.bunnyMigrationItem.updateMany({ where: { runId: job.runId, status: "error" }, data: { status: "pending", lastError: null } });
  });
}
