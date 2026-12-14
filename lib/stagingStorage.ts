import {
  S3Client,
  ListPartsCommand,
  DeleteObjectCommand,
  AbortMultipartUploadCommand,
} from "@aws-sdk/client-s3";
import type { StagedUpload } from "@prisma/client";

export function stagingStorage() {
  const {
    B2_ENDPOINT,
    B2_BUCKET_NAME,
    B2_ACCESS_KEY_ID,
    B2_SECRET_ACCESS_KEY,
  } = process.env;
  if (
    !B2_ENDPOINT ||
    !B2_BUCKET_NAME ||
    !B2_ACCESS_KEY_ID ||
    !B2_SECRET_ACCESS_KEY
  )
    throw new Error("Temporary storage is not configured on this server.");
  const url = new URL(B2_ENDPOINT);
  const match = url.hostname.match(/^s3\.([a-z\d-]+)\.backblazeb2\.com$/);
  if (
    !match ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw new Error("Invalid temporary storage endpoint.");
  return {
    bucket: B2_BUCKET_NAME,
    client: new S3Client({
      region: match[1],
      endpoint: url.origin,
      credentials: {
        accessKeyId: B2_ACCESS_KEY_ID,
        secretAccessKey: B2_SECRET_ACCESS_KEY,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
}
export async function stagingParts(job: StagedUpload) {
  if (!job.uploadId) return [];
  const { bucket, client } = stagingStorage();
  const parts = [];
  let marker: string | undefined;
  do {
    const page = await client.send(
      new ListPartsCommand({
        Bucket: bucket,
        Key: job.objectKey,
        UploadId: job.uploadId,
        PartNumberMarker: marker,
      }),
    );
    parts.push(...(page.Parts || []));
    marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
  } while (marker);
  return parts;
}
export async function removeStagedObject(job: StagedUpload) {
  const { bucket, client } = stagingStorage();
  if (
    job.uploadId &&
    !job.objectVersion &&
    ["initializing", "uploading_temp", "expired", "cancelled"].includes(
      job.state,
    )
  ) {
    await client
      .send(
        new AbortMultipartUploadCommand({
          Bucket: bucket,
          Key: job.objectKey,
          UploadId: job.uploadId,
        }),
      )
      .catch((error) => {
        if (error.name !== "NoSuchUpload") throw error;
      });
  }
  // Version-aware deletion actually frees storage in a versioned B2 bucket.
  if (job.objectVersion)
    await client
      .send(
        new DeleteObjectCommand({
          Bucket: bucket,
          Key: job.objectKey,
          VersionId: job.objectVersion,
        }),
      )
      .catch((error) => {
        if (
          error.$metadata?.httpStatusCode !== 404 &&
          error.name !== "NoSuchKey" &&
          error.name !== "NoSuchVersion"
        )
          throw error;
      });
}
