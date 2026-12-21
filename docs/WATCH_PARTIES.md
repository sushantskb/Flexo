# Watch with friends

Run the viewer with `npm run dev` or its updated Docker image. `server.cjs` hosts Next.js and Socket.IO on the same HTTP port; a plain `next dev` / `next start` process will not provide rooms. No extra Render service or external realtime account is needed. Use a single Render app instance: MongoDB persists playback snapshots, while connected membership and broadcasts are coordinated in that instance. Multi-instance deployment needs a Socket.IO adapter and shared coordination first.

Open a movie or series episode, choose **Watch with friends**, then copy its invite. All participants must already be signed in. Rooms support eight connected tabs, expire 30 minutes after the last party tab disconnects, and allow only the host to play, pause or seek. The host transfers to a remaining viewer on disconnect. Chat is limited to 500 characters per message and is not persisted. The first version is a party for a movie or one selected/up-next episode; episode switching/autoplay within the room and video calls are not included. Browsers may require each viewer to press Play once. Playback is approximately synchronized using server timestamps and periodic correction, not frame-accurate.

Room snapshots live in MongoDB's `WatchParty` collection (managed by the custom server through Prisma raw Mongo commands). It uses random 128-bit invite identifiers, authenticated socket sessions, same-origin browser connections, an eight-tab cap and per-connection message throttling. Each account can have three active hosted rooms. Expired snapshots are cleaned periodically while the server runs. The test room used during verification is deleted afterward.

Both the movie and episode watch-progress API are reused for party viewing. Videos load from the normal CDN URLs; only controls and chat pass through the application server. Each viewer adds their own video delivery traffic. Hosting/database free-tier limits still apply.

Docker now copies the full production Next build and dependencies to run the custom server. Rebuild/redeploy the viewer image; keep PORT configured by Render. Admin deployment is unaffected. WebSocket disconnects during restarts are expected; clients reconnect and restore the saved room snapshot.

The navbar **Re-enter room** menu lists rooms hosted by the account or previously joined by it. Movie and series pages show matching active room titles (including season and episode). Open party sockets refresh room presence once per minute; browsing and navbar requests do not count as presence. Empty rooms pause at their last position. Existing pre-update room deadlines are capped to 30 minutes when the server starts.

**Continue with friends** is a separate home row. Per-account, per-title history lives in `WatchPartyHistory`, independently of expired room snapshots, and records position on join, disconnect, ending and once per minute while connected. A new room uses that account’s saved position, with a new invite and empty chat. Metadata and history are only returned for the authenticated account. No Prisma schema push is required for these raw collections. History starts with sessions joined after this update.

## Optional room voice with Stream

Use the API key and secret from a **Stream Video app**. Audio calling uses the Video SDK. Set `STREAM_API_KEY` and `STREAM_API_SECRET` in `Flexo-app/.env.app.local` for local development (the config script regenerates `.env`). Set both on the **viewer Render service** for production, then redeploy the rebuilt viewer image. Keep the secret server-only; no `NEXT_PUBLIC_` variable is needed.

Click **Join voice** inside a watch party. The microphone starts muted; **Unmute** requests browser microphone permission. HTTPS is required outside localhost. Controls also appear in fullscreen. Each friend joins voice separately; video playback and chat continue through Socket.IO. Headphones prevent movie audio feeding back into the call.

On first use the server creates/configures a private `flixo_watch_party` call type. Only authenticated members of that watch room receive membership and short-lived user tokens. Calls support eight participants, disable camera, screen sharing, recording and transcription, and disconnect when leaving the party or losing the watch-party connection. Empty calls end; provider cleanup failures retry while the server runs. Sessions have a four-hour maximum.

Stream pricing/usage allowances apply separately from Bunny video bandwidth; check your Stream dashboard for available credits and billing limits. Voice is optional and never connects automatically.
