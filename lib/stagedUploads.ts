import crypto from "crypto";
import {
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  HeadObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StagedUpload } from "@prisma/client";
import prismadb from "@/lib/prismadb";
import { draftId } from "@/lib/adminDrafts";
import { getBunnyConfig, openConfig, sealConfig } from "@/lib/bunnyConfig";
import {
  stagingStorage,
  stagingParts,
  removeStagedObject,
} from "@/lib/stagingStorage";
import {
  STAGING_LIMIT,
  STAGING_PART_SIZE,
  useTemporaryStorage,
} from "@/lib/uploadPolicy";

export class StagingError extends Error {
  constructor(
    message: string,
    public status = 400,
    public upstreamStatus?: number,
  ) {
    super(message);
  }
}
export function stagingStatus(
  job: StagedUpload,
  extra: Record<string, unknown> = {},
) {
  return {
    id: job.id,
    name: job.name,
    size: job.size,
    state: job.state,
    videoId: job.videoId,
    error: job.lastError,
    safeToClose:
      ["transferring", "queued", "encoding", "ready"].includes(job.state) ||
      (job.state === "failed" && !!job.objectVersion),
    partSize: STAGING_PART_SIZE,
    ...extra,
  };
}
export async function ownedStagingJob(ownerId: string, id: unknown) {
  if (typeof id !== "string" || !/^[a-f\d-]{36}$/i.test(id))
    throw new StagingError("Invalid upload session.");
  const job = await prismadb.stagedUpload.findFirst({ where: { id, ownerId } });
  if (!job) throw new StagingError("Upload session not found.", 404);
  return job;
}
export async function startStaging(ownerId: string, input: any) {
  const { scope, slot, file } = input;
  if (typeof scope !== "string") throw new StagingError("Invalid draft.");
  draftId(ownerId, scope);
  if (
    typeof slot !== "string" ||
    slot.length > 160 ||
    !slot ||
    !file ||
    typeof file.name !== "string" ||
    file.name.length > 500 ||
    !Number.isSafeInteger(file.lastModified) ||
    !useTemporaryStorage(file.size)
  )
    throw new StagingError("Select a video up to 10 GB for temporary storage.");
  const fingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify([file.name, file.size, file.lastModified]))
    .digest("hex");
  let job = await prismadb.stagedUpload.findFirst({
    where: {
      ownerId,
      scope,
      slot,
      fingerprint,
      state: { notIn: ["cancelled", "expired"] },
    },
    orderBy: { createdAt: "desc" },
  });
  if (job) return stagingStatus(job);
  const activeConfig = await getBunnyConfig();
  const directSession = await prismadb.adminUpload.findFirst({
    where: { ownerId, scope, fingerprint, libraryId: activeConfig.libraryId },
  });
  if (directSession && (directSession.completed || directSession.uploadUrl))
    return { mode: "direct", state: "resume_direct", safeToClose: false };
  const storage = stagingStorage(); // Validate credentials before reserving capacity.
  const config = sealConfig(activeConfig);
  const id = crypto.randomUUID();
  // Updating one shared quota record serializes capacity reservations across tabs.
  // Transaction conflicts are retried; the reservation and job are atomic.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      job = await prismadb.$transaction(async (tx) => {
        await tx.stagingQuota.upsert({
          where: { id: "b2" },
          create: { id: "b2" },
          update: {},
        });
        const existing = await tx.stagedUpload.findFirst({
          where: {
            ownerId,
            scope,
            slot,
            fingerprint,
            state: { notIn: ["cancelled", "expired"] },
          },
          orderBy: { createdAt: "desc" },
        });
        if (existing) return existing;
        const reserved = await tx.stagingQuota.updateMany({
          where: {
            id: "b2",
            reservedBytes: { lte: STAGING_LIMIT - file.size },
          },
          data: { reservedBytes: { increment: file.size } },
        });
        if (!reserved.count) return null;
        return tx.stagedUpload.create({
          data: {
            id,
            ownerId,
            scope,
            slot,
            fingerprint,
            name: file.name,
            size: file.size,
            contentType: file.type || "application/octet-stream",
            objectKey: `staging/${ownerId}/${id}`,
            config,
          },
        });
      });
      break;
    } catch (error: any) {
      if (error.code !== "P2034" || attempt === 3) throw error;
    }
  }
  if (!job)
    return {
      state: "waiting",
      safeToClose: false,
      message:
        "Waiting for temporary storage space. Keep this tab open; completed transfers free space automatically.",
    };
  if (job.state !== "initializing" || job.uploadId) return stagingStatus(job);
  const lockToken = crypto.randomUUID();
  const locked = await prismadb.stagedUpload.updateMany({
    where: { id: job.id, state: "initializing", lockUntil: { lt: new Date() } },
    data: { lockToken, lockUntil: new Date(Date.now() + 60000) },
  });
  if (!locked.count) return stagingStatus(job);
  try {
    const result = await storage.client.send(
      new CreateMultipartUploadCommand({
        Bucket: storage.bucket,
        Key: job.objectKey,
        ContentType: job.contentType,
      }),
    );
    job = await prismadb.stagedUpload.update({
      where: { id: job.id },
      data: {
        uploadId: result.UploadId,
        state: "uploading_temp",
        lockToken: null,
        lockUntil: new Date(0),
      },
    });
    return stagingStatus(job);
  } catch {
    await prismadb.stagedUpload.update({
      where: { id: job.id },
      data: {
        state: "failed",
        lastError: "Could not initialize temporary storage. Retry this upload.",
        lockToken: null,
        lockUntil: new Date(0),
      },
    });
    throw new StagingError(
      "Could not initialize temporary storage. Check the storage settings and retry.",
      502,
    );
  }
}
export async function signedStagingPart(job: StagedUpload, part: number) {
  if (
    job.state !== "uploading_temp" ||
    !job.uploadId ||
    !Number.isInteger(part) ||
    part < 1 ||
    part > Math.ceil(job.size / STAGING_PART_SIZE)
  )
    throw new StagingError("Invalid upload part.");
  const { bucket, client } = stagingStorage();
  const size = Math.min(
    STAGING_PART_SIZE,
    job.size - (part - 1) * STAGING_PART_SIZE,
  );
  const url = await getSignedUrl(
    client,
    new UploadPartCommand({
      Bucket: bucket,
      Key: job.objectKey,
      UploadId: job.uploadId,
      PartNumber: part,
      ContentLength: size,
    }),
    { expiresIn: 3600 },
  );
  await prismadb.stagedUpload.update({
    where: { id: job.id },
    data: { updatedAt: new Date() },
  });
  return { url, size };
}
export async function finishStaging(job: StagedUpload) {
  if (job.state !== "uploading_temp") return advanceStagedUpload(job.id);
  const lockToken = crypto.randomUUID();
  const claimed = await prismadb.stagedUpload.updateMany({
    where: {
      id: job.id,
      state: "uploading_temp",
      lockUntil: { lt: new Date() },
    },
    data: { lockToken, lockUntil: new Date(Date.now() + 90000) },
  });
  if (!claimed.count)
    return stagingStatus(
      await prismadb.stagedUpload.findUniqueOrThrow({ where: { id: job.id } }),
    );
  try {
    const { bucket, client } = stagingStorage();
    // HEAD recovers a successful CompleteMultipartUpload whose response was lost.
    let head;
    try {
      head = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: job.objectKey }),
      );
    } catch (error: any) {
      if (error.$metadata?.httpStatusCode !== 404 && error.name !== "NotFound")
        throw error;
    }
    if (!head) {
      const parts = await stagingParts(job);
      const count = Math.ceil(job.size / STAGING_PART_SIZE);
      if (
        parts.length !== count ||
        parts.some(
          (part, i) =>
            part.PartNumber !== i + 1 ||
            !part.ETag ||
            part.Size !==
              Math.min(STAGING_PART_SIZE, job.size - i * STAGING_PART_SIZE),
        )
      )
        throw new StagingError(
          "Some video parts are missing. Reselect the original file to resume.",
        );
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: job.objectKey,
          UploadId: job.uploadId!,
          MultipartUpload: {
            Parts: parts.map((p) => ({
              PartNumber: p.PartNumber,
              ETag: p.ETag,
            })),
          },
        }),
      );
      head = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: job.objectKey }),
      );
    }
    if (head.ContentLength !== job.size || !head.VersionId)
      throw new StagingError(
        "Temporary video verification failed. The source has been retained.",
        502,
      );
    await prismadb.stagedUpload.update({
      where: { id: job.id },
      data: { state: "stored", objectVersion: head.VersionId, lastError: null },
    });
  } finally {
    await prismadb.stagedUpload.updateMany({
      where: { id: job.id, lockToken },
      data: { lockToken: null, lockUntil: new Date(0) },
    });
  }
  return advanceStagedUpload(job.id);
}
async function releaseStaging(job: StagedUpload) {
  await removeStagedObject(job);
  await prismadb.$transaction(async (tx) => {
    const released = await tx.stagedUpload.updateMany({
      where: { id: job.id, released: false },
      data: { released: true },
    });
    if (released.count)
      await tx.stagingQuota.update({
        where: { id: "b2" },
        data: { reservedBytes: { decrement: job.size } },
      });
  });
}
async function providerRequest(job: StagedUpload, path: string, body?: object) {
  const config = openConfig(job.config);
  const response = await fetch(
    `https://video.bunnycdn.com/library/${config.libraryId}/${path}`,
    {
      method: body ? "POST" : "GET",
      headers: { AccessKey: config.apiKey, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new StagingError(
      "The video server could not update this transfer. Progress is saved; retry shortly.",
      502,
      response.status,
    );
  return response.json();
}
export async function advanceStagedUpload(id: string) {
  let job = await prismadb.stagedUpload.findUniqueOrThrow({ where: { id } });
  if (job.state === "ready") {
    if (!job.released) await releaseStaging(job);
    return stagingStatus(job);
  }
  if (job.state === "uploading_temp") {
    const { bucket, client } = stagingStorage();
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: bucket, Key: job.objectKey }),
      );
      if (head.ContentLength === job.size && head.VersionId)
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: { state: "stored", objectVersion: head.VersionId },
        });
      else return stagingStatus(job);
    } catch {
      return stagingStatus(job);
    }
  }
  if (
    !["stored", "submitting", "transferring", "queued", "encoding"].includes(
      job.state,
    )
  )
    return stagingStatus(job);
  const lockToken = crypto.randomUUID();
  const locked = await prismadb.stagedUpload.updateMany({
    where: { id, lockUntil: { lt: new Date() } },
    data: { lockToken, lockUntil: new Date(Date.now() + 90000) },
  });
  if (!locked.count) return stagingStatus(job);
  try {
    if (!job.videoId) {
      const marker = `flixo-staging-${job.id}-${job.attempt || 0}`;
      const found = await providerRequest(
        job,
        `videos?page=1&itemsPerPage=100&search=${encodeURIComponent(marker)}`,
      );
      const video = found.items?.find((item: any) => item.title === marker);
      if (video) {
        const config = openConfig(job.config);
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: { videoId: video.guid, state: "transferring", lastError: null },
        });
        await prismadb.adminUpload.upsert({
          where: { id: video.guid },
          create: {
            id: video.guid,
            ownerId: job.ownerId,
            scope: job.scope,
            fingerprint: job.fingerprint,
            libraryId: config.libraryId,
          },
          update: {},
        });
      } else if (!job.submittedAt) {
        const { bucket, client } = stagingStorage();
        const url = await getSignedUrl(
          client,
          new GetObjectCommand({
            Bucket: bucket,
            Key: job.objectKey,
            VersionId: job.objectVersion!,
          }),
          { expiresIn: 7 * 86400 },
        );
        // Submission intent prevents duplicates when an upstream ACK is lost.
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: { submittedAt: new Date(), state: "submitting" },
        });
        let result;
        try {
          result = await providerRequest(job, "videos/fetch", {
            url,
            title: marker,
          });
        } catch (error) {
          if (
            error instanceof StagingError &&
            error.upstreamStatus &&
            error.upstreamStatus >= 400 &&
            error.upstreamStatus < 500 &&
            error.upstreamStatus !== 408
          ) {
            await prismadb.stagedUpload.update({
              where: { id },
              data: { state: "failed", submittedAt: null },
            });
          }
          throw error;
        }
        if (result.success === false) {
          await prismadb.stagedUpload.update({
            where: { id },
            data: { submittedAt: null, state: "stored" },
          });
          throw new StagingError(
            "The video server declined the transfer. The temporary copy is safe; retry shortly.",
            502,
          );
        }
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: { state: "transferring", lastError: null },
        });
      } else if (Date.now() - job.submittedAt.getTime() > 30 * 60000) {
        await prismadb.stagedUpload.update({
          where: { id },
          data: {
            lastError:
              "The transfer was submitted but is not visible yet. Retry status to search again; no duplicate upload will be created.",
          },
        });
      }
    }
    if (job.videoId) {
      const video = await providerRequest(job, `videos/${job.videoId}`);
      if ([5, 6].includes(video.status)) {
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: {
            state: "failed",
            lastError:
              "The video server could not process this file. The temporary source is retained. Retry transfer.",
          },
        });
      } else if (video.status === 4) {
        await providerRequest(job, `videos/${job.videoId}`, {
          title: job.name,
        });
        await prismadb.adminUpload.update({
          where: { id: job.videoId },
          data: { completed: true },
        });
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: { state: "ready", lastError: null },
        });
        await releaseStaging(job);
      } else {
        job = await prismadb.stagedUpload.update({
          where: { id },
          data: {
            state:
              video.status === 3
                ? "encoding"
                : [1, 2].includes(video.status)
                  ? "queued"
                  : "transferring",
            lastError: null,
          },
        });
        return stagingStatus(job, {
          encodeProgress: video.encodeProgress || 0,
        });
      }
    }
    return stagingStatus(
      await prismadb.stagedUpload.findUniqueOrThrow({ where: { id } }),
    );
  } catch (error) {
    await prismadb.stagedUpload.update({
      where: { id },
      data: {
        lastError:
          error instanceof StagingError
            ? error.message
            : "Transfer status is temporarily unavailable. Your saved progress is retained.",
      },
    });
    throw error;
  } finally {
    await prismadb.stagedUpload.updateMany({
      where: { id, lockToken },
      data: { lockToken: null, lockUntil: new Date(0) },
    });
  }
}
export async function cancelStagedUpload(job: StagedUpload, expired = false) {
  if (
    [
      "stored",
      "submitting",
      "transferring",
      "queued",
      "encoding",
      "ready",
    ].includes(job.state)
  )
    throw new StagingError(
      "This video is already on the server. Its background transfer is retained.",
    );
  const claimed = await prismadb.stagedUpload.updateMany({
    where: {
      id: job.id,
      state: job.state,
      ...(expired ? { updatedAt: job.updatedAt } : {}),
      lockUntil: { lt: new Date() },
    },
    data: {
      state: expired ? "expired" : "cancelled",
      lockUntil: new Date(Date.now() + 60000),
    },
  });
  if (!claimed.count)
    throw new StagingError("The upload is busy. Retry shortly.", 409);
  const current = await prismadb.stagedUpload.findUniqueOrThrow({
    where: { id: job.id },
  });
  try {
    await releaseStaging(current);
  } finally {
    await prismadb.stagedUpload.update({
      where: { id: job.id },
      data: { lockUntil: new Date(0) },
    });
  }
  return stagingStatus(current);
}
export async function retryStagedUpload(job: StagedUpload) {
  if (job.state !== "failed") return advanceStagedUpload(job.id);
  if (!job.objectVersion) {
    await cancelStagedUpload(job);
    return { state: "cancelled" };
  }
  await prismadb.stagedUpload.updateMany({
    where: { id: job.id, state: "failed", lockUntil: { lt: new Date() } },
    data: {
      state: "stored",
      videoId: null,
      submittedAt: null,
      lastError: null,
      attempt: { increment: 1 },
    },
  });
  return advanceStagedUpload(job.id);
}
export async function maintainStagedUploads(limit = 15) {
  const jobs = await prismadb.stagedUpload.findMany({
    where: {
      OR: [
        {
          state: {
            in: ["stored", "submitting", "transferring", "queued", "encoding"],
          },
        },
        { state: "ready", released: false },
        {
          state: {
            in: ["initializing", "uploading_temp", "cancelled", "expired"],
          },
          released: false,
          updatedAt: { lt: new Date(Date.now() - 24 * 3600000) },
        },
      ],
    },
    orderBy: { updatedAt: "asc" },
    take: limit,
  });
  for (const job of jobs) {
    try {
      if (job.state === "uploading_temp") {
        const recovered = await advanceStagedUpload(job.id);
        if (recovered.state === "uploading_temp")
          await cancelStagedUpload(job, true);
      } else if (["initializing", "cancelled", "expired"].includes(job.state))
        await cancelStagedUpload(job, true);
      else await advanceStagedUpload(job.id);
    } catch {
      /* Durable state is retried on the next scheduled run. */
    }
  }
  return { checked: jobs.length };
}

