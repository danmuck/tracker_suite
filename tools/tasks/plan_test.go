package main

import (
	"slices"
	"strings"
	"testing"
	"time"
)

func TestUserDatabasesHidesMongoDBsOwnAndSorts(t *testing.T) {
	got := userDatabases([]string{"local", "tracker_scratch", "admin", "dps_fn", "config", " ", "dps_fn"})
	want := []string{"dps_fn", "tracker_scratch"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestResolveChoice(t *testing.T) {
	options := []string{"dps_fn", "tracker_scratch"}
	cases := map[string]string{
		"2":      "tracker_scratch",
		" 1 ":    "dps_fn",
		"3":      "3",
		"0":      "0",
		"-1":     "-1",
		"finlog": "finlog",
		"  ":     "",
	}
	for answer, want := range cases {
		if got := resolveChoice(answer, options); got != want {
			t.Errorf("resolveChoice(%q) = %q, want %q", answer, got, want)
		}
	}
}

func TestIsYes(t *testing.T) {
	for _, a := range []string{"y", "Y", "yes", " YES "} {
		if !isYes(a) {
			t.Errorf("isYes(%q) should be true", a)
		}
	}
	for _, a := range []string{"", "n", "no", "yep", "1"} {
		if isYes(a) {
			t.Errorf("isYes(%q) should be false", a)
		}
	}
}

func TestDatabaseNameProblem(t *testing.T) {
	for _, ok := range []string{"dps_fn", "tracker-2", "A1"} {
		if p := databaseNameProblem(ok); p != "" {
			t.Errorf("%q should be allowed, got %q", ok, p)
		}
	}
	for _, bad := range []string{"", "a b", "../x", "a/b", "a.b", "a$b", strings.Repeat("x", 64)} {
		if databaseNameProblem(bad) == "" {
			t.Errorf("%q should be refused", bad)
		}
	}
}

func TestBackupFileName(t *testing.T) {
	at := time.Date(2026, time.November, 30, 8, 5, 9, 0, time.Local)
	if got := backupFileName("dps_fn", at, ""); got != "dps_fn-20261130-080509.archive.gz" {
		t.Errorf("got %q", got)
	}
	if got := backupFileName("dps_fn", at, "before-restore"); got != "dps_fn-before-restore-20261130-080509.archive.gz" {
		t.Errorf("got %q", got)
	}
}

func TestIsBackupFile(t *testing.T) {
	if !isBackupFile("dps_fn-20261130-080509.archive.gz") || !isBackupFile("old.archive") || isBackupFile("notes.gz") {
		t.Fatal("wrong match")
	}
}

func TestDumpArgs(t *testing.T) {
	got := dumpArgs("/tmp/c.yaml", "dps_fn", "backups/x.archive.gz", false)
	want := []string{"--config=/tmp/c.yaml", "--db=dps_fn", "--gzip", "--archive=backups/x.archive.gz"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v", got)
	}
	if dumpArgs("u", "d", "f", true)[0] != "--quiet" {
		t.Fatal("quiet should come first")
	}
}

func TestRestoreArgs(t *testing.T) {
	whole := restoreArgs("/tmp/c.yaml", "b.archive.gz", "dps_fn", "")
	want := []string{
		"--config=/tmp/c.yaml", "--gzip", "--archive=b.archive.gz", "--drop",
		"--nsFrom=$db$.$coll$", "--nsTo=dps_fn.$coll$",
	}
	if !slices.Equal(whole, want) {
		t.Fatalf("got %v", whole)
	}
	one := restoreArgs("u", "b.archive.gz", "dps_fn", "test")[4:]
	if !slices.Equal(one, []string{"--nsInclude=test.*", "--nsFrom=test.$coll$", "--nsTo=dps_fn.$coll$"}) {
		t.Fatalf("got %v", one)
	}
}

func TestRedactURIHidesCredentials(t *testing.T) {
	cases := map[string]string{
		"mongodb://localhost:27017":                               "mongodb://localhost:27017",
		"mongodb://app:s3cret@db.example:27017/?authSource=admin": "mongodb://***@db.example:27017/?authSource=admin",
		"mongodb://app@db.example":                                "mongodb://***@db.example",
		"mongodb://app:p%40ss@h1,h2/x":                            "mongodb://***@h1,h2/x",
	}
	for uri, want := range cases {
		got := redactURI(uri)
		if got != want {
			t.Errorf("redactURI(%q) = %q, want %q", uri, got, want)
		}
		if strings.Contains(got, "s3cret") || strings.Contains(got, "p%40ss") {
			t.Errorf("redactURI(%q) leaked the password: %q", uri, got)
		}
	}
}

func TestNoArgumentCarriesTheServerAddress(t *testing.T) {
	const secret = "mongodb://app:s3cret@db.example:27017"
	all := append(dumpArgs("/tmp/c.yaml", "d", "f", true), restoreArgs("/tmp/c.yaml", "f", "d", "x")...)
	for _, arg := range all {
		if strings.Contains(arg, "s3cret") || strings.Contains(arg, "mongodb://") {
			t.Errorf("argument carries the address: %q", arg)
		}
	}
	if got := toolConfig(secret); got != "uri: \"mongodb://app:s3cret@db.example:27017\"\n" {
		t.Errorf("toolConfig = %q", got)
	}
}
