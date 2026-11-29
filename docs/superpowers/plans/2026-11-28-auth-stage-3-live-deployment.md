# Auth Stage 3: Live Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the server build safe to put on the internet from a Proxmox VM behind a Cloudflare Tunnel, and give the owner a runbook and scripts to install, update, back up and restore it.

**Architecture:** Tasks 1 to 7 change the app (headers and CSP, startup and host checks, index and script handling, throttle keys, host-only admin control, small carried items); each is pure rules with tests first, then wiring. Task 8 adds the deploy files and the runbook; nothing in this plan touches a real VM, Cloudflare or a live database: the owner does that by following the runbook. Task 9 proves a production build locally.

**Tech Stack:** Next.js 16 App Router (`src/proxy.ts`, `src/instrumentation.ts`), TypeScript, Mongoose 9, `node --test`, bash, systemd, nftables, cloudflared, `age`.

**Spec:** `docs/superpowers/specs/2026-11-28-live-deployment-design.md` (stage 3 of `docs/superpowers/specs/2026-11-28-auth-design.md`). Section letters below (A to F) are that document's.

## Global Constraints

- Never connect to the databases `test` or `tracker`, not even to read. Allowed: `tracker_scratch`, `tracker_isolation`, `tracker_parity`, `tracker_authflows`.
- Work on branch `auth-stage-3` in a worktree off `dev`. Never merge or push.
- No password, token or code on a command line, in an environment variable set inline in a command, in a log line or in a commit.
- `npm run build:static` must keep passing, and `out/_headers` must be unchanged apart from the per-build sha256 values.
- `src/lib/data/browser-safe-imports.test.ts` must keep passing: nothing under `src/lib/**/server/` is reachable from browser code.
- Run `npm test` and `npx tsc --noEmit` before every commit (the test runner does not type-check). Lint baseline is 3 errors, 8 warnings; add none.
- No new npm dependency.
- Messages shown to people are plain sentences; none reveals whether an account exists or is an admin.
- Tests first for every pure function. A handler validates everything before its first write.

## Review Focus

1. A request arrives with a `Host` that differs only by case or carries `:443`. Expected: accepted as the app's host, not 421.
2. A person behind an IPv6 address that changes within its `/64` between attempts. Expected: one throttle bucket, and their earlier successful sign-in still marks the bucket as known.
3. An admin types a recovery code that was valid before this stage. Expected: the same answer and the same amount of hashing as a wrong code; the stored codes are gone after the index step.
4. `MONGODB_URI` names no database, or is exported in the shell and points somewhere other than `--db`. Expected: the app refuses to start; a script refuses before connecting.
5. A page prerendered at build time is served in production. Expected: it carries the request's nonce on every inline script (no CSP violation in either theme).

Each is pinned by a test in the task that owns the code (Tasks 2, 5, 6, 3 and 4, 2 and 9).

---

### Task 1: Shared security headers and the server CSP builder

**Files:**
- Create: `src/lib/deploy/security-headers.ts`, `src/lib/deploy/security-headers.test.ts`
- Modify: `src/lib/deploy/static-headers.ts` (import the shared values; output unchanged), `next.config.ts`

