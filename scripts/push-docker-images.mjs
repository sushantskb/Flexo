#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("node scripts/push-docker-images.mjs YOUR_DOCKERHUB_USERNAME/flixo");
  console.log("Rebuilds BOTH applications from the current workspace, then pushes ONLY admin-latest and app-latest.");
  console.log("Run docker login first. No dated tags are created.");
  process.exit(0);
}
const repository = args[0];
if (args.length !== 1 || !repository || !/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/.test(repository)) {
  console.error("Usage: node scripts/push-docker-images.mjs YOUR_DOCKERHUB_USERNAME/flixo");
  console.error("Only admin-latest and app-latest are supported. Do not pass --tag.");
  process.exit(1);
}
function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log("Rebuilding the current workspace before publishing either image.");
run(process.execPath, [fileURLToPath(new URL("./build-docker-images.mjs", import.meta.url)), "--repository", repository]);
// The build helper must finish BOTH current builds before any registry write.
for (const role of ["admin", "app"]) {
  run("docker", ["image", "inspect", "--format", "{{.Id}}", repository + ":" + role + "-latest"]);
}
for (const role of ["admin", "app"]) {
  run("docker", ["push", repository + ":" + role + "-latest"]);
}
console.log("Published ONLY " + repository + ":admin-latest and " + repository + ":app-latest.");
console.log("In each Render service, choose Manual Deploy > Deploy latest reference.");
