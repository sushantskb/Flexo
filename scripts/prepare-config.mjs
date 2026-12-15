import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const adminDir = resolve(appDir, "../Flexo-admin");
const adminSchema = join(adminDir, "prisma/schema.prisma");
const appSchema = join(appDir, "prisma/schema.prisma");

// A local admin checkout includes uncommitted schema edits. In a standalone
// main-branch build, fetch the canonical schema from the admin branch.
let schema;
if (process.env.FLEXO_SCHEMA_FILE) {
  const explicitSchema = resolve(process.env.FLEXO_SCHEMA_FILE);
  if (!existsSync(explicitSchema)) throw new Error("The configured canonical Prisma schema is missing.");
  schema = readFileSync(explicitSchema, "utf8");
} else if (existsSync(adminSchema)) {
  schema = readFileSync(adminSchema, "utf8");
} else if (!existsSync(join(appDir, ".git")) && existsSync(appSchema)) {
  // Vercel CLI uploads the locally generated schema but not the sibling
  // checkout or .git directory.
  schema = readFileSync(appSchema, "utf8");
} else {
  try {
    execFileSync("git", ["fetch", "--quiet", "origin", "admin:refs/remotes/origin/admin"], {
      cwd: appDir,
      stdio: "inherit",
    });
    schema = execFileSync("git", ["show", "refs/remotes/origin/admin:prisma/schema.prisma"], {
      cwd: appDir,
      encoding: "utf8",
    });
  } catch {
    throw new Error("Could not load prisma/schema.prisma from the Flexo-admin checkout or origin/admin.");
  }
}
mkdirSync(dirname(appSchema), { recursive: true });
if (!existsSync(appSchema) || readFileSync(appSchema, "utf8") !== schema) {
  writeFileSync(appSchema, schema);
}

if (process.env.FLEXO_SKIP_ENV_SYNC === "1") {
  console.log("Prisma schema prepared. Environment supplied at runtime; local env sync skipped.");
  process.exit(0);
}

const adminEnv = join(adminDir, ".env");
const appEnv = join(appDir, ".env");
const overridesFile = join(appDir, ".env.app.local");
if (!existsSync(adminEnv)) {
  console.log("Prisma schema synced. Local env sync skipped (admin .env is absent).");
  process.exit(0);
}

const parse = (contents) => new Map(
  [...contents.matchAll(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/gm)]
    .map(([, key, value]) => [key, value]),
);
const base = readFileSync(adminEnv, "utf8");
const baseValues = parse(base);

// Preserve existing app-only values on the first run. After that, edit only
// .env.app.local; .env is generated and can be replaced at any time.
if (!existsSync(overridesFile) && existsSync(appEnv)) {
  const oldValues = parse(readFileSync(appEnv, "utf8"));
  const different = [...oldValues].filter(([key, value]) => baseValues.get(key) !== value);
  writeFileSync(overridesFile, different.map(([key, value]) => `${key}=${value}`).join("\n") + (different.length ? "\n" : ""), { mode: 0o600 });
}

const overrides = existsSync(overridesFile) ? parse(readFileSync(overridesFile, "utf8")) : new Map();
// The viewer has a different local origin from the admin. Do not inherit its port.
if (!overrides.has("NEXTAUTH_URL")) overrides.set("NEXTAUTH_URL", "http://localhost:3000");
const seen = new Set();
const lines = base.split(/\r?\n/).map((line) => {
  const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/);
  if (!match || !overrides.has(match[1])) return line;
  seen.add(match[1]);
  return `${match[1]}=${overrides.get(match[1])}`;
});
for (const [key, value] of overrides) {
  if (!seen.has(key) && !baseValues.has(key)) lines.push(`${key}=${value}`);
}
const merged = lines.join("\n").replace(/\n*$/, "\n");
if (!existsSync(appEnv) || readFileSync(appEnv, "utf8") !== merged) {
  writeFileSync(appEnv, merged, { mode: 0o600 });
}
console.log("Prisma schema and local environment synced from Flexo-admin.");
