# Shared configuration

This `admin` branch owns the Prisma schema at `prisma/schema.prisma`. Keep all
model changes here, including fields used only by the viewer app. The `main`
branch generates its local schema from this file before development and builds.
Publish schema changes on `admin` before building `main` without a sibling
admin checkout.

The ignored `.env` file in this checkout is the source for shared **local**
environment values. It is not committed because it contains secrets. The viewer
app's `npm run config:sync` copies these values into its generated `.env` and
applies its ignored `.env.app.local` overrides. Put app-specific values such as
`DATABASE_URL` and Bunny settings in that override file. Edit shared local
values here, then run `npm run config:sync` in the viewer app (or start/build it).

Hosted builds cannot read this ignored `.env`. Configure secrets in each
deployment's environment settings. `NEXTAUTH_URL` must match each deployment's
own URL; set it as an app-specific override when running both apps locally on
different origins.

The Vercel CLI project is `flixo-admin`. `.vercelignore` excludes local env
files from source uploads; set production variables in Vercel.
