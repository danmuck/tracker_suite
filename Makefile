# Short commands for the account scripts. Run `make` to list them.
#
# DB defaults to the scratch database. The live database (`test`) is refused unless you add LIVE=1.

DB ?= tracker_scratch
MONGO ?= mongodb://localhost:27017
TS := node --experimental-strip-types --no-warnings --import ./scripts/register-ts.mjs

.DEFAULT_GOAL := help
.PHONY: help guard-db need-email need-admin admin reset-password claim claim-apply \
        dev scratch isolation flows-reset flows-server flows-check

help:
	@echo "Accounts (DB=$(DB); add DB=<name> to change, LIVE=1 to allow the live database):"
	@echo "  make admin EMAIL=you@example.test NAME=\"Your Name\"   create an admin (asks for a password)"
	@echo "  make reset-password EMAIL=you@example.test           set a new password (asks for it)"
	@echo "  make claim ADMIN=you@example.test                    show what would be given to that admin"
	@echo "  make claim-apply ADMIN=you@example.test              give ownerless records to that admin"
	@echo ""
	@echo "Development (http://localhost:3030):"
	@echo "  make dev                run the app against the database in .env.local"
	@echo "  make dev DB=<name>      run the app against that database instead"
	@echo ""
	@echo "Walk-through:"
	@echo "  make scratch            run the app on http://localhost:3031 against tracker_scratch"
	@echo ""
	@echo "Checks (each uses its own throwaway database):"
	@echo "  make isolation          reset tracker_isolation and run the isolation checks"
	@echo "  make flows-reset        empty tracker_authflows"
	@echo "  make flows-server       run the app on http://localhost:3034 for the flow checks"
	@echo "  make flows-check        run the sign-in and recovery checks against that server"

guard-db:
	@if [ "$(DB)" = "test" ] && [ "$(LIVE)" != "1" ]; then \
	  echo "Refusing DB=test: that is the live database. Add LIVE=1 if you mean it."; exit 1; fi

need-email:
	@if [ -z "$(EMAIL)" ]; then echo "Add EMAIL=<address>"; exit 1; fi

need-admin:
	@if [ -z "$(ADMIN)" ]; then echo "Add ADMIN=<the admin's email>"; exit 1; fi

admin: guard-db need-email
	@if [ -z "$(NAME)" ]; then echo "Add NAME=\"<name>\""; exit 1; fi
	$(TS) scripts/auth/create-admin.ts --db "$(DB)" --email "$(EMAIL)" --name "$(NAME)"

reset-password: guard-db need-email
	$(TS) scripts/auth/reset-password.ts --db "$(DB)" --email "$(EMAIL)"

claim: guard-db need-admin
	$(TS) scripts/auth/claim-data.ts --db "$(DB)" --admin "$(ADMIN)"

claim-apply: guard-db need-admin
	$(TS) scripts/auth/claim-data.ts --db "$(DB)" --admin "$(ADMIN)" --apply

# Without DB= on the command line this is plain `npm run dev`, which reads .env.local. With DB=
# the address is set here, and a variable set on the command line wins over .env.local.
DB_GIVEN := $(filter-out file,$(origin DB))

dev: $(if $(DB_GIVEN),guard-db)
	$(if $(DB_GIVEN),MONGODB_URI=$(MONGO)/$(DB) npm run dev,npm run dev)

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
