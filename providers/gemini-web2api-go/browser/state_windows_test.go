package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrivateGatewayStateOnWindows(t *testing.T) {
	root := t.TempDir()
	if out, err := exec.Command("icacls", root, "/grant", "*S-1-1-0:(OI)(CI)(RX)").CombinedOutput(); err != nil {
		t.Fatalf("prepare shared parent: %v %s", err, out)
	}
	store := newMemoryStore(root, memoryTestKey)
	mustMemoryAppend(t, store, "s", memoryFixtureEvent(t, "entry", "user", "evidence"))
	events := filepath.Join(store.sessionDir("s"), "events.log")
	const script = `$ErrorActionPreference='Stop'; $acl = if ([IO.Directory]::Exists($env:TARGET)) { [IO.Directory]::GetAccessControl($env:TARGET) } else { [IO.File]::GetAccessControl($env:TARGET) }; $acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value }`
	for _, path := range []string{store.dir, store.sessionDir("s"), events} {
		cmd := exec.Command("powershell", "-NoProfile", "-Command", script)
		cmd.Dir = filepath.Dir(path)
		cmd.Env = append(os.Environ(), "TARGET="+filepath.Base(path))
		out, err := cmd.CombinedOutput()
		if err != nil || len(out) == 0 || strings.Contains(string(out), "S-1-1-0") {
			t.Fatalf("private access on %s: %v %s", path, err, out)
		}
	}
	if out, err := exec.Command("icacls", events, "/grant", "*S-1-1-0:(R)").CombinedOutput(); err != nil {
		t.Fatalf("change archive permissions: %v %s", err, out)
	}
	if _, err := store.status(context.Background(), "s"); !errors.Is(err, errMemoryUnavailable) {
		t.Fatalf("shared archive accepted: %v", err)
	}
}

func TestLongAccountLockPath(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, strings.Repeat("a", 120), strings.Repeat("b", 120))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "계정 잠금")
	lease, err := tryBrowserAccountLock(path)
	if err != nil {
		t.Fatal(err)
	}
	defer lease.Close()
	if _, err := tryBrowserAccountLock(path); !errors.Is(err, errDriverBusy) {
		t.Fatalf("second lock: %v", err)
	}
}