// Explicit replacement by a direct upload: verify the original local file first,
// stop the remote import, then clear only this job's temporary object/checkpoint.
export async function switchStagedToDirect(job: StagedUpload, file: any) {
  if (
    !file ||
    typeof file.name !== "string" ||
    !Number.isSafeInteger(file.size) ||
    !Number.isSafeInteger(file.lastModified)
  )
    throw new StagingError(
      "Select the original local video to switch upload methods.",
    );
  const fingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify([file.name, file.size, file.lastModified]))
    .digest("hex");
  if (fingerprint !== job.fingerprint)
    throw new StagingError(
      "That is a different file. Select the original video used for this background upload.",
    );
  if (job.state === "ready")
    throw new StagingError(
      "This video is already ready. Reload the draft to use the completed video.",
      409,
    );
  if (job.state === "cancelled" && job.released) return stagingStatus(job);
  const lockToken = crypto.randomUUID();
  const locked = await prismadb.stagedUpload.updateMany({
    where: { id: job.id, state: job.state, lockUntil: { lt: new Date() } },
    data: {
      state: "switching_direct",
      lockToken,
      lockUntil: new Date(Date.now() + 60000),
    },
  });
  if (!locked.count)
    throw new StagingError(
      "The transfer is updating. Retry switching in a moment.",
      409,
    );
  try {
    if (!job.videoId && job.submittedAt) {
      const marker = `flixo-staging-${job.id}-${job.attempt || 0}`;
      const inventory = await providerRequest(
        job,
        `videos?page=1&itemsPerPage=100&search=${encodeURIComponent(marker)}`,
      );
      const found = inventory.items?.find(
        (video: any) => video.title === marker,
      );
      if (!found)
        throw new StagingError(
          "The accepted import is still being identified. Retry switching shortly; its temporary copy is retained.",
          409,
        );
      job = await prismadb.stagedUpload.update({
        where: { id: job.id },
        data: { videoId: found.guid },
      });
    }
    if (job.videoId) {
      const config = openConfig(job.config);
      const response = await fetch(
        `https://video.bunnycdn.com/library/${config.libraryId}/videos/${job.videoId}`,
        {
          method: "DELETE",
          headers: { AccessKey: config.apiKey },
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok && response.status !== 404)
        throw new StagingError(
          "Could not stop the background import. The saved source is retained; retry switching.",
          502,
        );
      await prismadb.adminUpload.deleteMany({
        where: { id: job.videoId, ownerId: job.ownerId, scope: job.scope },
      });
    }
    const cancelled = await prismadb.stagedUpload.update({
      where: { id: job.id },
      data: { state: "cancelled", lastError: null },
    });
    await releaseStaging(cancelled);
    return stagingStatus(cancelled);
  } catch (error) {
    await prismadb.stagedUpload.update({
      where: { id: job.id },
      data: {
        state: "switching_direct",
        lastError:
          "The switch did not finish. Retry switching to direct upload.",
      },
    });
    throw error;
  } finally {
    await prismadb.stagedUpload.updateMany({
      where: { id: job.id, lockToken },
      data: { lockToken: null, lockUntil: new Date(0) },
    });
  }
}
