# dan muck.

My personal site and the productivity app I use every day, in one Next.js project. The front page is a landing page; the app and its dashboard live at `/dashboard`. The app has five modules: Finance, Figure (fitness and diet), Future (apartment tracker), Projects and Links.

## Two ways to run it

| | Local server | Public site |
|---|---|---|
| Data | MongoDB ("My data"), or browser storage if you switch | Sample data stored in the visitor's browser |
| Build | `npm run dev` / `npm run build` | `npm run build:static` |
| Server | Next.js with API routes | Static files only, no server and no database |

Both run the same pages and the same module code. The app header's data switch chooses between "My data" and "Browser data" on the local server; the public build is locked to browser data.

## Local setup

You need Node.js and a local MongoDB.

```bash
npm install
```

Create `.env.local`:

```bash
MONGODB_URI=mongodb://localhost:27017/tracker
```

Then:

```bash
npm run dev    # http://localhost:3030
npm test       # unit tests for the pure library code
npm run lint
```

## Publishing

```bash
npm run build:static     # writes the static site to out/
npm run preview:static   # serves out/ on http://localhost:8788
npm run deploy:static    # checks, builds and deploys
```

The full steps, including one-time hosting setup, are in [docs/deploy-static.md](docs/deploy-static.md).

## Accounts

Short commands for everything below are in the `Makefile`: run `make` to list them, or `make menu` to pick one from a list. The ones that need answers (`dev`, `admin`, `reset-password`, `claim`, `claim-apply`, `backup`, `restore`) ask for them: you choose the database from the ones on the server and type the rest, and the live database (`test`) needs a yes. They are run by a small Go program in `tools/tasks`, which `make` builds to `.bin/tasks` the first time, so Go has to be installed. For a script, the answers can be given as variables instead (`DB`, `EMAIL`, `NAME`, `ADMIN`, `FILE`, `FROM`, and `YES=1` or `LIVE=1` for the yes/no questions) and are then not asked for.

The local server needs a signed-in person for every module page and API route. The public site has no accounts: its sign-in, invite, recovery, reset and account pages say so. Every record belongs to one person, and nobody can read or change another person's data.

**First-time setup**, in this order, with the app stopped:

1. Stop every server that uses the database, and take a `mongodump` of it.
2. `create-admin`: creates the first admin. It asks for the password in the terminal and prints the recovery codes once; keep them somewhere safe.
3. `claim-data` without `--apply`: a report that writes nothing. Read it, including the index changes.
4. `claim-data --apply`: gives every existing record to the admin and rebuilds the indexes.
5. Start the app and sign in.

```bash
RUN="node --experimental-strip-types --no-warnings --import ./scripts/register-ts.mjs"
$RUN scripts/auth/create-admin.ts --db <name> --email <email> --name <name>
$RUN scripts/auth/claim-data.ts --db <name> --admin <email>            # report only
$RUN scripts/auth/claim-data.ts --db <name> --admin <email> --apply
$RUN scripts/auth/reset-password.ts --db <name> --email <email>        # last resort, asks for the new password
```

Each script connects only to the database named by `--db` and refuses an optional `--uri` that names another. `reset-password` is for when an admin has lost both the password and the recovery codes; it also ends that person's sessions and cancels their unused reset links.

**People.** An admin adds people from Account, People: an Invite makes a one-time link that lasts 72 hours, and the invited person chooses their own password. A Reset link (1 hour, one use) lets an admin help someone who is locked out; an admin can also disable a person, which ends their sessions. Links are shown once and are never sent by email.

**Recovery codes.** Each person has ten single-use recovery codes. Entering an email and a code on the recovery page (`/recover`) sets a new password and ends every session. Account, Recovery codes makes a new set. Every new password (a change on Account, a recovery code, a Reset link, `reset-password`) also replaces all ten codes, shown once, and cancels unused Reset links, so someone who knew the old password keeps no way back in.

**Sessions.** A session ends after 14 days unused or 60 days in all, and signing in again ends the earlier one. Changing a password, or other sensitive actions, asks for the password again.

