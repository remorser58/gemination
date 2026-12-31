package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	advapi            = syscall.NewLazyDLL("advapi32.dll")
	convertDescriptor = advapi.NewProc("ConvertStringSecurityDescriptorToSecurityDescriptorW")
	getSecurityInfo   = advapi.NewProc("GetSecurityInfo")
	getAce            = advapi.NewProc("GetAce")
)

type stateSecurity struct {
	attr syscall.SecurityAttributes
	sid  string
}

// The descriptor belongs to LocalAlloc and lives as long as the gateway.
var privateSecurity = sync.OnceValues(func() (stateSecurity, error) {
	token, err := syscall.OpenCurrentProcessToken()
	if err != nil {
		return stateSecurity{}, err
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return stateSecurity{}, err
	}
	sid, err := user.User.Sid.String()
	if err != nil {
		return stateSecurity{}, err
	}
	sddl, err := syscall.UTF16PtrFromString("O:" + sid + "D:P(A;OICI;FA;;;" + sid + ")")
	if err != nil {
		return stateSecurity{}, err
	}
	var attr syscall.SecurityAttributes
	attr.Length = uint32(unsafe.Sizeof(attr))
	if ok, _, err := convertDescriptor.Call(uintptr(unsafe.Pointer(sddl)), 1, uintptr(unsafe.Pointer(&attr.SecurityDescriptor)), 0); ok == 0 {
		return stateSecurity{}, err
	}
	return stateSecurity{attr, sid}, nil
})

func stateName(path string) (*uint16, error) {
	name, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if !strings.HasPrefix(name, "\\\\?\\") {
		if strings.HasPrefix(name, "\\\\") {
			name = "\\\\?\\UNC\\" + name[2:]
		} else {
			name = "\\\\?\\" + name
		}
	}
	return syscall.UTF16PtrFromString(name)
}

func stateLink(info os.FileInfo) bool {
	data, ok := info.Sys().(*syscall.Win32FileAttributeData)
	return !ok || data.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0
}

func createStateDir(path string) error {
	if err := memoryRejectSymlinks(path); err != nil {
		return err
	}
	security, err := privateSecurity()
	if err != nil {
		return err
	}
	name, err := stateName(path)
	if err != nil {
		return err
	}
	err = syscall.CreateDirectory(name, &security.attr)
	if errors.Is(err, syscall.ERROR_PATH_NOT_FOUND) && filepath.Dir(path) != path {
		if err := createStateDir(filepath.Dir(path)); err != nil {
			return err
		}
		err = syscall.CreateDirectory(name, &security.attr)
	}
	if err != nil && !errors.Is(err, syscall.ERROR_ALREADY_EXISTS) {
		return err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if !info.IsDir() || !privateStatePath(path, info) {
		return errors.New("gateway state directory must be private and unlinked")
	}
	return nil
}

func privateStatePath(path string, info os.FileInfo) bool {
	if stateLink(info) {
		return false
	}
	name, err := stateName(path)
	if err != nil {
		return false
	}
	const readControl, readAttributes = 0x20000, 0x80
	h, err := syscall.CreateFile(name, readControl|readAttributes, syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE|syscall.FILE_SHARE_DELETE,
		nil, syscall.OPEN_EXISTING, syscall.FILE_FLAG_BACKUP_SEMANTICS|syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return false
	}
	defer syscall.CloseHandle(h)
	return privateStateHandle(h)
}

func privateStateHandle(handle syscall.Handle) bool {
	security, err := privateSecurity()
	if err != nil {
		return false
	}
	var data syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(handle, &data); err != nil || data.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return false
	}
	const fileObject, ownerAndDACL = 1, 1 | 4
	var owner *syscall.SID
	var acl *struct{ Revision, Size, Count, Reserved uint16 }
	var descriptor syscall.Handle
	code, _, _ := getSecurityInfo.Call(uintptr(handle), fileObject, ownerAndDACL, uintptr(unsafe.Pointer(&owner)), 0,
		uintptr(unsafe.Pointer(&acl)), 0, uintptr(unsafe.Pointer(&descriptor)))
	if code != 0 {
		return false
	}
	defer syscall.LocalFree(descriptor)
	trusted := func(sid *syscall.SID) bool {
		id, err := sid.String()
		return err == nil && (id == security.sid || id == "S-1-5-18" || id == "S-1-5-32-544")
	}
	if owner == nil || !trusted(owner) || acl == nil {
		return false
	}
	for i := uint16(0); i < acl.Count; i++ {
		// ACCESS_ALLOWED_ACE has an eight-byte header and mask before SidStart.
		var ace *struct {
			kind, flags byte
			size        uint16
			mask        uint32
			sid         syscall.SID
		}
		if ok, _, _ := getAce.Call(uintptr(unsafe.Pointer(acl)), uintptr(i), uintptr(unsafe.Pointer(&ace))); ok == 0 {
			return false
		}
		const allow, deny = 0, 1
		if ace.kind != deny && (ace.kind != allow || !trusted(&ace.sid)) {
			return false
		}
	}
	return true
}
