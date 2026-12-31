import { dlopen, ptr, read } from "bun:ffi";
import { dirname, resolve, toNamespacedPath } from "node:path";

const inheritFilesAndFolders = 3;

function loadPrivateAccess() {
  const kernel = dlopen("kernel32.dll", {
    CreateDirectoryW: { args: ["ptr", "ptr"], returns: "i32" },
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
    InitializeSecurityDescriptor: { args: ["ptr", "u32"], returns: "i32" },
    SetSecurityDescriptorDacl: { args: ["ptr", "i32", "ptr", "i32"], returns: "i32" },
    SetSecurityDescriptorControl: { args: ["ptr", "u16", "u16"], returns: "i32" },
    GetAce: { args: ["u64", "u32", "ptr"], returns: "i32" },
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
  const fileAllAccess = 0x1f01ff, aclRevision = 2;
  // Absolute SECURITY_DESCRIPTOR and SECURITY_ATTRIBUTES on 64-bit Windows.
  // Keep both buffers and the referenced ACL alive for CreateDirectoryW.
  const descriptor = new Uint8Array(40);
  const attributes = new BigUint64Array([24n, BigInt(ptr(descriptor)), 0n]);
  const protectedDacl = 0x1000;
  if (!security.InitializeAcl(acl, acl.byteLength, aclRevision) ||
      !security.AddAccessAllowedAceEx(acl, aclRevision, inheritFilesAndFolders, fileAllAccess, user) ||
      !security.InitializeSecurityDescriptor(descriptor, 1) ||
      !security.SetSecurityDescriptorDacl(descriptor, 1, acl, 0) ||
      !security.SetSecurityDescriptorControl(descriptor, protectedDacl, protectedDacl)) {
    throw new Error("Could not construct a private Windows access list");
  }

  function privateDirectoryAcl(dacl: bigint): boolean {
    if (!dacl) return false;
    const allow = 0, deny = 1, noPropagate = 4, system = 22, administrators = 26;
    const ace = new BigUint64Array(1);
    let inheritance = 0;
    for (let i = 0; i < read.u16(dacl, 4); i++) {
      if (!security.GetAce(dacl, i, ace)) return false;
      const kind = read.u8(ace[0]);
      if (kind === deny) continue;
      if (kind !== allow) return false;
      // ACCESS_ALLOWED_ACE stores the SID after its header and access mask.
      const sid = ace[0] + 8n;
      if (!security.EqualSid(sid, user) && !security.IsWellKnownSid(sid, system) &&
          !security.IsWellKnownSid(sid, administrators)) return false;
      const flags = read.u8(ace[0], 1);
      if (!(flags & noPropagate)) inheritance |= flags & inheritFilesAndFolders;
    }
    return inheritance === inheritFilesAndFolders;
  }
  return { kernel, security, token, acl, descriptor, attributes, privateDirectoryAcl };
}

let access: ReturnType<typeof loadPrivateAccess> | undefined;

export function protectWindowsPath(path: string, createDirectory = false): void {
  const { kernel, security, token, acl, attributes, privateDirectoryAcl } = access ??= loadPrivateAccess();
  const absolute = resolve(path);
  const invalid = () => new Error("Cannot secure Windows state. Use a private, unlinked NTFS location: " + absolute);
  const wide = (name: string) => Buffer.from(toNamespacedPath(name) + "\0", "utf16le");
  const reparse = 0x400, directory = 0x10;
  const missing: string[] = [];
  for (let parent = createDirectory ? absolute : dirname(absolute); ; parent = dirname(parent)) {
    const flags = kernel.GetFileAttributesW(wide(parent));
    if (flags === 0xffffffff && createDirectory) {
      const fileNotFound = 2, pathNotFound = 3;
      const error = kernel.GetLastError();
      if (error !== fileNotFound && error !== pathNotFound) throw invalid();
      missing.push(parent);
    } else if ((flags & reparse) || !(flags & directory)) throw invalid();
    if (parent === dirname(parent)) break;
  }
  // A profile's shared state can resolve to an existing ancestor. Only supply
  // the protected DACL at creation, never replace an existing directory's ACL.
  for (const dir of missing.reverse()) {
    if (!kernel.CreateDirectoryW(wide(dir), attributes)) {
      const alreadyExists = 183;
      if (kernel.GetLastError() !== alreadyExists) throw invalid();
      const flags = kernel.GetFileAttributesW(wide(dir));
      if ((flags & reparse) || !(flags & directory)) throw invalid();
    }
  }
  // Only explicitly staged entries (a temporary file or directory) need WRITE_DAC.
  const readControl = 0x20000, writeDacl = 0x40000, readAttributes = 0x80;
  const backupSemantics = 0x02000000, openReparsePoint = 0x00200000;
  const rights = readControl | readAttributes | (createDirectory ? 0 : writeDacl);
  const handle = kernel.CreateFileW(wide(absolute), rights, 3, null, 3, backupSemantics | openReparsePoint, null);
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
      if (createDirectory) {
        if (!(tag[0] & directory) || !privateDirectoryAcl(dacl[0])) throw invalid();
      } else if (security.SetSecurityInfo(handle, fileObject, protectedDacl, null, null, acl, null)) throw invalid();
    } finally {
      kernel.LocalFree(descriptor[0]);
    }
  } finally {
    kernel.CloseHandle(handle);
  }
}