**Interfaces:**
- Produces:
  - `SECURITY_HEADERS: Record<string, string>` (the seven headers now in `static-headers.ts`, same values)
  - `cspWith(scriptSrc: string, options?: { upgradeInsecure?: boolean }): string` (every directive of today's static policy, `script-src` replaced by the argument; `upgradeInsecure` defaults to true)
  - `serverCsp(nonce: string, mode: { dev: boolean; localHttp: boolean }): string` → `script-src 'self' 'nonce-<nonce>' 'strict-dynamic'`, plus `'unsafe-eval'` only when `dev`; no `upgrade-insecure-requests` when `localHttp`
  - `newNonce(): string` (16 random bytes, base64; uses Web Crypto so it runs in the proxy)
- The module imports nothing from `node:` and nothing by the `@/` alias, so `next.config.ts` can import it by relative path.

- [ ] **Step 1: Failing tests** in `security-headers.test.ts`: `cspWith("script-src 'self'")` equals today's `contentSecurityPolicy([])` exactly; `serverCsp("abc", { dev: false, localHttp: false })` contains `'nonce-abc'` and `'strict-dynamic'` and neither `'unsafe-inline'` in `script-src` nor `'unsafe-eval'`; with `dev: true` it has `'unsafe-eval'`; with `localHttp: true` it has no `upgrade-insecure-requests`; `style-src` is `'self' 'unsafe-inline'` with no nonce in every mode; two `newNonce()` calls differ and match `/^[A-Za-z0-9+/]{22}==$/`.
- [ ] **Step 2: Run** `npm test`; expect the new file to fail on missing exports.
- [ ] **Step 3: Implement** the module; make `static-headers.ts` import `SECURITY_HEADERS` and build its policy with `cspWith`.
- [ ] **Step 4:** In `next.config.ts`, the non-static branch gets `async headers()` returning `SECURITY_HEADERS` for `source: "/:path*"`. The static branch is untouched.
- [ ] **Step 5: Run** `npm test` (the existing `static-headers` tests must pass unchanged), `npx tsc --noEmit`.
- [ ] **Step 6: Commit** `feat(deploy): shared security headers and a nonce CSP builder for the server build`.

### Task 2: Nonce CSP and host check in the proxy

**Files:**
- Create: `src/lib/deploy/host-rule.ts`, `src/lib/deploy/host-rule.test.ts`
- Modify: `src/proxy.ts`, `src/app/layout.tsx`

**Interfaces:**
- Consumes: `serverCsp`, `newNonce` (Task 1).
- Produces:
  - `hostProblem(host: string | null, appOrigin: string | undefined): string | null` — null when `appOrigin` is unset; otherwise compares host names case-insensitively, treating a missing port as the scheme's default (`app.example.com`, `APP.example.com` and `app.example.com:443` all match `https://app.example.com`); returns `"Wrong host"` otherwise.
  - `isPagePath(pathname: string): boolean` — false for `/api`, `/api/**`, `/_next/**`, and any path whose last segment has a file extension.

- [ ] **Step 1: Failing tests** for both functions, including the three matching host spellings, a different host, a null host, `http://localhost:3040` against `localhost:3040`, and the paths `/`, `/finance/accounts`, `/api/auth/session`, `/_next/static/x.js`, `/favicon.ico`.
- [ ] **Step 2: Implement** `host-rule.ts`.
- [ ] **Step 3: Proxy.** Matcher becomes every path except `/_next/static`, `/_next/image` and files with an extension. Order inside `proxy()`: demo guard (API paths only, as today); when `NODE_ENV === "production"`, `hostProblem(request.headers.get("host"), process.env.APP_ORIGIN)` → 421 JSON `{ error: "Wrong host" }`; the edgectl host rule (unchanged); then for `isPagePath` requests, build a nonce and policy (`dev: NODE_ENV !== "production"`, `localHttp: ALLOW_LOCAL_PRODUCTION === "1"`), set `content-security-policy` and `x-nonce` on the **request** headers passed to `NextResponse.next({ request: { headers } })`, and set `Content-Security-Policy` on the response. API paths get no CSP (they answer JSON).
- [ ] **Step 4: Layout.** `RootLayout` becomes `async`. When `process.env.NEXT_PUBLIC_DEMO !== "1"`, read `(await headers()).get("x-nonce")` and pass it as `nonce` to `ThemeProvider`; in the demo build that branch must not run (the comparison is against the inlined constant, so it is removed at build time).
- [ ] **Step 5: Verify.** `npm test`, `npx tsc --noEmit`. Then `npm run build:static` must pass; save `out/_headers` from before this task (build on the task's base commit into another `NEXT_DIST_DIR`) and confirm the two files are equal after replacing every `sha256-…` value with a placeholder. Record both commands and the result in the report.
- [ ] **Step 6: Commit** `feat(deploy): per-request CSP nonce and a host check in the proxy`.

### Task 3: Startup check and production database settings

**Files:**
- Create: `src/lib/deploy/env-rules.ts`, `src/lib/deploy/env-rules.test.ts`, `src/instrumentation.ts`
- Modify: `src/lib/db.ts`

**Interfaces:**
- Produces: `envProblems(env: Record<string, string | undefined>): string[]` — one plain sentence per problem, each naming the setting; empty when the build is the demo.
- Rules (spec D3): `MONGODB_URI` set; a `mongodb://` or `mongodb+srv://` address; names a database; the database is not `test`; has a user name; host is loopback (`127.0.0.1`, `localhost`, `[::1]`) or the address asks for TLS (`tls=true`, `ssl=true` or `mongodb+srv`). `AUTH_TRUSTED_PROXY_HEADER` set. `AUTH_TRUSTED_PROXY_HOPS`, when set, matches `/^[1-9]\d*$/`. `APP_ORIGIN` set, `https:`, no path, query or fragment. With `ALLOW_LOCAL_PRODUCTION=1` **and** a loopback database host: the user name is not required and `APP_ORIGIN` may be `http://localhost:<port>` or `http://127.0.0.1:<port>`; with that flag and a non-loopback database host, the flag itself is a problem.

- [ ] **Step 1: Failing tests**: a complete valid environment gives `[]`; each rule broken alone gives exactly one problem naming its setting; an address with no database, and one naming `test`, are each refused; the local flag cases above; the demo build gives `[]` whatever else is set.
- [ ] **Step 2: Implement** `env-rules.ts` (pure, no imports from `node:`).
- [ ] **Step 3: `src/instrumentation.ts`**: `export async function register()`; when `process.env.NEXT_RUNTIME === "nodejs"` and `NODE_ENV === "production"`, call `envProblems(process.env)`; if any, `console.error` them one per line and `throw new Error("Refusing to start: fix the settings above")`. When `ALLOW_LOCAL_PRODUCTION === "1"`, log one line: `LOCAL PRODUCTION MODE: not for a public server`.
- [ ] **Step 4: `db.ts`**: in production pass `autoIndex: false, autoCreate: false` to `mongoose.connect`.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit`; confirm `browser-safe-imports.test.ts` passes.
- [ ] **Step 6: Commit** `feat(deploy): refuse to start in production with unsafe settings; no automatic indexes there`.

### Task 4: Scripts take the address from the environment; index step

**Files:**
- Modify: `src/lib/auth/server/script-target.ts` and its test, `scripts/auth/target.ts`, `scripts/auth/create-admin.ts`, `claim-data.ts`, `reset-password.ts` (only where they mention `--uri`), `Makefile`, `README.md` (Accounts section)
- Create: `scripts/deploy/build-indexes.ts`

**Interfaces:**
- Produces:
  - `parseTarget(argv: string[], env?: Record<string, string | undefined>): ScriptTarget` — the address is `env.MONGODB_URI` when set, else `mongodb://127.0.0.1:27017/<db>`. `--uri` is gone: passing it throws `--uri is no longer accepted: set MONGODB_URI`. The database in the address must equal `--db`, as today. `ScriptTarget` is unchanged.
  - `scripts/deploy/build-indexes.ts --db <name>`: connects with `connectTo`; for each model in `MODELS` (from `src/lib/data/mongo-store.ts`) and `AuthUser`, `AuthSession`, `AuthToken`, `AuthThrottle`, `AuthEvent`: `createCollection()` if missing, `createIndexes()`, then `diffIndexes()`. Prints one line per model. Never drops an index: anything `diffIndexes` lists under `toDrop` is printed as "left in place (the claim removes old indexes)". Exit 1 if any build failed or anything is left to create.
- Makefile: `guard-db` refuses `DB=test` and `DB=tracker` unless `LIVE=1`; the account targets no longer build an address themselves (the script does), so an exported `MONGODB_URI` is used and a mismatch with `DB` is refused by the script; new target `make indexes`. `scratch` and `flows-server` keep setting their own address.

- [ ] **Step 1: Failing tests** in `script-target.test.ts`: env address used; default is `127.0.0.1`; `--uri` throws the message above; env address naming another database than `--db` throws and names both; env address with credentials and `?authSource=admin` parses (`uriDatabase` must ignore the query).
- [ ] **Step 2: Implement** `parseTarget`; update the three scripts' usage text.
- [ ] **Step 3: Write** `build-indexes.ts`; add `make indexes`; update `guard-db`.
- [ ] **Step 4: Verify** against `tracker_scratch` only: `make indexes` prints every model and exits 0; run it twice (the second run creates nothing); `make indexes DB=tracker` refuses; `MONGODB_URI=mongodb://127.0.0.1:27017/tracker_isolation make claim ADMIN=x@example.test` refuses with the mismatch message before connecting.
- [ ] **Step 5: Commit** `feat(deploy): scripts read the database address from the environment; explicit index step`.

### Task 5: Throttle keys by address bucket, and a per-email outer limit

**Files:**
- Create: `src/lib/auth/server/address-bucket.ts`, `address-bucket.test.ts`
- Modify: `src/lib/auth/server/throttle-rules.ts` and test, `throttle.ts`, `sign-in.ts`, `recovery.ts`, `src/models/auth/AuthEvent.ts` (index, if missing), `scripts/auth-flows/run.ts`

**Interfaces:**
- Produces:
  - `addressBucket(address: string): string` — IPv4 unchanged; IPv4-mapped IPv6 (`::ffff:1.2.3.4`) → the IPv4 address; other IPv6 → its first four groups, fully expanded and lowercase, followed by `::/64`.
  - In `throttle-rules.ts`: `EMAIL_ANY_LIMIT = 20`, `EMAIL_ANY_BLOCK_S = 900`; `afterFailure` and `takeState` take an optional last argument `flatBlockSeconds?: number` (when given, a block is always exactly that long, no doubling).
  - `ThrottleKey` becomes `{ key: string; limit: number; flatBlockSeconds?: number; passWhenBlocked?: boolean }`. In `takeAttempt`, a key with `passWhenBlocked` that is blocking does not refuse; the attempt is still counted on it.
  - `signInKeys(request: Request, email: string, now: Date): Promise<ThrottleKey[]>` in `throttle.ts`:
    - no client address known → exactly today's `throttleKeys(request, email)`;
    - address known → `email:<email>|<bucket>` (limit `EMAIL_LIMIT`), `email-any:<email>` (limit `EMAIL_ANY_LIMIT`, `flatBlockSeconds: EMAIL_ANY_BLOCK_S`, `passWhenBlocked` true when this bucket is known for the account), `addr:<bucket>` (limit `ADDRESS_LIMIT`).
    - "known": an `AuthEvent` of kind `sign_in` for that email within the last 60 days whose stored address has the same bucket.
  - `addressKeys` (used by invite acceptance, reauth and reset use) keys on `addr:<bucket>`.
  - On success: keys starting `email:` or `reauth:` are cleared as today; `email-any:` and `addr:` get their attempt given back (so they count failures only).
- `signIn` and `recoverWithCode` call `signInKeys` in place of `throttleKeys(request, email)`.

- [ ] **Step 1: Failing tests** for `addressBucket`: `203.0.113.7`; `::ffff:203.0.113.7`; `2001:db8:1:2:aaaa:bbbb:cccc:dddd` and `2001:db8:1:2::1` give the same bucket; `2001:db8:1:3::1` gives another; `::1`; uppercase input.
- [ ] **Step 2: Failing tests** in `throttle-rules.test.ts`: with `flatBlockSeconds: 900` the 20th, 21st and 30th failures each block exactly 900 s; without it the existing doubling tests pass unchanged.
- [ ] **Step 3: Implement** both, then `signInKeys` and the `passWhenBlocked` branch. Add `{ email: 1, kind: 1, at: -1 }` to `AuthEvent` if no existing index starts with `email`.
- [ ] **Step 4: Flow checks** added to `scripts/auth-flows/run.ts` (it already sends the test proxy header): (a) 5 wrong passwords from address A block A, and the same account still signs in from address B; (b) after a successful sign-in from B, 20 failures spread over four other addresses block a fifth unknown address for that email (429) while B still signs in; (c) two addresses in one IPv6 `/64` share a block.
- [ ] **Step 5: Run** `npm test`, `npx tsc --noEmit`, then the flow runner (`make flows-reset`, `make flows-server` in the background, `make flows-check`): all checks pass, the three new ones included.
- [ ] **Step 6: Commit** `feat(auth): throttle per address bucket; a stranger can no longer lock a known email`.

### Task 6: Admin accounts are controlled from the host only

**Files:**
- Modify: `src/lib/auth/server/account-rules.ts` and test, `people.ts`, `recovery.ts`, `accounts.ts`, `events.ts`, `src/lib/auth/event-labels.ts`, `scripts/auth/create-admin.ts`, `scripts/auth/reset-password.ts`, `scripts/deploy/build-indexes.ts`, `Makefile`, `README.md`, `src/components/auth/people-card.tsx`, `recovery-codes-card.tsx`, `password-card.tsx`, `src/app/(auth)/account/page.tsx`, `scripts/auth-flows/run.ts`
- Create: `scripts/auth/admin-access.ts` (one script, sub-commands `disable`, `enable`, `end-sessions`)

**Interfaces:**
- Produces in `account-rules.ts`:
  - `HOST_ONLY: Refusal = { status: 400, error: "Admin accounts are managed on the host" }`
  - `disableProblem` returns `HOST_ONLY` whenever `target.role === "admin"` (the "last admin" rule moves to the script); `enableProblem(target: { role }): Refusal | null` the same; `resetLinkProblem(target: { role }): Refusal | null` the same.
  - `lastAdminProblem(target: { role; disabledAt? }, enabledAdminCount: number): string | null` for the script.
- Behaviour (spec E, every row of its table):
  - `recoverWithCode`: the conditional update's filter gains `role: { $ne: "admin" }`. An admin therefore falls into the existing `CODE_MISMATCH` path after the same single hash.
  - `createReset`: refuses with `HOST_ONLY` for an admin target, before any write.
  - `disableUser` / `enableUser`: refuse with `HOST_ONLY` for an admin target.
  - `regenerateCodes`: refuses with `HOST_ONLY` for an admin session.
  - `changePassword`: for an admin, stores no recovery codes and returns `codes: []`; for a member, unchanged.
  - `create-admin` and `reset-password`: issue and print no recovery codes for an admin; `reset-password` on a member is unchanged. `reset-password` also ends every session of the account (it does already for members; confirm for admins).
  - `build-indexes.ts` ends with one idempotent write: `AuthUser.updateMany({ role: "admin" }, { $set: { recoveryCodes: [] } })`, and prints how many accounts it changed.
  - New event kinds, recorded with `request: null`: `admin_disabled_on_host`, `admin_enabled_on_host`, `admin_sessions_ended_on_host`; labels in `event-labels.ts`.
  - `admin-access.ts --db <name> --email <address> <disable|enable|end-sessions>`: refuses a member; `disable` refuses the last enabled admin and also ends that admin's sessions and cancels their reset links.
  - Makefile: `make admin-disable EMAIL=…`, `make admin-enable EMAIL=…`, `make admin-sessions-end EMAIL=…`.
- UI: the People list shows an admin row with no Disable, Enable or Reset link buttons and the note "Managed on the host"; the account page shows no recovery-codes card to an admin; the password card shows the new codes only when the list is not empty.

- [ ] **Step 1: Failing tests** in `account-rules.test.ts` for the four rule functions (admin target refused, member target unchanged, last admin).
- [ ] **Step 2: Implement** the rules and wire the five server functions.
- [ ] **Step 3: Scripts and Makefile.** Verify on `tracker_scratch` without a terminal: each new target reaches its script, a member address is refused, the last enabled admin cannot be disabled.
- [ ] **Step 4: UI changes.**
- [ ] **Step 5: Flow checks** in `scripts/auth-flows/run.ts`, each over HTTP: an admin's valid-format recovery code gets the same status and body as a wrong code for a member; creating a reset link for an admin → 400; disabling and enabling an admin → 400; an admin regenerating codes → 400; an admin's password change returns no codes and a member's still returns ten.
- [ ] **Step 6: Run** `npm test`, `npx tsc --noEmit`, the flow runner, `src/lib/data/serve-guards.test.ts` included.
- [ ] **Step 7: Commit** `feat(auth): admin accounts are controlled from the host only`.

### Task 7: Carried items

**Files:**
- Modify: the events route and its server function (`src/app/api/auth/events/route.ts`, the function it calls), `src/components/auth/events-card.tsx`, `src/hooks/auth/use-account.ts`, `src/lib/auth/validators.ts`; `src/lib/auth/server/claim-plan.ts` and test, `scripts/auth/claim-data.ts`; `src/lib/auth/password-rules.ts`
- Create: `src/lib/auth/server/common-passwords.ts`, its test, `src/lib/auth/server/common-passwords.txt` (data), `src/lib/auth/server/common-passwords.LICENSE.md`

**Interfaces:**
- Events: `GET /api/auth/events?filter=all|changes&before=<ISO time>` → `{ events: [...], more: boolean }`, 50 per page, newest first, sorted by `at` then `_id`. `changes` leaves out `sign_in`, `sign_in_failed`, `sign_out`, `reauth_failed`, `recovery_failed`, `reset_failed`, `invite_failed`, `password_change_failed`. The card gets two filter buttons and an "Older" button.
- Claim: when the blocker is a second Cash account, the message names it: `Remove the Cash account created by signing in before the claim: _id <id>, created <date>`, and says which one holds transactions.
- Passwords: `isCommonPassword(normalized: string): boolean` in `common-passwords.ts`, loading the text file once into a `Set` on first call (`fs.readFileSync` relative to the module). The list is a published top-100,000 list whose licence allows redistribution; the licence file names the source, the licence and the date fetched. It is checked wherever the server sets a password (invite acceptance, recovery, reset use, password change, `create-admin`, `reset-password`), after `passwordProblem`, with the same message that function uses for a common password. `password-rules.ts` keeps its small list for the forms.

- [ ] **Step 1: Failing tests**: the events filter and paging rule as a pure function (which kinds are changes; `more` true only when a 51st exists); the claim message; `isCommonPassword` true for three entries taken from the file, false for a 20-character random string, and case handled the way `passwordProblem` handles it.
- [ ] **Step 2: Implement** all three.
- [ ] **Step 3: Confirm** with the production bundle that the list is not shipped: after `npm run build`, no file under `.next/static` contains the list's 50,000th entry. `browser-safe-imports.test.ts` passes.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `feat(auth): activity filter and paging, a clearer claim message, a larger common-password list`.

### Task 8: Deploy files and the runbook

**Files (all new):**
- `scripts/deploy/update.sh`, `scripts/deploy/backup.sh` (the restore drill is a section of the runbook, not a script)
- `deploy/systemd/tracker-suite.service`, `tracker-backup.service`, `tracker-backup.timer`, `cloudflared-tracker.service`
- `deploy/cloudflared/config.example.yml`, `deploy/nftables.conf`, `deploy/env.example`, `deploy/mongod.conf.example`, `deploy/unattended-origins.conf`
- `docs/deploy-live.md`
- `src/lib/deploy/deploy-files.test.ts`

**Requirements (spec A, B, C, F):**
- `tracker-suite.service`: `User=tracker`, `EnvironmentFile=/etc/tracker-suite/env`, `WorkingDirectory=/srv/tracker-suite/current`, `ExecStart` ends in `next start -H 127.0.0.1`, `Restart=on-failure`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `ReadWritePaths=/srv/tracker-suite/current/.next/cache`.
- `update.sh <tag-or-commit>`: `set -euo pipefail`; refuses to run as root; fetches with the deploy key; checks the ref is an ancestor of `origin/main`; new folder under `/srv/tracker-suite/releases/`; `npm ci`, `npm test`, `npx tsc --noEmit`, `npm run build` with **no** settings file loaded; then loads `/etc/tracker-suite/env` only for `build-indexes`; switches the `current` link; restarts the service through the one `sudo` rule the runbook installs; requests `http://127.0.0.1:3000/api/auth/session` with `Host` taken from `APP_ORIGIN`, expecting 200; on failure prints the single command that points `current` back. Keeps the last five releases.
- `backup.sh`: `mongodump --config /etc/tracker-suite/backup.conf --archive --gzip | age -r "$(cat /etc/tracker-suite/backup.pub)" > <dated file>`; `set -o pipefail`; writes to a temporary name and renames on success; prunes to 14 nightly and 8 weekly; never writes an unencrypted file.
- `cloudflared` config: one hostname → `http://127.0.0.1:3000`, catch-all `http_status:404`, `warp-routing` disabled; its unit runs as user `cloudflared` with the same confinement options.
- `nftables.conf`: inbound default drop, loopback and established allowed, SSH only from a placeholder management subnet; IPv4 and IPv6.
- `env.example` lists every setting with a placeholder and no real value; `MONGODB_URI` uses `127.0.0.1` and a named database `tracker`; `AUTH_TRUSTED_PROXY_HEADER=cf-connecting-ip` (Cloudflare overwrites it, and only `cloudflared` can reach the app).
- `docs/deploy-live.md`, in the style of `docs/deploy-static.md`, sections in this order: what you need; create the VM (CPU type `host`, sizes, own bridge or VLAN); Proxmox firewall rules (IPv4 and IPv6, IP and MAC filter, datacenter, node and network-card level); base system (users `tracker`, `tracker-deploy`, SSH keys only, nftables, unattended upgrades with the three extra origins); MongoDB (install, `mongod.conf`, the four logins with exact `mongosh` lines that prompt for passwords, the `--config` files with mode 0600); Node and the app (deploy key, first `update.sh`); settings file; Cloudflare (two-factor on the account, tunnel with a local config, DNS record, the Configuration Rule turning off script injection, the rate-limit rule, "Always use HTTPS"); moving the data in (streamed over SSH, auth collections left out, then admin, claim dry run, claim, indexes); checks before go-live (the spec's Verification list as commands); backups (timer, pulling the files from another machine with a read-only key, Proxmox snapshots hold everything in clear); restore drill; updating; admin account commands (section E); what to do if locked out; what is deliberately not set up (edgectl, Cloudflare Access, alerts).
- Every command in the runbook that needs a password prompts for it or reads a mode-0600 file. None passes it as an argument.

- [ ] **Step 1: Failing test** `deploy-files.test.ts` reading the files as text: the app unit contains `-H 127.0.0.1`, `User=tracker`, `NoNewPrivileges=yes`; no file under `deploy/` or `scripts/deploy/` contains `0.0.0.0`; `env.example` names every setting `envProblems` checks and its `MONGODB_URI` passes `envProblems` once the placeholder password is filled; `update.sh` does not load the settings file before the line that runs `npm run build`; `backup.sh` contains `| age` on the `mongodump` line; the cloudflared example has a 404 catch-all; the runbook contains no line with `--password ` or `mongodb://<user>:<password>@` on a command line.
- [ ] **Step 2: Write** the files.
- [ ] **Step 3: Check** `bash -n` on both scripts, `shellcheck` if it is installed (say in the report if it is not), `systemd-analyze verify` is not available on macOS: say so.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `docs(deploy): runbook, units and scripts for the Proxmox VM behind a Cloudflare Tunnel`.

### Task 9: Prove a production build locally

**Files:**
- Modify: `Makefile` (`make prod-local`), `docs/deploy-live.md` (a short "try it on your own machine first" section), `docs/superpowers/specs/2026-11-28-live-deployment-design.md` (an outcome section: what was checked, what was not)

**Interfaces:**
- `make prod-local`: `npm run build` into `NEXT_DIST_DIR=.next-prodlocal`, then `next start -H 127.0.0.1 -p 3040` with `NODE_ENV=production ALLOW_LOCAL_PRODUCTION=1 APP_ORIGIN=http://localhost:3040 AUTH_TRUSTED_PROXY_HEADER=x-test-forwarded-for MONGODB_URI=mongodb://127.0.0.1:27017/tracker_scratch`.

- [ ] **Step 1:** Add the target; start it in the background.
- [ ] **Step 2: Check and record** each of these with the command used and the result:
  - the startup log has the local-mode line; with `APP_ORIGIN` removed the server exits naming it; the same for `MONGODB_URI` and `AUTH_TRUSTED_PROXY_HEADER`;
  - `curl -sI http://localhost:3040/login` shows the seven security headers and a `Content-Security-Policy` with a nonce; two requests carry different nonces;
  - `curl -s -o /dev/null -w '%{http_code}' -H 'Host: evil.example' http://127.0.0.1:3040/login` prints 421;
  - in the browser pane, `/`, `/login`, `/dashboard` and `/finance` load with no CSP violation in the console, in light and in dark theme (the signed-in pages may show the sign-in redirect; that is fine, the check is the console);
  - `lsof -nP -iTCP:3040 -sTCP:LISTEN` shows `127.0.0.1:3040`, not `*:3040`;
  - `npm run build:static` passes.
- [ ] **Step 3: Stop** the server. Write the outcome section in the spec, listing as **not checked** everything that needs the real VM, Cloudflare or a person at a terminal.
- [ ] **Step 4: Commit** `docs(deploy): local production check and stage 3 outcome`.

---

## After the last task

Whole-branch review on the most capable model, then `/security-review` on the branch, one fix wave. The owner then follows `docs/deploy-live.md`; nothing in this plan installs anything on the VM or changes Cloudflare.
