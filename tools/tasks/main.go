// The program behind the make targets that need answers: accounts, backups and the dev server.
// Each task asks for what it needs (database, email, file) instead of taking arguments, and
// `menu` lists the tasks to pick from.
//
//	make tasks-build      builds it to .bin/tasks
//	.bin/tasks <task>     menu, dev, admin, reset-password, claim, claim-apply, backup, restore
//
// Run it from the project folder. In a terminal a list is an arrow-key menu; with piped input
// every question is a plain line.
//
// For a script, answers can be given in the environment and are then not asked for: DB, EMAIL,
// NAME, ADMIN, FILE, FROM, and YES=1 or LIVE=1 for the yes/no questions. MONGO is the server
// address (default mongodb://localhost:27017) and BACKUP_DIR the backup folder. Passwords are
// never taken here: the account scripts read them from the terminal themselves.
package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// --- Settings -------------------------------------------------------------------------------

func env(name string) string { return strings.TrimSpace(os.Getenv(name)) }

func envOr(name, fallback string) string {
	if value := env(name); value != "" {
		return value
	}
	return fallback
}

func mongo() string { return envOr("MONGO", "mongodb://localhost:27017") }

// shownMongo is the server address for messages, with any user name and password hidden.
func shownMongo() string { return redactURI(mongo()) }
func backupDir() string  { return envOr("BACKUP_DIR", "backups") }

// --- Databases ------------------------------------------------------------------------------

// listDatabases is the databases on the server; ok is false when they cannot be listed (no
// mongosh, or the server is down).
func listDatabases() (names []string, ok bool) {
	// The address goes through the environment, not the command line, where other users of
	// the machine could read a password in it
	cmd := exec.Command("mongosh", "--nodb", "--quiet", "--eval",
		`connect(process.env.TASKS_MONGO).adminCommand({listDatabases:1,nameOnly:true}).databases.map(d=>d.name).join("\n")`)
	cmd.Env = append(os.Environ(), "TASKS_MONGO="+mongo())
	out, err := cmd.Output()
	if err != nil {
		return nil, false
	}
	return userDatabases(strings.Split(string(out), "\n")), true
}

type database struct {
	name string
	// exists is false only when the server was asked and has no such database
	exists bool
}

// What a name the server does not have means.
const (
	missingStops = iota
	// Asks first: a typing mistake would otherwise quietly make a new, empty database
	missingCreates
)

func liveCheck(name string) error {
	if name != liveDatabase {
		return nil
	}
	return confirm(fmt.Sprintf("%q is the live database. Continue?", liveDatabase), "LIVE")
}

// chooseDatabase asks which database, offering the ones on the server.
func chooseDatabase(question string, ifMissing int) (database, error) {
	known, listed := listDatabases()
	if !listed {
		fmt.Printf("Could not list the databases at %s; type the name.\n", shownMongo())
	}
	name := env("DB")
	if name == "" {
		if len(known) > 0 {
			var err error
			if name, err = choose(question, known, extras{other: "Type another name"}); err != nil {
				return database{}, err
			}
		} else {
			name = ask(question)
		}
	}
	if problem := databaseNameProblem(name); problem != "" {
		return database{}, stopf("%s. %s", problem, nothingChanged)
	}
	exists := !listed || slices.Contains(known, name)
	if !exists {
		if ifMissing == missingStops {
			return database{}, stopf("There is no database named %q at %s. %s", name, shownMongo(), nothingChanged)
		}
		if err := confirm(fmt.Sprintf("There is no database named %q yet. Create it?", name), "YES"); err != nil {
			return database{}, err
		}
	}
	if err := liveCheck(name); err != nil {
		return database{}, err
	}
	return database{name: name, exists: exists}, nil
}

// --- Running other programs -----------------------------------------------------------------

