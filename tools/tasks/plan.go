package main

// The pure pieces: reading an answer, naming a backup file, and building the arguments for
// mongodump and mongorestore.

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// liveDatabase needs a yes before anything touches it.
const liveDatabase = "test"

// Databases MongoDB keeps for itself; never offered as a choice.
var systemDatabases = []string{"admin", "config", "local"}

var databaseName = regexp.MustCompile(`^[A-Za-z0-9_-]{1,63}$`)

// userDatabases is the databases a person would pick from, sorted.
func userDatabases(names []string) []string {
	out := []string{}
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name != "" && !slices.Contains(systemDatabases, name) && !slices.Contains(out, name) {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out
}

// resolveChoice says what a typed answer to a numbered list means: a whole number in range
// picks that option (1 is the first), anything else is taken as typed. Empty stays empty.
func resolveChoice(answer string, options []string) string {
	text := strings.TrimSpace(answer)
	if index, err := strconv.Atoi(text); err == nil && index >= 1 && index <= len(options) {
		return options[index-1]
	}
	return text
}

// isYes accepts y and yes in any case. Anything else, including empty, is no.
func isYes(answer string) bool {
	switch strings.ToLower(strings.TrimSpace(answer)) {
	case "y", "yes":
		return true
	}
	return false
}

// databaseNameProblem is why name cannot be used as a database name, or "". It keeps names
// safe in a file name too.
func databaseNameProblem(name string) string {
	if name == "" {
		return "A database name is needed"
	}
	if !databaseName.MatchString(name) {
		return "A database name may only have letters, digits, _ and -, up to 63 of them"
	}
	return ""
}

// backupFileName is "dps_fn-20261130-183539.archive.gz"; label goes between name and time.
func backupFileName(db string, at time.Time, label string) string {
	if label != "" {
		label += "-"
	}
	return fmt.Sprintf("%s-%s%s.archive.gz", db, label, at.Format("20060102-150405"))
}

// isBackupFile is true for the files `backup` writes and for mongodump's plain archives.
func isBackupFile(name string) bool {
	return strings.HasSuffix(name, ".archive.gz") || strings.HasSuffix(name, ".archive")
}

// redactURI is a server address safe to print: a user name and password in it become "***".
func redactURI(uri string) string {
	start := 0
	if scheme := strings.Index(uri, "://"); scheme >= 0 {
		start = scheme + 3
	}
	// Credentials sit before the last @ of the host part, which ends at the first / or ?
	end := len(uri)
	if stop := strings.IndexAny(uri[start:], "/?"); stop >= 0 {
		end = start + stop
	}
	at := strings.LastIndex(uri[start:end], "@")
	if at < 0 {
		return uri
	}
	return uri[:start] + "***" + uri[start+at:]
}

// toolConfig is the config file handed to mongodump and mongorestore. The address goes there,
// not on the command line, where other users of the machine could read a password in it.
func toolConfig(uri string) string {
	return "uri: " + strconv.Quote(uri) + "\n"
}

func dumpArgs(config, db, file string, quiet bool) []string {
	args := []string{}
	if quiet {
		args = append(args, "--quiet")
	}
	return append(args, "--config="+config, "--db="+db, "--gzip", "--archive="+file)
}

// restoreArgs restores a gzip archive into db, replacing collections of the same name. With
// from, only that database in the file is used. Without it every collection in the file goes
// into db, which is right for a file that holds one database.
func restoreArgs(config, file, db, from string) []string {
	args := []string{"--config=" + config, "--gzip", "--archive=" + file, "--drop"}
	if from != "" {
		args = append(args, "--nsInclude="+from+".*", "--nsFrom="+from+".$coll$")
	} else {
		args = append(args, "--nsFrom=$db$.$coll$")
	}
	return append(args, "--nsTo="+db+".$coll$")
}
