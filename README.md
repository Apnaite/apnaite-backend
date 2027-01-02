# apnaite-backend

NestJS 12 API for Apnaite, on PostgreSQL with Prisma 7.

- API: http://127.0.0.1:3001/api
- Swagger docs: http://127.0.0.1:3001/api/docs (JSON spec at `/api/docs/json`)
- Health check: http://127.0.0.1:3001/api/health

## Requirements

- Node.js 20.19+ or 22.12+
- PostgreSQL running locally

## First-time setup

1. Create the database, its login, and the shadow database Prisma Migrate uses (once):

   ```bash
   createuser --pwprompt apnaite_local
   createdb --owner=apnaite_local apnaite_local
   createdb --owner=apnaite_local apnaite_local_shadow
   ```

2. Install packages and create `.env`:

   ```bash
   npm ci
   cp .env.example .env
   ```

   Replace `replace_me` in `.env` with the database password (URL-encode special characters).

3. Create the tables:

   - **No migrations in `prisma/migrations` yet (first developer):** create the first one from
     `schema.prisma`:

     ```bash
     npm run prisma:migrate:dev -- --name init
     ```

   - **Migrations already committed (everyone else):**

     ```bash
     npm run prisma:migrate:deploy
     ```

4. Start the API:

   ```bash
   npm run dev
   ```

## Commands

