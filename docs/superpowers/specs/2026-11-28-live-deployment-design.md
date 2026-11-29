# Live deployment (auth stage 3) — Design

Stage 3 of `docs/superpowers/specs/2026-11-28-auth-design.md`. Stages 1 and 2 are on `dev`.

## Intent

Put the server build ("My data", with sign-in) on the internet for the owner and the people the owner invites, from a virtual machine on the owner's Proxmox host, reached only through a Cloudflare Tunnel. Security comes first: a mistake here exposes real financial records and the owner's home network.

## Goals

- The app answers at one public HTTPS host name; nothing on the home router is opened.
- A break-in to the app or the VM cannot reach the home network or the Proxmox management page.
- The database is reachable only from the VM itself, needs a login, and the app's login can touch one database only.
- The server build sends a Content Security Policy and the other security headers the static build already sends.
- The app refuses to start in production with a missing or unsafe setting.
- A written, repeatable procedure for first install, update, backup, restore and lockout (`docs/deploy-live.md`).
- A backup that has been restored once, on purpose, before the site is called live.
- The throttling gaps stage 2 left open are closed before strangers can reach the sign-in page.

## Non-goals

- Sign in with Apple (stage 4).
- More than one app server, containers, an orchestrator, zero-downtime deploys.
- Email sending, public sign-up, a second sign-in step.
- Monitoring dashboards and alerting beyond what is listed under Operations.
- Running edgectl from the live site (see Decisions).

## Anti-goals

- Any inbound port forwarded on the router, or the app or database listening on a non-loopback address.
- The Proxmox management page, SSH or MongoDB reachable through the tunnel.
- Secrets (database password, tunnel token) in the repository, in shell history or in a world-readable file.
- A deploy procedure that only works from memory.

## Constraints

