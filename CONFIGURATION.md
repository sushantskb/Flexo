# Configuration from Flexo-admin

`npm run dev`, `npm run build`, and `npm run lint` first run
`scripts/prepare-config.mjs`. It generates `prisma/schema.prisma` from the
sibling `../Flexo-admin` checkout. A Vercel CLI upload includes that generated
schema; a clean Git checkout fetches the `admin` branch from `origin`. Make
schema edits in `Flexo-admin` and publish that branch before a standalone Git
build of this project.

For local configuration, edit shared values in `../Flexo-admin/.env`. Keep
app-specific values in `.env.app.local`. The generated `.env` here is replaced
on the next sync. The first sync migrates differing values from an existing
app `.env` into `.env.app.local`; both files are ignored by Git.

Run `npm run config:sync` after editing either local env file, or start/build
the app. In hosting, set environment variables in the deployment settings;
the local `.env` files are ignored and unavailable there. Set `NEXTAUTH_URL`
for this app's actual origin.

For Vercel CLI deployments, run `npm run config:sync` before `vercel deploy
--prod` so the upload contains the latest generated schema. `.vercelignore`
excludes all local env files from that upload; configure production variables
in Vercel. The production project is `flixo`.

Trending uses actual playback seconds recorded after this feature is deployed.
By default, a viewer must watch a title for at least 15 minutes and a title
must have at least one total hour to appear. Set `TRENDING_MIN_VIEWER_MINUTES`
and `TRENDING_MIN_TOTAL_HOURS` in the app environment to change those limits.
Watch time before this counter was added cannot be reconstructed from saved
playback positions.

Video hosting can now be switched through the admin's **Video Hosting** page.
The viewer reads the encrypted active Bunny configuration from the shared
MongoDB database when signing URLs. Set the same persistent
`BUNNY_CONFIG_ENCRYPTION_KEY` on the admin and viewer deployments (or keep their
fallback auth secrets identical). The existing Bunny environment variables
remain the initial configuration until the first successful migration. See
`../Flexo-admin/CONFIGURATION.md` for migration setup and behavior. The admin's
schema remains canonical and must be published before a standalone viewer
build fetches it.