// run runs a program on this terminal and stops the task, with its exit code, if it fails.
func run(extraEnv []string, program string, args ...string) error {
	cmd := exec.Command(program, args...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	cmd.Env = append(os.Environ(), extraEnv...)
	// Ctrl-C belongs to the program while it runs (a password prompt, the dev server)
	signal.Ignore(os.Interrupt)
	defer signal.Reset(os.Interrupt)

	err := cmd.Run()
	var exit *exec.ExitError
	switch {
	case err == nil:
		return nil
	case errors.As(err, &exit):
		code := exit.ExitCode()
		if code < 1 {
			code = 1
		}
		return &stop{code: code}
	default:
		return stopf("Could not run %s: %v", program, err)
	}
}

func runAuthScript(script string, args ...string) error {
	all := []string{"--experimental-strip-types", "--no-warnings", "--import", "./scripts/register-ts.mjs", "scripts/auth/" + script}
	return run(nil, "node", append(all, args...)...)
}

// dump writes db to a new file in the backup folder and returns its path. The folder and the
// file are readable only by their owner: they hold real data.
func dump(db, label string, quiet bool) (string, error) {
	dir := backupDir()
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", stopf("Could not make the folder %s: %v. %s", dir, err, nothingChanged)
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return "", stopf("Could not make the folder %s private: %v. %s", dir, err, nothingChanged)
	}
	file := filepath.Join(dir, backupFileName(db, time.Now(), label))
	err := withToolConfig(func(config string) error {
		return run(nil, "mongodump", dumpArgs(config, db, file, quiet)...)
	})
	if err != nil {
		return "", err
	}
	// The folder is already private; this covers a file that is later moved out of it
	_ = os.Chmod(file, 0o600)
	return file, nil
}

// withToolConfig writes the server address to a private temporary config file for mongodump or
// mongorestore, runs use with its path, and removes it.
func withToolConfig(use func(config string) error) error {
	file, err := os.CreateTemp("", "tasks-mongo-*.yaml") // made with mode 0600
	if err != nil {
		return stopf("Could not write a temporary settings file: %v. %s", err, nothingChanged)
	}
	defer os.Remove(file.Name())
	_, err = file.WriteString(toolConfig(mongo()))
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return stopf("Could not write a temporary settings file: %v. %s", err, nothingChanged)
	}
	return use(file.Name())
}

// backupFiles is the backup files in the backup folder and in this folder, by name.
func backupFiles() []string {
	found := []string{}
	for _, dir := range []string{backupDir(), "."} {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if !entry.IsDir() && isBackupFile(entry.Name()) {
				found = append(found, filepath.Join(dir, entry.Name()))
			}
		}
	}
	return found
}

// --- Tasks ----------------------------------------------------------------------------------

type task struct {
	name  string
	label string
	run   func() error
}

// Filled in init: the menu task refers back to this list.
var tasks []task

func init() {
	tasks = []task{
		{"dev", "Run the app on http://localhost:3030", dev},
		{"admin", "Create an admin account", admin},
		{"reset-password", "Set a new password for an account", resetPassword},
		{"claim", "Show what would be given to an admin (changes nothing)", claim},
		{"claim-apply", "Give ownerless records to an admin", claimApply},
		{"backup", "Save a database to a dated file", backup},
		{"restore", "Replace a database's collections with a backup file's", restore},
	}
}

func findTask(name string) *task {
	for i := range tasks {
		if tasks[i].name == name {
			return &tasks[i]
		}
	}
	return nil
}

func dev() error {
	const fromFile = "use the one in .env.local"
	db := env("DB")
	if db == "" {
		if known, _ := listDatabases(); len(known) > 0 {
			var err error
			if db, err = choose("Database", known, extras{blank: fromFile, other: "Type another name"}); err != nil {
				return err
			}
		} else {
			db = ask("Database (Enter to " + fromFile + ")")
		}
	}
	if db == "" {
		return run(nil, "npm", "run", "dev")
	}
	if problem := databaseNameProblem(db); problem != "" {
		return stopf("%s.", problem)
	}
	if err := liveCheck(db); err != nil {
		return err
	}
	uri := mongo() + "/" + db
	fmt.Println("Using " + redactURI(uri))
	// A variable set here wins over the one in .env.local
	return run([]string{"MONGODB_URI=" + uri}, "npm", "run", "dev")
}

func admin() error {
	db, err := chooseDatabase("Database for the new admin", missingCreates)
	if err != nil {
		return err
	}
	email, err := needed("EMAIL", "Email", "An email")
	if err != nil {
		return err
	}
	name, err := needed("NAME", "Name", "A name")
	if err != nil {
		return err
	}
	return runAuthScript("create-admin.ts", "--db", db.name, "--email", email, "--name", name)
}

