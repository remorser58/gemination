import { dlopen, ptr, read, toBuffer } from "bun:ffi";
import { mkdirSync } from "node:fs";
import { dirname, resolve, toNamespacedPath } from "node:path";

function loadPrivateAccess() {
  const kernel = dlopen("kernel32.dll", {
    CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "ptr"], returns: "u64" },
    GetFileAttributesW: { args: ["ptr"], returns: "u32" },
    GetLastError: { args: [], returns: "u32" },
    GetFileInformationByHandleEx: { args: ["u64", "u32", "ptr", "u32"], returns: "i32" },
    CloseHandle: { args: ["u64"], returns: "i32" },
    LocalFree: { args: ["u64"], returns: "u64" },
  }).symbols;
  const security = dlopen("advapi32.dll", {
    GetTokenInformation: { args: ["i64", "u32", "ptr", "u32", "ptr"], returns: "i32" },
    GetLengthSid: { args: ["u64"], returns: "u32" },
    InitializeAcl: { args: ["ptr", "u32", "u32"], returns: "i32" },
    AddAccessAllowedAceEx: { args: ["ptr", "u32", "u32", "u32", "u64"], returns: "i32" },
    GetSecurityInfo: { args: ["u64", "u32", "u32", "ptr", "ptr", "ptr", "ptr", "ptr"], returns: "u32" },
    SetSecurityInfo: { args: ["u64", "u32", "u32", "ptr", "ptr", "ptr", "ptr"], returns: "u32" },
    EqualSid: { args: ["u64", "u64"], returns: "i32" },
    IsWellKnownSid: { args: ["u64", "u32"], returns: "i32" },
  }).symbols;
  // TOKEN_USER starts with a pointer into the same buffer. A SID has at most 15 subauthorities.
  const token = new Uint8Array(16 + 8 + 15 * 4);
  if (!security.GetTokenInformation(-4n, 1, token, token.byteLength, new Uint32Array(1))) {
    throw new Error("Could not identify the current Windows account");
  }
  const user = read.u64(ptr(token));
  const acl = new Uint8Array(8 + 8 + security.GetLengthSid(user));
  const inheritFilesAndFolders = 3, fileAllAccess = 0x1f01ff, aclRevision = 2;
  if (!security.InitializeAcl(acl, acl.byteLength, aclRevision) ||
      !security.AddAccessAllowedAceEx(acl, aclRevision, inheritFilesAndFolders, fileAllAccess, user)) {
    throw new Error("Could not construct a private Windows access list");
  }
  return { kernel, security, token, acl };
}

let access: ReturnType<typeof loadPrivateAccess> | undefined;

export function protectWindowsPath(path: string, createDirectory = false): void {
  const { kernel, security, token, acl } = access ??= loadPrivateAccess();
  const absolute = resolve(path);
  const invalid = () => new Error("Cannot secure Windows state. Use a private, unlinked NTFS location: " + absolute);
  const wide = (name: string) => Buffer.from(toNamespacedPath(name) + "\0", "utf16le");
  const reparse = 0x400;
  for (let parent = dirname(absolute); ; parent = dirname(parent)) {
    const attributes = kernel.GetFileAttributesW(wide(parent));
    if (attributes === 0xffffffff && createDirectory) {
      const fileNotFound = 2, pathNotFound = 3;
      const error = kernel.GetLastError();
      if (error !== fileNotFound && error !== pathNotFound) throw invalid();
    } else if (attributes & reparse) throw invalid();
    if (parent === dirname(parent)) break;
  }
  // Even an empty subdirectory must never be created through a junction.
  if (createDirectory) mkdirSync(absolute, { recursive: true });
  // Open the entry itself and deny deletion while checking ownership and setting the DACL.
  const readControl = 0x20000, writeDacl = 0x40000, readAttributes = 0x80;
  const backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
  const handle = kernel.CreateFileW(wide(absolute), readControl | writeDacl | readAttributes, 3, null, 3, backupSemantics | openReparsePoint, null);
  if (handle === 0xffffffffffffffffn) throw invalid();
  try {
    const tag = new Uint32Array(2);
    if (!kernel.GetFileInformationByHandleEx(handle, 9, tag, tag.byteLength) || (tag[0] & reparse)) throw invalid();
    const owner = new BigUint64Array(1), dacl = new BigUint64Array(1), descriptor = new BigUint64Array(1);
    const fileObject = 1, ownerAndDacl = 5, protectedDacl = 0x80000004;
    if (security.GetSecurityInfo(handle, fileObject, ownerAndDacl, owner, null, dacl, null, descriptor)) throw invalid();
    try {
      // Elevated Windows sessions can create entries owned by Administrators.
      if (!owner[0] || (!security.EqualSid(owner[0], read.u64(ptr(token))) && !security.IsWellKnownSid(owner[0], 26))) throw invalid();
      if (dacl[0] && read.u16(dacl[0], 2) === acl.byteLength && toBuffer(dacl[0], 0, acl.byteLength).equals(acl)) return;
      if (security.SetSecurityInfo(handle, fileObject, protectedDacl, null, null, acl, null)) throw invalid();
    } finally {
      kernel.LocalFree(descriptor[0]);
    }
  } finally {
    kernel.CloseHandle(handle);
  }
}