| Command                                      | What it does                                                                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm run dev`                                | Generate the Prisma Client, compile, and restart on every save                                      |
| `npm run build`                              | Generate the Prisma Client and compile to `dist/`                                                   |
| `npm start`                                  | Run the compiled API (`dist/main.js`) with `.env`                                                   |
| `npm run prisma:generate`                    | Regenerate the Prisma Client from `schema.prisma`                                                   |
| `npm run prisma:migrate:create -- --name x`  | Write a migration file from the changes in `schema.prisma`, **without** applying it                 |
| `npm run prisma:migrate:dev -- --name x`     | Write the migration file (if needed), apply it to the local database and regenerate the client      |
| `npm run prisma:migrate:deploy`              | Apply migrations not yet run, without creating new ones (servers, CI, new machines)                 |
| `npm run prisma:migrate:status`              | Show whether the database matches the migration files                                               |
| `npm run prisma:migrate:reset`               | **Delete all data**, recreate the database and re-apply every migration (local only)                |
| `npm run prisma:studio`                      | Browse and edit data in the browser                                                                 |

## Changing the database

Never write migration SQL by hand from scratch: change `prisma/schema.prisma` and let Prisma
generate it.

1. Edit `prisma/schema.prisma`.
2. Create the migration file and check the SQL it wrote in `prisma/migrations/<timestamp>_<name>/`:

   ```bash
   npm run prisma:migrate:create -- --name add_invitations
   ```

3. Apply it locally:

   ```bash
   npm run prisma:migrate:dev
   ```

   (Or skip step 2 and run `npm run prisma:migrate:dev -- --name add_invitations` directly.)

4. Commit `schema.prisma` and the new migration folder together. Never edit a migration that is
   already committed or applied; make a new one instead.

On a server, run only `npm run prisma:migrate:deploy`.

If `prisma:migrate:dev` says the database has drifted and needs a reset, it is asking to delete
the local data. Say yes only on your own development database.

## Environment variables

See `.env.example`.

| Variable              | Purpose                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`        | PostgreSQL connection URL                                                                   |
| `SHADOW_DATABASE_URL` | Optional. Scratch database for `prisma migrate dev`; defaults to `DATABASE_URL` + `_shadow` |
| `PORT`                | API port, default `3001`                                                                    |
| `FRONTEND_ORIGINS`    | Comma-separated origins allowed by CORS and CSRF                                            |
| `OTP_DELIVERY`        | `console`: codes printed in the API log (development only). `disabled`: sign-in off, the production default |
| `DEV_OTP_CODE`        | Development login code, `111111` by default; empty for random codes. Only with `console`    |
| `GOOGLE_CLIENT_ID`    | Sign in with Google: the OAuth client ID. Unset: `POST /api/auth/google` answers 503        |
| `COOKIE_SECURE`       | `true` adds the `Secure` flag to the session cookie (default in production)                 |
| `SWAGGER`             | `true`/`false` to force the docs on or off (default: on except in production)               |
| `TRUST_PROXY_HOPS`    | Proxies that append the client address to `X-Forwarded-For` (default `0`; see `.env.example`) |
| `EVENT_CREATE_LIMIT_PER_HOUR` | New invitations allowed per client address per hour (default `20`)                  |
| `ANONYMOUS_USER_LIMIT_PER_HOUR` | Anonymous accounts (made on a visitor's first save) one client address may start per hour (default `200`) |

## Authentication

Two ways in, both sign up and log in, and both keep what an anonymous visitor made.

### Google

`POST /api/auth/google` `{ "credential" }`: the ID token from Google's button on the website. The
API checks its signature, issuer, expiry and that it was made for `GOOGLE_CLIENT_ID`, then answers
like `otp/verify` below. Accounts are matched by Google's permanent id in `user_identities`, never
by email. Needs the `add_user_identities` migration.

In Google Cloud Console → Google Auth Platform → Clients, create a **Web application** client and
list each site under **Authorized JavaScript origins** (for local work both `http://localhost` and
`http://localhost:3000`). No redirect URI or client secret is needed. Put the client ID here and
in the website's `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.

### Phone number + one-time code

1. `POST /api/auth/otp/request` `{ "phone": "98765 43210" }`: "sends" a code.
2. `POST /api/auth/otp/verify` `{ "phone", "code", "name"? }`: creates the account if new and
   returns `{ accessToken, tokenType: "Bearer", expiresInSeconds, user, isNewUser, needsName }`.
   It also sets the same token as the `apnaite_session` cookie (HttpOnly, 30 days).
3. `GET /api/auth/me`, `PATCH /api/auth/me` `{ "name" }`, `POST /api/auth/logout`,
   `POST /api/auth/logout-all`.

### Development login

No SMS provider (Firebase) is set up yet, so in development **every code is `111111`**
(`DEV_OTP_CODE`). Any valid mobile number works:

```bash
curl -X POST http://127.0.0.1:3001/api/auth/otp/request \
  -H 'Content-Type: application/json' -d '{"phone":"9876543210"}'

curl -X POST http://127.0.0.1:3001/api/auth/otp/verify \
  -H 'Content-Type: application/json' -d '{"phone":"9876543210","code":"111111"}'

curl http://127.0.0.1:3001/api/auth/me -H 'Authorization: Bearer <accessToken>'
```

In Swagger, run the two calls, then paste `accessToken` into **Authorize → bearer**. You can ask
for a new code for the same number every 30 seconds. The server refuses to start with
`NODE_ENV=production` until a real provider replaces the development login.

### Sending the token

- **Postman, Swagger, mobile apps:** header `Authorization: Bearer <accessToken>`.
- **Browser (Next.js):** nothing to do: call the API with `fetch(url, { credentials: "include" })`
  and the cookie is sent. Use the same host name for both (`localhost` with `localhost`), or the
  browser won't send it. Prefer the cookie over keeping the token in `localStorage`.

A request with a Bearer header uses it; otherwise the cookie is used.

Protect a route with `@UseGuards(AuthGuard)` and read the user with `@CurrentAuth()`.

## Invitations

The full plan is in [docs/invitations-architecture.md](docs/invitations-architecture.md). Phases 1
and 2 are built: invitations are saved on the server, guests open a short link, hosts edit or
delete them without an account, and hosts choose which guests see which function.

| Endpoint | Who | What |
| --- | --- | --- |
| `GET /api/templates` | anyone | Active animated, two-page and video templates with UUID, slug, title, format, rules and ordered `audioTracks`. `X-Total-Count` is the active count. |
| `GET /api/me/drafts` | session | Draft summaries across all three formats |
| `GET`/`PUT`/`DELETE /api/me/drafts/:templateId` | session | Load, save or discard editor fields for one design |
| `GET /api/me/viewed` | session | Recently opened designs |
| `PUT /api/me/viewed/:templateId` | anyone | Record a view when there is a session |
| `GET /api/me/shortlist` | session | Active saved template UUIDs, newest first |
| `PUT`/`DELETE /api/me/shortlist/:templateId` | session | Save or remove a template, idempotently (204) |
| `GET /api/me/likes` | session | Active liked template UUIDs, newest first |
| `PUT`/`DELETE /api/me/likes/:templateId` | session | Like or unlike a template independently of the shortlist (204) |
| `POST /api/events` | anyone | Create an invitation. Returns `linkToken` (guests open `/i/<linkToken>`) and `manageToken`, shown once |
| `GET /api/invites/:linkToken` | anyone with the link | What guests see; phone numbers only where `showPhone` is true |
| `GET /api/events/:id` | manage token or owner | Load for editing, with `revision` |
| `POST /api/events/:id/manage-link` | current owner session only | Replace the private edit key and return the new `manageToken` once |
| `PUT /api/events/:id/link-preview` | manage token, owner or editor | Update only `showPreviewDetails` for an animated invitation using the current `revision` |
| `PUT /api/events/:id` | manage token or owner | Replace the content; send the `revision` you loaded (a newer one gives 409) |
| `DELETE /api/events/:id` | manage token or owner | Delete it; its links stop working at once |
| `GET /api/events/mine` | logged in | Invitations the user created while logged in |
| `POST /api/events/:id/function-links` | manage token, owner or editor | Reuse or create links for all functions, friends and the main ceremony |
| `GET /api/events/:id/guests` | manage token or owner | Guest list, groups, and which functions each link shows |
| `PATCH /api/events/:id/functions/:functionId` | manage token or owner | `audience`: everyone, or only chosen groups and guests |
| `POST`/`PATCH`/`DELETE /api/events/:id/groups…` | manage token or owner | Groups and their functions; `…/new-link` replaces a group's link |
| `POST`/`PATCH`/`DELETE /api/events/:id/guests…` | manage token or owner | Guests (paste many at once), overrides, `…/new-link`, `…/sent` |
| `POST /api/invites/:linkToken/opened` | the guest page | Counts an open (sent by the page after it loads, so link previews don't count) |
| `GET /api/invites/:linkToken/rsvp` | invited household | Current reply, or 204 if none of the visible functions has an answer |
| `PUT /api/invites/:linkToken/rsvp` | invited household | Save or replace the household's reply |
| `GET /api/events/:id/rsvps` | manage token, owner or editor | Current functions and households, including pending personal invitations |

- Send the manage token in the `X-Manage-Token` header. Only its SHA-256 hash is stored.
- The owner can replace a lost edit key from a signed-in session or the original anonymous
  browser session. Managed responses include `canRotateManageLink`. Replacing the key
  invalidates the old one without changing the invitation revision, guest links or replies.
  A private edit key alone cannot authorize a replacement.
- For animated invitations, send `customization.invitingSide` (`bride` or `groom`) to remember
  which name comes first in the editor. Only host responses include this preference.
  New animated invitations include names and the date on link previews by default.
  Set `customization.showPreviewDetails` to `false` to hide them. Omitting this field on
  edit keeps the current choice. Older invitations without a saved choice stay private.
  Guests still see the full invitation when they open their link.
  `GET /api/events/mine` returns the current `revision` and
  `showPreviewDetails`. Send both fields to the link preview endpoint to change just that
  preference. It returns the new revision and setting. A stale revision gives 409.
- An event holds the facts (people, venues, functions with their own date, time, place and dress
  code). A design shows them with a template. The migration seeds the `templates` table once.
  Edit titles and statuses there. Only `ACTIVE` designs appear in the catalog, drafts, views,
  likes and shortlist. Existing guest links and owner edits still work for hidden designs.
- Use the template UUID in requests. Legacy slugs also work as inputs. Editor and dashboard
  responses include `templateId` and `templateSlug`. Guest links return `template.id` and `template.slug`.
- The film editor saves its JSON fields in `drafts.details`. MP4 files are separate.
  Only animated invitations and two-page cards can be published through `POST /api/events`.
- The UUID migration replaces text foreign keys in one transaction. Coordinate the API and web
  rollout with the migration. Older servers expect a text primary key and must stop before the swap.
- Function dates and times are wall-clock values in the event's time zone (`Asia/Kolkata` by
  default), so 5:30 pm stays 5:30 pm wherever the guest is.
- Unknown events and wrong tokens get the same 404, so links can't be probed.
- Who sees a function: `ALL_INVITEES` functions, plus the functions of the guest's groups, plus
  `ALLOW` overrides, minus `DENY` overrides (`src/events/visibility.ts`). Guests only ever receive
  the functions they may see.

## Sharing selected functions

The host opens Guests & links to generate up to three choices from the saved schedule.
The all-functions option uses the original guest link when all functions are public.
An exact selection grants only the listed functions, including any explicitly listed private ones.
It never grants future additions. Making a function private removes it from earlier selections.
Normal open, group and personal links keep their audience rules. Guests use the same browser-based
RSVP flow on selections as on other shared links. Apply `20270102010000_function_links` before deploying.

## Live RSVPs

A personal invitation identifies its guest even when the host replaces the link. On an open or
group invitation, generate a random UUID v4 once per link and browser. Keep it private and send it
as `X-RSVP-Key` on both reads and writes. Without the key, GET returns 204 and PUT returns 400.
Only a hash is stored. A different browser or cleared storage starts a separate household on
shared invitations. Each shared link accepts up to 500 new households per hour. Existing replies
can still be edited.

Send `name` (up to 85 characters), `wish` (up to 500, empty allowed) and `answers`, one
`{ functionId, adults, children }` per visible function. Use zero for both counts to decline.
Each count is a whole number up to 20, with the guest's personal limits applied on personal links.
The reply includes `updatedAt` in UTC. Hidden and deleted functions are omitted from both guest
and host replies. A newly added function starts without an answer.

The dashboard returns `functions` and `households`. Each household has `seesFunctionIds` and
a nullable `reply`. Personal rows include the host's guest name and any phone and active link
for reminders. Shared links add a row only when a household replies and expose no contact details
or link tokens.

After `npm run build`, run `node --test test/rsvps.test.mjs`. Set `TEST_DATABASE_URL` to
a migrated local database ending in `_test` to include HTTP and PostgreSQL checks.

## Template reactions

The catalogue returns `likeCount` (starter likes plus unique real reactions) and
`starterLikes` (the display-only part). Both like writes return the refreshed
total in `X-Template-Likes` for active templates. Personal likes and shortlists
only reflect real accounts. Existing and newly inserted designs get a single
random starting count in `template_like_seeds`. Set `base_count` to zero to
show only real reactions for a design. The insert trigger only runs on creation.

## Invitation music

See [playlist queries](docs/template-audio-queries.sql) for inspecting tracks, assigning an alternative and changing a default.

- Store one reusable song in `audio_tracks` with a stable slug and a local MP3 or M4A
  path under `/music/` or `/films/`. Publish that file with the web app before enabling it.
- Assign songs in `template_audio` by template and audio UUID. Both rows must be active.
  The API returns visible choices and the default ordered by `sort_order`, then slug.
  A hidden default can still play. Clear the current default before assigning another
  in the same transaction. A template without an active default starts silent.
- For animations and cards, send `customization.music` as a track slug or `none`.
  Omission on creation pins the current default. Omission on edit preserves the selection.
  Film drafts keep their selection in `drafts.details`.
- Retire audio by disabling the track or assignment. Keep the slug, track row and file
  for published invitations. The host receives available choices plus their saved track.
  The guest receives just the saved track or an empty list for silence.

After `npm run build`, run `node --test test/template-audio.test.mjs`. The integration
case runs only with `TEST_DATABASE_URL` pointing to a migrated local database ending in `_test`.

## Deploy on Vercel (with Neon)

The API runs as one Vercel Function (Vercel detects NestJS from `src/main.ts`). `vercel.json`
puts it in Singapore (`sin1`), next to the Neon database. `postinstall` generates the Prisma
client during the Vercel build.

1. **Database migrations** run from your machine, never during a Vercel build (preview builds
   would change the live database). Put Neon's URLs in `backend/.env.neon` (git-ignored):
   `DATABASE_URL` = pooled URL (`-pooler` host), `DIRECT_URL` = direct URL. Then:

   ```bash
   npm run prisma:migrate:neon
   ```

2. **Vercel project**: import the `apnaite-backend` repository, Root Directory = this folder,
   Framework = NestJS. No build command or output directory.
3. **Environment variables** on the Vercel project:

   | Variable           | Value                                                       |
   | ------------------ | ----------------------------------------------------------- |
   | `DATABASE_URL`     | Neon **pooled** URL                                          |
   | `FRONTEND_ORIGINS` | The website's address, e.g. `https://apnaite.vercel.app`    |
   | `NODE_ENV`         | `production`                                                |

   Add `GOOGLE_CLIENT_ID` to turn on Google sign-in. Phone codes stay off
   (`OTP_DELIVERY=disabled`) until an SMS or WhatsApp provider is added;
   creating, editing and sharing invitations work without it. Swagger is off.
4. **Website**: on the web project, set `APNAITE_API_ORIGIN` to the API's Vercel address and
   redeploy. The browser keeps talking only to the website, which forwards `/api`.

## Project layout

```
prisma/
  schema.prisma       database models
  migrations/         generated by the prisma:migrate commands, committed to git
prisma.config.ts      Prisma CLI settings (schema path, database URLs)
src/
  main.ts             app setup: CORS, CSRF, security headers, Swagger
  config.ts           reads and checks environment variables
  prisma/             PrismaService (inject it anywhere)
  auth/               Google and phone OTP sign in, sessions, AuthGuard
  events/             invitations: templates, events, guest links (see docs/)
  client-ip.ts        the client address for rate limits, behind proxies
  generated/prisma/   Prisma Client (generated, not committed)
```