**Cookies on `localhost`.** Browsers share a cookie for `localhost` across every port. The scratch server and the main app therefore sign each other out (both use the same cookie name), and any other dev server you run on `localhost` receives your session cookie. For real data, open the app on a host name of its own, for example `http://tracker.localhost:3030` (any `*.localhost` name reaches this machine). `next start` over plain `http` sets a `Secure` `__Host-` cookie, which some browsers refuse on `http`: use `https` in front of it, or `next dev`, which uses a plain cookie.

**Environment** (leave both unset when no proxy sits in front of the app; the address throttle then reads no header):

- `AUTH_TRUSTED_PROXY_HEADER`: the request header a trusted proxy appends the caller's address to, for example `x-forwarded-for`.
- `AUTH_TRUSTED_PROXY_HOPS`: how many trusted proxies append to it (default 1). The address is the entry counted from the right, because a caller controls the left of the list.

**Checks over a real database.** Each uses its own throwaway database, hard-coded in the script, and starts from its reset script. The headers of `scripts/auth-isolation/run.ts` and `scripts/auth-flows/run.ts` give the exact commands.

```bash
node scripts/auth-isolation/reset-db.mjs        # database tracker_isolation
$RUN scripts/auth-isolation/run.ts
node scripts/auth-flows/reset-db.mjs            # database tracker_authflows, server on port 3034
AUTH_TRUSTED_PROXY_HEADER=x-test-forwarded-for MONGODB_URI=mongodb://localhost:27017/tracker_authflows \
  NEXT_DIST_DIR=.next-authflows npx next dev -p 3034
$RUN scripts/auth-flows/run.ts check --base http://localhost:3034
```

## Desktop app (trial, macOS)

`desktop/` is an Electron shell that starts its own copy of the server on this Mac and shows it in a translucent window. It is the full server app, not the demo: it needs MongoDB on this machine and an account (see Accounts).

- `make desktop` builds the server (`.next-desktop/standalone`) and opens the app from this checkout.
- `make desktop-app` builds `build/desktop/Tracker Suite-darwin-<arch>/Tracker Suite.app`. It is unsigned, for this Mac only.

**Settings.** An app opened from Finder gets no `.env` files, so its settings are a JSON file: `~/Library/Application Support/Tracker Suite/config.json` (menu: Tracker Suite > Open Settings File). It is written on first run pointing at an empty `tracker_desktop` database; change the name at the end of `MONGODB_URI` to the database that holds your data and reopen the app. `TZ`, `AUTH_*` and `EDGECTL_*` values go in the same file, as text in quotes. The server's output is in `server.log` beside it.

**How it runs.** The server listens on `127.0.0.1:3040` only, and stops when the app quits. The window has its own cookie jar, so signing in here does not touch a browser's session. The translucent backgrounds are in `src/app/globals.css` under `html[data-desktop]`, an attribute only the app's preload script sets, so the web version is unchanged.

## Backups

```bash
make backup     # asks which database; writes backups/<name>-<date>-<time>.archive.gz
make restore    # asks which database and which file, then for a yes
```

Stop the app before a restore. `restore` lists the backup files in `backups/` and in the project folder. It first saves the current database to `backups/<name>-before-restore-…`, then replaces each collection that is in the file; collections that are only in the database are left alone. The file can come from `make backup` or from `mongodump --gzip --archive` on another machine, whatever its database was called. If a file holds several databases, name the one to take when it asks; otherwise press Enter.

Backups hold real data. The `backups/` folder is readable only by you, and git ignores `*.archive.gz`.

## Where things live

- `src/app/(site)/`: the landing page at `/`
- `src/app/(app)/dashboard/`: the dashboard, one card per module
- `src/app/(app)/<module>/`: module pages, inside the sidebar shell
- `src/app/api/`: API routes (local server only)
- `src/lib/site.ts`: all landing-page copy
- `src/components/site/`, `src/components/brand/`: landing sections and the wordmark
- `src/components/dashboard/`, `src/lib/dashboard/`: the module cards on the dashboard
- `src/{models,hooks,components,lib,types}/<module>/`: each module's own code
- `src/lib/data/`: the storage layer shared by MongoDB and browser data
- `src/lib/modules.ts`: the module registry
