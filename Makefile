# Short commands for accounts, backups and servers. Run `make` to list them, or `make menu` to
# pick one from a list.
#
# The commands that need answers (a database, an email, a file) ask for them: nothing has to be
# typed on the command line. They are run by a small Go program, tools/tasks, built to .bin/tasks
# the first time and whenever its source changes. For a script, the answers can be given as
# variables instead and are then not asked for: DB, EMAIL, NAME, ADMIN, FILE, FROM, and YES=1 or
# LIVE=1 for the yes/no questions.

MONGO ?= mongodb://localhost:27017
BACKUP_DIR ?= backups
export MONGO BACKUP_DIR
TS := node --experimental-strip-types --no-warnings --import ./scripts/register-ts.mjs
TASKS := .bin/tasks
ASKING := menu dev admin reset-password claim claim-apply backup restore

.DEFAULT_GOAL := help
.PHONY: help $(ASKING) tasks-build tasks-test scratch isolation flows-reset flows-server flows-check desktop desktop-app

help:
	@echo "Each of these asks for what it needs (database, email, file):"
	@echo "  make menu               pick any of them from a list"
	@echo ""
	@echo "Development (http://localhost:3030):"
	@echo "  make dev                run the app against the database in .env.local, or one you pick"
	@echo ""
	@echo "Accounts:"
	@echo "  make admin              create an admin (asks for a password too)"
	@echo "  make reset-password     set a new password for an account"
	@echo "  make claim              show what would be given to an admin"
	@echo "  make claim-apply        give ownerless records to an admin"
	@echo ""
	@echo "Backups (files go to $(BACKUP_DIR)/, which git ignores):"
	@echo "  make backup             save a database to a dated file"
	@echo "  make restore            replace a database's collections with a backup file's"
	@echo "                          (saves the current ones first)"
	@echo ""
	@echo "These ask nothing:"
	@echo "  make scratch            run the app on http://localhost:3031 against tracker_scratch"
	@echo "  make isolation          reset tracker_isolation and run the isolation checks"
	@echo "  make flows-reset        empty tracker_authflows"
	@echo "  make flows-server       run the app on http://localhost:3034 for the flow checks"
	@echo "  make flows-check        run the sign-in and recovery checks against that server"
	@echo "  make tasks-test         run the tests of the program behind the asking commands"
	@echo ""
	@echo "Desktop app (macOS; its database is named in its own settings file, see README):"
	@echo "  make desktop            build the app's server and open the app from this checkout"
	@echo "  make desktop-app        build Tracker Suite.app into build/desktop/"

# The program that asks. Needs Go; rebuilt when its source changes.
$(TASKS): $(wildcard tools/tasks/*.go) tools/tasks/go.mod tools/tasks/go.sum
	@cd tools/tasks && go build -o ../../$(TASKS) .

tasks-build: $(TASKS)

tasks-test:
	cd tools/tasks && go vet ./... && go test ./...

$(ASKING): $(TASKS)
	@$(TASKS) $@

desktop:
	npm run desktop:build
	npm run desktop

desktop-app:
	npm run desktop:package

scratch:
	MONGODB_URI=$(MONGO)/tracker_scratch NEXT_DIST_DIR=.next-scratch npx next dev -p 3031

isolation:
	node scripts/auth-isolation/reset-db.mjs
	TZ=America/New_York $(TS) scripts/auth-isolation/run.ts

flows-reset:
	node scripts/auth-flows/reset-db.mjs

flows-server:
	AUTH_TRUSTED_PROXY_HEADER=x-test-forwarded-for MONGODB_URI=$(MONGO)/tracker_authflows \
	  NEXT_DIST_DIR=.next-authflows npx next dev -p 3034

flows-check:
	TZ=America/New_York $(TS) scripts/auth-flows/run.ts check --base http://localhost:3034