func resetPassword() error {
	db, err := chooseDatabase("Database", missingStops)
	if err != nil {
		return err
	}
	email, err := needed("EMAIL", "Email of the account", "An email")
	if err != nil {
		return err
	}
	return runAuthScript("reset-password.ts", "--db", db.name, "--email", email)
}

// claimTarget is the two answers both claim tasks need.
func claimTarget() (db database, adminEmail string, err error) {
	if db, err = chooseDatabase("Database", missingStops); err != nil {
		return
	}
	adminEmail, err = needed("ADMIN", "Admin's email", "The admin's email")
	return
}

func claim() error {
	db, adminEmail, err := claimTarget()
	if err != nil {
		return err
	}
	return runAuthScript("claim-data.ts", "--db", db.name, "--admin", adminEmail)
}

func claimApply() error {
	db, adminEmail, err := claimTarget()
	if err != nil {
		return err
	}
	if err := confirm(fmt.Sprintf("Give every ownerless record in %q to %s?", db.name, adminEmail), "YES"); err != nil {
		return err
	}
	return runAuthScript("claim-data.ts", "--db", db.name, "--admin", adminEmail, "--apply")
}

func backup() error {
	// No default: a backup of the wrong database is worse than none
	db, err := chooseDatabase("Database to back up", missingStops)
	if err != nil {
		return err
	}
	file, err := dump(db.name, "", false)
	if err != nil {
		return err
	}
	fmt.Println("Wrote " + file)
	return nil
}

func restore() error {
	db, err := chooseDatabase("Database to restore into", missingCreates)
	if err != nil {
		return err
	}

	file := env("FILE")
	if file == "" {
		if files := backupFiles(); len(files) > 0 {
			if file, err = choose("Backup file", files, extras{other: "Type another path"}); err != nil {
				return err
			}
		} else {
			file = ask("Backup file (path)")
		}
	}
	if file == "" {
		return stopf("A backup file is needed. %s", nothingChanged)
	}
	if info, err := os.Stat(file); err != nil || info.IsDir() {
		return stopf("No such file: %s. %s", file, nothingChanged)
	}

	from := env("FROM")
	if from == "" && env("YES") != "1" {
		from = ask("Database inside the file (Enter if it holds only one)")
	}
	if from != "" {
		if problem := databaseNameProblem(from); problem != "" {
			return stopf("%s. %s", problem, nothingChanged)
		}
	}

	fmt.Println("Stop the app before restoring. Collections that are only in the database are kept.")
	if err := confirm(fmt.Sprintf("Replace collections in %q with those in %s?", db.name, file), "YES"); err != nil {
		return err
	}
	if db.exists {
		saved, err := dump(db.name, "before-restore", true)
		if err != nil {
			return err
		}
		fmt.Printf("Saved the current %s to %s\n", db.name, saved)
	}
	return withToolConfig(func(config string) error {
		return run(nil, "mongorestore", restoreArgs(config, file, db.name, from)...)
	})
}

func menu() error {
	width := 0
	for _, t := range tasks {
		width = max(width, len(t.name))
	}
	lines := make([]string, len(tasks))
	for i, t := range tasks {
		lines[i] = fmt.Sprintf("%-*s  %s", width, t.name, t.label)
	}
	choice, err := choose("What do you want to do?", lines, extras{blank: "leave"})
	if err != nil || choice == "" {
		return err
	}
	// A pick is a whole line; typed text may be just the task's name
	name := strings.Fields(choice)[0]
	t := findTask(name)
	if t == nil {
		return stopf("%q is not one of the tasks.", choice)
	}
	return t.run()
}

func main() {
	name := "menu"
	if len(os.Args) > 1 {
		name = os.Args[1]
	}
	var err error
	if t := findTask(name); t != nil {
		err = t.run()
	} else if name == "menu" {
		err = menu()
	} else {
		names := []string{"menu"}
		for _, t := range tasks {
			names = append(names, t.name)
		}
		err = stopf("Unknown task %q. Tasks: %s", name, strings.Join(names, ", "))
	}

	var stopped *stop
	switch {
	case err == nil:
	case errors.As(err, &stopped):
		if stopped.message != "" {
			fmt.Fprintln(os.Stderr, stopped.message)
		}
		os.Exit(stopped.code)
	default:
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
