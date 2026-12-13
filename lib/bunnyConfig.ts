import crypto from "crypto";
import prismadb from "@/lib/prismadb";

export interface BunnyConfig {
  libraryId: string;
  apiKey: string;
  hostname: string;
  tokenKey: string;
}

export class BunnyConfigError extends Error {}

function encryptionKey() {
  const secret = process.env.BUNNY_CONFIG_ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET || process.env.NEXTAUTH_JWT_SECRET;
  if (!secret) throw new BunnyConfigError("Set BUNNY_CONFIG_ENCRYPTION_KEY on the admin and viewer servers before saving Bunny credentials.");
  return crypto.createHash("sha256").update(secret).digest();
}

export function sealConfig(config: BunnyConfig): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(config), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

export function openConfig(value: string): BunnyConfig {
  try {
    const [iv, tag, data] = value.split(".").map((part) => Buffer.from(part, "base64url"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8"));
  } catch {
    throw new BunnyConfigError("Cannot unlock saved Bunny credentials. Use the same BUNNY_CONFIG_ENCRYPTION_KEY on the admin and viewer servers.");
  }
}

export function validateBunnyConfig(raw: unknown): BunnyConfig {
  const input = (raw ?? {}) as Record<string, unknown>;
  const field = (key: string) => typeof input[key] === "string" ? (input[key] as string).trim() : "";
  const libraryId = field("libraryId");
  const apiKey = field("apiKey");
  const tokenKey = field("tokenKey");
  if (!/^\d+$/.test(libraryId) || !apiKey || apiKey.length > 512 || tokenKey.length > 512) {
    throw new BunnyConfigError("Enter a numeric library ID and its library API key.");
  }
  let url: URL;
  try {
    const hostname = field("hostname");
    url = new URL(hostname.includes("://") ? hostname : `https://${hostname}`);
  } catch { throw new BunnyConfigError("Enter the library's Bunny CDN hostname."); }
  // Network probes only target Bunny's CDN, never arbitrary/internal hosts.
  if (url.protocol !== "https:" || !/^[a-z0-9-]+\.b-cdn\.net$/i.test(url.hostname) || url.port || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new BunnyConfigError("Use the Bunny CDN hostname, for example vz-example.b-cdn.net, without a path.");
  }
  return { libraryId, apiKey, tokenKey, hostname: url.origin };
}

export async function getBunnyConfig(): Promise<BunnyConfig> {
  const stored = await prismadb.bunnyConfiguration.findUnique({ where: { id: "active" } });
  if (stored) return openConfig(stored.encryptedConfig);
  return validateBunnyConfig({
    libraryId: process.env.BUNNY_LIBRARY_ID,
    apiKey: process.env.BUNNY_API_KEY,
    hostname: process.env.BUNNY_HOSTNAME,
    tokenKey: process.env.BUNNY_CDN_TOKEN_KEY || "",
  });
}

export function signBunnyPath(config: BunnyConfig, videoId: string, filename = "playlist.m3u8", lifetimeSeconds = 3600 * 24 * 365 * 100): string {
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(videoId) || (!/^(?:[a-z\d_-]+\/)*[a-z\d_.-]+$/i.test(filename) || filename.includes(".."))) throw new BunnyConfigError("Invalid Bunny video path.");
  const path = `/${videoId}/`;
  const url = `${config.hostname}/${videoId}/${filename}`;
  if (!config.tokenKey) return url;
  const expires = Math.floor(Date.now() / 1000) + lifetimeSeconds;
  const token = crypto.createHash("sha256").update(config.tokenKey + path + expires + `token_path=${path}`).digest("base64url");
  return `${url}?token=${token}&expires=${expires}&token_path=${encodeURIComponent(path)}`;
}
