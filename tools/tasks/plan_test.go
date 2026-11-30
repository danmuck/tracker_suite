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
	got := dumpArgs("mongodb://localhost:27017", "dps_fn", "backups/x.archive.gz", false)
	want := []string{"--uri=mongodb://localhost:27017", "--db=dps_fn", "--gzip", "--archive=backups/x.archive.gz"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %v", got)
	}
	if dumpArgs("u", "d", "f", true)[0] != "--quiet" {
		t.Fatal("quiet should come first")
	}
}

func TestRestoreArgs(t *testing.T) {
	whole := restoreArgs("mongodb://localhost:27017", "b.archive.gz", "dps_fn", "")
	want := []string{
		"--uri=mongodb://localhost:27017", "--gzip", "--archive=b.archive.gz", "--drop",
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
