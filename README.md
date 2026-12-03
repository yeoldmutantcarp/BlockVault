# BlockVault

## Built-in Mod Maker

BlockVault includes a browser-based Minecraft Bedrock and Education add-on studio at **Built-in Mod Maker**. It provides editors for project settings, blocks, items, entities, recipes, functions, loot tables, spawn rules, trade tables, textures, models, animations, particles, sounds, localization, Script API source and generated pack files. It also includes project backup/import, validation, and `.mcaddon` / `.mcpack` export.

Use **Publish to BlockVault** inside the maker to transfer the generated `.mcaddon` into the normal upload form. Review the metadata and confirm distribution rights before publishing. The server validates the archive structure; publication is immediate after those checks and does not include manual code review or malware scanning.


BlockVault is a self-hosted community catalogue for sharing **Minecraft Bedrock Edition** add-on packages. It is a full-stack application, not a static mock-up: the browser UI calls an Express API, accounts and metadata are stored in SQLite, sessions are persisted, and package files are kept on the server's data volume.

The production catalogue starts empty. It does not ship with generated creators, sample mods, invented reviews, placeholder download totals, or seeded accounts.

## What works in this project

- Account registration and sign-in with unique usernames and email addresses.
- Password hashing with Node.js `scrypt`; passwords are not stored in plaintext.
- Persistent, HTTP-only, SameSite session cookies backed by a SQLite session store.
- CSRF token checks for every state-changing API request.
- Creator profile bios, public creator pages, and creator upload history.
- Uploads for `.mcpack`, `.mcaddon`, `.mcworld`, and `.zip` packages.
- Server-side ZIP parsing, archive entry/path checks, compression-ratio limits, Bedrock manifest structure checks for `.mcpack` files and pack folders inside `.mcaddon` bundles, nested `.mcpack` / `.mcworld` checks, and root-level `level.dat` checks for `.mcworld` files.
- Immediate publication of structurally valid package uploads, plus administrator removal and community-report handling.
- Search, categories, pagination, and newest / downloads / rating sorting.
- Favorites, one review per user per package, abuse reports, and actual package downloads.
- Download counters updated after the server completes a file response.
- Upload size limits, login/register throttling, general mutation throttling, security headers, and restrictive content security policy.
- SQLite persistence and Docker configuration with a persistent data volume.
- Automated API tests for registration, authentication, package validation, moderation, ownership, and downloading.

## Requirements

- Node.js **22 or newer** (Node 26 LTS is the recommended deployment runtime).
- npm.
- A writable persistent directory for SQLite databases and uploaded package files.

For deployment, use a Node.js host or a server that can run Docker. **GitHub Pages cannot run this application by itself** because it only serves static files; BlockVault needs a running Node server and persistent storage.

## Run locally

```bash
git clone <your-repository-url>
cd blockvault
npm install
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env` for the copy step. Edit `.env`. At minimum, set `SESSION_SECRET` to a new random value with at least 32 characters. One way to create a value is:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Start the application:

```bash
npm run dev
```

Open <http://127.0.0.1:3000>.

For a normal non-watch start:

```bash
npm start
```

The default development settings bind to `127.0.0.1`. To make the service reachable through a container or reverse proxy, set `HOST=0.0.0.0` and configure the proxy to forward traffic to the app.

## Create the first administrator

Normal account registration creates a `member` account. It does not allow a person to make themselves an administrator.

Run this from an interactive terminal on the server:

```bash
npm run create-admin
```

The command asks for a username, email, and password. Password entry is hidden. The account is written directly to the same SQLite database configured by `DATA_DIR` and is assigned the `admin` role. Do not expose the database file or server shell to untrusted users.

New valid uploads are published immediately after the server finishes its archive and Bedrock-structure checks. There is no manual review step before publication. Administrators can sign in to **Reports & tools** to handle community reports, remove uploads, or review any older pending items left over from before automatic publishing was enabled.

## Configuration

All settings can be supplied through environment variables. `.env.example` lists the common settings.

| Variable | Default | Purpose |
|---|---:|---|
| `NODE_ENV` | `development` | Set to `production` on the public server. |
| `HOST` | `127.0.0.1` | Interface to bind. |
| `PORT` | `3000` | HTTP port. |
| `SESSION_SECRET` | development-only value | Random secret; at least 32 characters in production. |
| `DATA_DIR` | `./data` | Directory for the main database, session database, uploads, and temporary files. |
| `MAX_UPLOAD_MB` | `50` | Upload limit in MB; allowed configuration range is 1–500. |
| `SESSION_DAYS` | `7` | Session lifetime; allowed configuration range is 1–30 days. |
| `TRUST_PROXY` | `0` | Set to `1` only when the app is behind a trusted reverse proxy. |

In production, set `NODE_ENV=production`, use a long random `SESSION_SECRET`, terminate HTTPS at a trusted reverse proxy, and set `TRUST_PROXY=1` only when that proxy is correctly configured. Secure cookies are enabled automatically in production.

