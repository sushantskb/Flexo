#!/usr/bin/env node
import { spawnSync } from "node:child_process";
const args = process.argv.slice(2);
const repository = args[0];
const index = args.indexOf("--tag");
const release = index >= 0 ? args[index + 1] : new Date().toISOString().slice(0, 10);
if (!repository || !/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/.test(repository) || !release || !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,100}$/.test(release)) {
  console.error("Usage: node Flexo-admin/scripts/push-docker-images.mjs YOUR_DOCKERHUB_USERNAME/flixo --tag RELEASE");
  process.exit(1);
}
function run(args) {
  const result = spawnSync("docker", args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
// Check both local builds before publishing either one.
for (const role of ["admin", "app"]) {
  const result = spawnSync("docker", ["image", "inspect", `flixo:${role}-${release}`], { stdio: "ignore" });
  if (result.status !== 0) throw new Error(`Build flixo:${role}-${release} first.`);
}
for (const role of ["admin", "app"]) {
  for (const tag of [`${role}-${release}`, `${role}-latest`]) {
    run(["tag", `flixo:${role}-${release}`, `${repository}:${tag}`]);
    run(["push", `${repository}:${tag}`]);
  }
}
console.log(`Published both applications as tags in ONE repository: ${repository}`);