- Cloudflare terminates TLS and forwards plain HTTP to the VM through the tunnel. Cloudflare can see traffic in clear; the owner accepted this.
- The session cookie in production is `__Host-ts_session` with `Secure`. The browser sees HTTPS, so this works although the app itself hears HTTP on loopback.
- `sameOriginProblem` compares `Origin` with `Host`. The tunnel must pass the public host name through unchanged (cloudflared's default; do not set `httpHostHeader`).
- `@node-rs/argon2` is a native module, so the build must run on the VM (Linux x64), not be copied from the owner's Mac.
- MongoDB 5 and later need a CPU with AVX. The VM's CPU type in Proxmox must be `host` (or `x86-64-v3`), not the default.
- The static demo stays where it is (Cloudflare Pages) and is not touched by this stage.
- Never test against the live database. Everything below is tried on `tracker_scratch` or a throwaway database first.

## Approaches

1. **Proxmox VM behind a Cloudflare Tunnel, MongoDB on the same VM (picked by the owner).** No open ports, home address hidden, database never on a network. Costs: the owner patches the VM, uptime follows home power and internet, Cloudflare sees traffic in clear.
2. Managed container host (Render or Fly.io) with MongoDB Atlas. No system to patch and a fixed outbound address for the Atlas allowlist, but a monthly cost and the data lives with two more companies.
3. Proxmox VM with a port forward and Caddy. Only the owner sees traffic, but the home address is public and port 443 is open on the router.
4. Private network only (Tailscale or WireGuard). The sign-in page is not on the internet at all, but every invited person must install and be added to the network.

Vercel was ruled out earlier: the limit on parallel password hashes is per process, and its functions are many short-lived processes.

## Decisions

Made by the owner: host on a Proxmox VM; reach it through a Cloudflare Tunnel; admin accounts are controlled only from a terminal on the host, and an admin account cannot be recovered without the owner doing it there (section E).

Made here, as proposals the owner can change:

- **One VM** holds the app, MongoDB and `cloudflared`. A second VM for the database adds a network hop to protect and nothing else at this size.
- **Debian 13**, Node 24 from NodeSource, MongoDB 8 Community from MongoDB's own package repository, `cloudflared` from Cloudflare's. All three update through `apt`.
- **systemd, no containers.** One service for the app, the packaged services for MongoDB and `cloudflared`.
- **Public name `app.<the owner's domain>`**, separate from the static demo's name. The `__Host-` cookie is bound to that one host.
- **Database name `tracker`**, not `test`. The local `test` data is renamed on the way in.
- **edgectl stays off on the live site.** No `EDGECTL_*` setting is given, so its status is "not configured"; `src/proxy.ts` already refuses its routes under a non-loopback host name. An operator console on the internet needs its own design.
- **Deploys are pulled, by hand, from `main`.** The owner runs one command on the VM over SSH from the home network. No webhook, no CI access to the VM.

## Design

### A. Network

```
browser ──HTTPS──> Cloudflare ══tunnel (outbound from VM)══> cloudflared ──HTTP──> 127.0.0.1:3000 (Next)
                                                                                        │
                                                                              127.0.0.1:27017 (MongoDB)
```

- The VM is on its own Proxmox bridge or VLAN. Proxmox firewall rules for the VM: inbound, only SSH (22) from the owner's management address or subnet; outbound, DNS, NTP, HTTP and HTTPS to the internet, and UDP 7844 / TCP 7844 for the tunnel; **no outbound to the home subnets, the Proxmox host, or the router's own admin ports**. The rules cover IPv6 as well as IPv4: the home's IPv6 prefix, link-local and unique-local ranges and `169.254.0.0/16` are blocked too. The Proxmox firewall is on at datacenter, node and VM network-card level, with the IP and MAC filters on so the VM cannot use another address. Backups leave by being pulled (F), so this rule needs no exception.
- Inside the VM, `nftables` repeats the inbound rule (default drop, SSH from the management subnet, loopback).
- SSH: keys only, no root login, no passwords.
- The tunnel has one public host name mapped to `http://127.0.0.1:3000`, and a catch-all that answers 404. Its ingress rules are a local, root-owned config file on the VM (a locally managed tunnel), so someone who gets into the Cloudflare account cannot point the tunnel at SSH or MongoDB. Private-network routing (WARP) stays off. `cloudflared` runs as its own user under systemd confinement, not as root. The Cloudflare account has two-factor sign-in with a security key or authenticator app.
- Cloudflare zone settings for this host name: SSL mode Full is not relevant to a tunnel, but "Always use HTTPS" on; everything that rewrites HTML or injects a script off for this host name (Rocket Loader, Email Address Obfuscation, Automatic HTTPS Rewrites, Bot Fight Mode's JavaScript detections, Web Analytics auto-inject), by a Configuration Rule scoped to the host name where the setting is zone-wide, because they would break the CSP; no caching rule for `/api/*`. One rate-limit rule on `/api/auth/*` (the free plan allows one) as an outer limit, set looser than the app's own throttle.

### B. The VM

- 2 virtual CPUs, 4 GB memory, 32 GB disk; CPU type `host`. `next build` needs the memory, not the running app.
- Users: `tracker` (no login shell, runs the app, can read the code but not write it), `tracker-deploy` (no login shell, owns `/srv/tracker-suite` and runs the build; never root, so package install scripts never run as root), the owner's admin user (sudo). A break-in to the running app cannot change the code it runs.
- `unattended-upgrades` for security updates, with automatic reboot at a set night hour. The NodeSource, MongoDB and Cloudflare package origins are added to its allowed list; by default it updates Debian only.
- Time zone UTC. The app's date handling already compares stored UTC days with the browser's local day; the server's zone must not matter. Verification checks this.

### C. MongoDB

- `bindIp: 127.0.0.1`, `security.authorization: enabled`.
- Three logins: `admin` (user administration, used only for setup), `tracker_app` (`readWrite` on `tracker` only, used by the app and the account scripts), `tracker_backup` (`backup` role, used by the dump job), and `tracker_drill` (`readWrite` on `tracker_restore` only, used by the restore drill). The restore itself is run by `admin`. All are created in the `admin` database. Connection addresses use `127.0.0.1`, not `localhost`. No tool is ever given a password on its command line (other users on the machine could read it there): `mongodump` and `mongorestore` read a `--config` file with mode 0600.
- No TLS on the loopback connection: both ends are the same machine.
- Production connection: `autoIndex: false` and `autoCreate: false` in `src/lib/db.ts` when `NODE_ENV === "production"`. Indexes are built by a deploy step (D).

### D. App changes

1. **Security headers** for the server build, in `next.config.ts` `headers()` on every path: the same set the static build sends (`Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`). The values move to one shared, pure module that both `src/lib/deploy/static-headers.ts` and the server config import, so the two builds cannot drift.
2. **Content Security Policy** with a per-request nonce, set in `src/proxy.ts` for page requests (the matcher grows from `/api` to every path except `/_next/static`, images and the favicon). `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `'unsafe-inline'` and no `eval` for scripts in production; every other directive equals the static build's policy. The proxy sets the policy on the request headers (Next reads the nonce for its own inline scripts from there) and on the response; `next-themes` gets it through its `nonce` prop. `src/app/layout.tsx` is shared with the static export, where reading request headers breaks the build: the nonce is read only when the build is not the demo, and the static build's output must not change. Development keeps what Next's dev server needs (`'unsafe-eval'`), only when `NODE_ENV !== "production"`. The policy builder is a pure function with tests. This makes every page render per request; at this size that is acceptable.
3. **Startup check.** `src/instrumentation.ts` calls a pure `envProblems(env)` (`src/lib/deploy/env-rules.ts`) when `NODE_ENV === "production"` and the build is not the demo, and exits with the list of problems if there are any. Rules: `MONGODB_URI` is set, names a database (an unnamed one silently means `test`) other than `test`, carries a user name, and either targets a loopback host or asks for TLS; `AUTH_TRUSTED_PROXY_HEADER` is set; `AUTH_TRUSTED_PROXY_HOPS`, if set, is a positive whole number; `APP_ORIGIN` is set and is an `https://` origin with no path. Throwing from `register()` is enough to stop `next start`. For trying a production build on the owner's machine only, `ALLOW_LOCAL_PRODUCTION=1` relaxes two rules when the database host is loopback: the user name, and `http://localhost:<port>` as `APP_ORIGIN`; the startup log says so in one loud line. The CSP leaves out `upgrade-insecure-requests` in that mode.
4. **Host check.** In production, `src/proxy.ts` answers 421 to any request whose `Host` is not the host of `APP_ORIGIN` (the deploy script's own check sends that `Host`). The app listens on loopback only, so this is a second fence, not the first.
5. **Client address.** No code change: `AUTH_TRUSTED_PROXY_HEADER=cf-connecting-ip`, hops 1. Cloudflare overwrites that header, and only `cloudflared` can reach the app.
6. **Index step.** `scripts/deploy/build-indexes.ts`: for every model in `MODELS` and the five auth models, `createIndexes()`, then print `diffIndexes()`; non-zero exit if anything is left to create or a build fails. Never drops an index. Takes the connection from `MONGODB_URI` and requires `--db <name>` to match, like the account scripts.
7. **Scripts take the connection from the environment.** `parseTarget` in `src/lib/auth/server/script-target.ts` takes the address from `MONGODB_URI` (so a password never sits in a flag or the process list); `--db` must still match the database in it. The `Makefile` passes `MONGODB_URI` from the environment when it is set, and keeps building the local address from `DB` otherwise. Its `guard-db` refuses `DB=tracker` as well as `DB=test` without `LIVE=1`. On the VM the admin runs the account commands as `sudo -u tracker sh -c '. /etc/tracker-suite/env; make …'`; the runbook gives the exact lines.
8. **Throttle gaps from stage 2** (all in `src/lib/auth/server/`, pure rules with tests first):
   - When a client address is known, sign-in and recovery count failures on `email:<email>|<address bucket>` instead of `email:<email>`. A stranger can then only slow their own address. A second, much looser key `email-any:<email>` still bounds guessing spread over many addresses: every failure counts toward it whatever the address, its limit is 20 failures in the 15-minute window, and its block is a flat 15 minutes (no doubling). When it is blocking, it refuses only attempts whose address bucket has no successful sign-in for that account in the last 60 days (read from `AuthEvent`, compared by bucket), so devices the person already uses keep working. A success clears the `email:` key as today and gives its own attempt back on `email-any:`, so that key counts failures only. What remains: during an active attack, a person signing in from a network they have never used waits up to 15 minutes at a time.
   - Address bucket: an IPv6 address counts as its `/64`; an IPv4-mapped IPv6 address counts as the IPv4 address. The bucket is used in every throttle key that carries an address, the plain `addr:` key included.
9. **Smaller carried items:** the admin activity list gains a filter (all, account changes only) and "older" paging; `claim-data` names the Cash account to remove when it blocks on a second one; the common-password list grows to a published top-100,000 list, loaded once into a `Set` on first use. The large list is server-only (`src/lib/auth/server/`), checked where a password is set; the small list in browser-safe `password-rules.ts` stays as the form's early hint, so nothing large ships to the browser.

### E. Admin accounts are controlled from the host only

The owner's rule: nothing reachable over the network may create, restore, disable or enable an admin. Today the web allows four such things; each is closed.

| Today, over the web | After |
|---|---|
| An admin recovers with a recovery code (`/api/auth/recover`) | Refused for admins, with the same answer and the same timing as a wrong code, so the page does not reveal who is an admin |
| An admin makes a reset link for another admin | Refused (400); reset links are for members only. Unused reset links for a person are cancelled if that person is ever made an admin |
| An admin disables or enables another admin | Refused (400); the People list shows admins without those buttons |
| An admin has recovery codes and can regenerate them | Admins have none: `create-admin` and `reset-password` stop issuing them for admins, the route refuses, the account page hides the card, and codes stored for existing admins are removed by the deploy's index step |

- The rules are pure functions in `src/lib/auth/server/account-rules.ts` with tests, and the auth-flow runner gains a check for each row.
- Terminal commands (scripts under `scripts/auth/`, each with a `make` target, each recording an `AuthEvent` marked as done from the host): `make admin` (exists), `make reset-password` (exists; also ends every session of that account), `make admin-disable`, `make admin-enable`, `make admin-sessions-end`. `admin-disable` refuses to disable the last enabled admin.
- Proposed here, the owner can tighten it: a signed-in admin can still change their own password by giving the current one, and can see and end their own sessions. That is use of the account, not recovery of it. Members keep recovery codes and admin-made reset links exactly as built.
- Consequence: an admin who forgets the password, or loses every signed-in device, is locked out until the owner runs `make reset-password` on the host, from the home network.

### F. Deploy and operations (`docs/deploy-live.md`, plus scripts under `scripts/deploy/`)

- **Settings file** `/etc/tracker-suite/env`, owned by root, group `tracker`, mode 0640, read by the systemd unit (`EnvironmentFile=`): `NODE_ENV`, `MONGODB_URI`, `APP_ORIGIN`, `AUTH_TRUSTED_PROXY_HEADER`, `PORT=3000`.
- **systemd unit** `tracker-suite.service`: `User=tracker`, `ExecStart` runs `next start -H 127.0.0.1` (without `-H` it listens on every interface; an environment variable does not change that), `Restart=on-failure`, and the usual confinement (`NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ReadWritePaths` limited to `.next/cache`).
- **`scripts/deploy/update.sh`**, run on the VM as `tracker-deploy`, fetching with a read-only deploy key for this one repository. The settings file is loaded only for the index step: with `NODE_ENV=production` set earlier, `npm ci` would skip the build tools. Steps: fetch, check out the given tag or commit of `main` into a new release folder, `npm ci`, `npm test`, `npx tsc --noEmit`, `npm run build`, build indexes, point `current` at the new folder, restart the service, then request `/api/auth/session` on loopback with the public `Host` and expect 200. On any failure before the switch nothing changes; after it, the script prints the one command that points `current` back.
- **Backups:** a nightly systemd timer runs `mongodump --archive --gzip` as `tracker_backup` piped straight into `age`, encrypting to the owner's public key, so no readable archive ever touches the disk and the private key is never on the VM. It keeps 14 nightly and 8 weekly files locally. The off-machine copy is pulled: a machine the owner chooses fetches the files over SSH with a key limited to reading that folder (see Open); a cloud bucket, if used instead, gets a write-only credential. Proxmox snapshots and VM backups hold the database, the tunnel credential and the database passwords in clear: they stay on the Proxmox host, or go only to an encrypted Proxmox Backup datastore, and are not the backup.
- **Restore drill:** from the owner's machine, decrypt the newest archive and stream it over SSH into `mongorestore` (run as `admin`) with the namespace renamed to `tracker_restore`; run the claim dry run against it as `tracker_drill` and compare per-collection counts with the live database (read by `admin`); drop it. Done once before go-live and written down as a procedure.
- **Moving the data in:** on the Mac, `mongodump` the local `test` and stream it over SSH (never left as a file on either side) into `mongorestore` with `--nsFrom 'test.*' --nsTo 'tracker.*'`. Whether the local accounts come along is the owner's choice (see Open); sessions, tokens and throttle records never do. Then `claim-apply` or its dry run: it is the claim, not `build-indexes`, that removes the old single-field unique indexes and reports any left, so the dry run must come back clean before go-live. Then build indexes.
- **Lockout of an admin:** SSH in from the home network and run `make reset-password` (section E). There is no other way.
- **Logs:** journald for all three services; the app already logs no passwords, tokens or codes. `journalctl` retention set to 30 days.

## Open (the owner's)

- The exact public host name.
- Where the encrypted backups are copied off the VM (another machine at home, Proxmox Backup Server, or a cloud bucket).
- Whether the domain's DNS is already on Cloudflare (the static demo on Pages suggests it is).
- Accounts on the live site: start clean (create the admin on the VM with a new password and claim the data there; recommended) or bring the local accounts along.
- Cloudflare Access in front of the whole site as an extra gate: it would hide the sign-in page from strangers, but each person then also proves an email address by a one-time code that Cloudflare mails. Not planned unless the owner asks.

## Left to the builder

- Exact nftables and Proxmox firewall syntax, unit file details, folder layout under `/srv/tracker-suite`.
- The Cloudflare rate-limit numbers, within "looser than the app's own".
- How the nonce is threaded through the root layout.
- The source of the common-password list, with its licence noted in the repository.

## Verification

- `npm test`, `npx tsc --noEmit`, `npm run lint`, the three parity replays, `make isolation` and the auth-flow runner pass; the flow runner gains checks for the new throttle keys.
- `npm run build:static` still passes its checks, and its headers are unchanged byte for byte.
- A production build run locally against `tracker_scratch` with `APP_ORIGIN` set: every page loads with no CSP violation in the console in both themes; a request with a wrong `Host` gets 421; starting with each required setting removed in turn exits with a message naming it.
- On the VM before DNS points at it: from another machine on the home network, ports 3000 and 27017 refuse connections; from the VM, the Proxmox host and a home address cannot be reached; `mongosh` without a login can read nothing.
- Through the public name: the response headers match the list in D1 and D2; sign in, invite a person, accept in another browser profile, recover with a code as a member; each row of the table in E is refused for an admin; the activity list shows the real client address, not Cloudflare's or `127.0.0.1`.
- With the VM's time zone set to something other than UTC for one run, a transaction dated today shows on today's date.
- The restore drill has been done once.
