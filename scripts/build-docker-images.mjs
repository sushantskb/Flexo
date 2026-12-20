#!/usr/bin/env node
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const adminDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = resolve(adminDir, "..");
const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  if (!args[index + 1] || args[index + 1].startsWith("--")) throw new Error(`Missing value for ${name}`);
  return args[index + 1];
}
if (args.includes("--help")) {
  console.log("node Flexo-admin/scripts/build-docker-images.mjs [--repository flixo] [--platform linux/amd64]");
  console.log("Builds admin-latest and app-latest locally; never logs in or pushes.");
  process.exit(0);
}
const repository = option("--repository", "flixo");
if (args.includes("--tag")) throw new Error("Only admin-latest and app-latest are supported. Remove --tag.");
for (let index = 0; index < args.length; index += 2) {
  if (!["--repository", "--platform"].includes(args[index])) throw new Error("Unknown option: " + args[index]);
}
const platform = option("--platform", "linux/amd64");
if (!/^[a-z0-9][a-z0-9._/-]*$/.test(repository)) throw new Error("Invalid image repository.");
if (!/^linux\/(amd64|arm64)$/.test(platform)) throw new Error("Choose linux/amd64 for Render, or linux/arm64 for a local ARM-only build.");
const daemon = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], { stdio: "ignore" });
if (daemon.error || daemon.status !== 0) throw new Error("Docker is not available. Start Docker Desktop and wait until docker info succeeds.");
const publicKeys = ["NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME", "NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET"];
function publicEnvironment(folder) {
  const values = new Map();
  for (const filename of [".env", ".env.local", ...(folder === "Flexo-app" ? [".env.app.local"] : [])]) {
    const path = join(workspace, folder, filename);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || !publicKeys.includes(match[1])) continue;
      let value = match[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      values.set(match[1], value);
    }
  }
  for (const key of publicKeys) if (process.env[key] !== undefined) values.set(key, process.env[key]);
  return values;
}
for (const [folder, role] of [["Flexo-admin", "admin"], ["Flexo-app", "app"]]) {
  if (!existsSync(join(workspace, folder, "package-lock.json"))) throw new Error(`Missing sibling checkout: ${folder}`);
  const values = publicEnvironment(folder);
  for (const key of publicKeys) if (!values.get(key)) throw new Error(`Set ${key} for ${folder} before building; it is a public browser configuration value.`);
  const dockerArgs = ["buildx", "build", "--platform", platform, "--load", "--file", join(folder, "Dockerfile"), "--tag", `${repository}:${role}-latest`];
  for (const [key, value] of values) dockerArgs.push("--build-arg", `${key}=${value}`);
  dockerArgs.push(".");
  console.log(`Building ${repository}:${role}-latest (${platform})`);
  const result = spawnSync("docker", dockerArgs, { cwd: workspace, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log(`Ready locally: ${repository}:admin-latest and ${repository}:app-latest. Nothing was pushed.`);