## Docker

The included `Dockerfile` and `docker-compose.yml` persist application data in the `blockvault_data` volume.

```bash
export SESSION_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))")"
docker compose up --build -d
```

On Windows PowerShell, generate and export the secret before starting Compose:

```powershell
$env:SESSION_SECRET = node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
docker compose up --build -d
```

Then create the administrator inside the running container:

```bash
docker compose exec blockvault npm run create-admin
```

Keep the `blockvault_data` volume when replacing or upgrading the container. Back it up regularly. It contains user records, sessions, mod metadata, and uploaded files.

## Tests and checks

```bash
npm test
npm run check
```

The tests use temporary SQLite databases and a generated ZIP fixture. They do not populate the real application database.

## API outline

All API responses use JSON except file downloads.

| Method | Endpoint | Access |
|---|---|---|
| `GET` | `/api/health` | Public health check |
| `GET` | `/api/bootstrap` | Public; also issues a CSRF token |
| `POST` | `/api/auth/register` | Public + CSRF |
| `POST` | `/api/auth/login` | Public + CSRF |
| `POST` | `/api/auth/logout` | Signed-in session + CSRF |
| `GET` | `/api/auth/me` | Public; returns current user or `null` |
| `PATCH` | `/api/auth/me` | Signed-in session + CSRF |
| `GET` | `/api/mods` | Public published catalogue |
| `GET` | `/api/mods/:id` | Public published upload; owner/admin may view their unpublished upload |
| `GET` | `/api/mods/:id/download` | Public published package |
| `POST` | `/api/mods/upload` | Signed-in session + CSRF |
| `GET` | `/api/mods/mine` | Signed-in session |
| `DELETE` | `/api/mods/:id` | Owner or administrator + CSRF |
| `GET` | `/api/mods/favorites` | Signed-in session |
| `POST` | `/api/mods/:id/favorite` | Signed-in session + CSRF |
| `POST` | `/api/mods/:id/reviews` | Signed-in session + CSRF |
| `POST` | `/api/mods/:id/report` | Signed-in session + CSRF |
| `GET` | `/api/profiles/:username` | Public creator profile |
| `/api/admin/*` | Moderation and reports | Administrator + CSRF for changes |

The UI requests a CSRF token from `/api/bootstrap` and sends it in the `X-CSRF-Token` header on state-changing requests.

## Storage and scaling notes

This configuration uses SQLite and local filesystem storage. It is suitable for a small, single-instance community server with a persistent disk. Do not run multiple app replicas against ephemeral local filesystems and assume their databases or package directories are shared.

For a larger public service, move package storage to an object-storage service, use a managed database, add a dedicated malware-scanning pipeline, add backups and restore testing, and consider a job queue for expensive upload processing. If you deploy with SQLite, keep one application instance and one persistent writable volume.

## File safety and moderation limitations

The upload validator reads ZIP entries without extracting them, limits entry count and total expanded size, rejects unsafe paths and extreme compression ratios, checks the common Bedrock manifest fields (pack name, UUIDs, versions, and module declarations) for `.mcpack` files and folder-based packs inside `.mcaddon` bundles, checks nested `.mcpack` / `.mcworld` archives inside `.mcaddon` bundles, and requires `level.dat` at the archive root for `.mcworld` files. This is structural validation, not Minecraft's own importer or compatibility checker. It does **not** execute or extract uploaded files.

These checks do not prove that a package is harmless, trustworthy, compatible with every Bedrock version, or free of malicious content. BlockVault does not include antivirus or malware scanning, and new uploads are public immediately after structural validation rather than being manually inspected first. Players should only download projects they trust and should report suspicious uploads so administrators can remove them. The SHA-256 value shown on a package page is a file-integrity identifier, not a safety certificate.

## Community and legal notes

- Upload only content you created or are allowed to redistribute.
- Do not upload malware, credential stealers, malicious links, or files unrelated to the described project.
- Report files or descriptions that appear unsafe or infringe someone else's rights.
- The site operator is responsible for setting and enforcing the community rules, moderation process, privacy notice, and applicable legal requirements before opening registration to the public.
- This project is an independent fan/community tool. Minecraft, Minecraft Bedrock Edition, Mojang, and Microsoft are trademarks of their respective owners. BlockVault is not affiliated with, endorsed by, or sponsored by Mojang or Microsoft.

No email verification, email delivery, password-reset email, DMCA workflow, antivirus scanning, or automatic compatibility testing is included in this version. Do not advertise those features unless you implement and test them.

## Before making the GitHub repository public

1. Do not commit `.env`, database files, uploaded packages, or session data.
2. Set a unique production `SESSION_SECRET` outside the repository.
3. Configure HTTPS and the persistent data volume.
4. Create the first administrator using the terminal command.
5. Write and publish your own privacy notice, terms, content policy, and takedown process.
6. Test backup restoration, upload limits, moderator access, and downloads on the actual host.
7. Choose a software licence deliberately. No licence file is included by default.
