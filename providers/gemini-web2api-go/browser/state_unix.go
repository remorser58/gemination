//go:build !windows

package main

import "os"

func createStateDir(path string) error {
	return os.MkdirAll(path, 0o700)
}

func stateLink(info os.FileInfo) bool {
	return info.Mode()&os.ModeSymlink != 0
}

func privateStatePath(_ string, info os.FileInfo) bool {
	return info.Mode().Perm()&0o077 == 0
}
