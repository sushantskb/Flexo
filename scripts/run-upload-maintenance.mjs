// Optional Render cron command: node scripts/run-upload-maintenance.mjs
const endpoint = process.env.UPLOAD_MAINTENANCE_URL;
const secret = process.env.CRON_SECRET;
if (!endpoint || !secret) throw new Error("Set UPLOAD_MAINTENANCE_URL and CRON_SECRET for upload maintenance.");
const url = new URL(endpoint);
if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid upload maintenance URL.");
try {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(240000) });
  if (!response.ok) throw new Error(`Upload maintenance failed (HTTP ${response.status}).`);
  console.log("Upload maintenance completed.");
} catch (error) {
  // Do not print signed request headers, endpoint query strings, or credentials.
  console.error(error instanceof Error && error.message.startsWith("Upload maintenance failed") ? error.message : "Upload maintenance request failed; retry on the next scheduled run.");
  process.exitCode = 1;
}
