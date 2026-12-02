// Cross-platform native OS lock driver for theorem .yaml files (validation r161/r189).
//
// Only .yaml files are locked; the directory stays untouched so routine git pull,
// new-file creation and worktree coordination keep working. Every external command
// goes through the injected CommandRunner port, so tests never call real sudo,
// chattr, chflags or icacls.
//
// Platform semantics:
// - linux:  chattr +i / lsattr -d (attribute string must contain 'i')
// - darwin: chflags schg / stat -f '%Sf' (schg = strong, uchg = weak only)
// - win32:  icacls owner SYSTEM + deny write+delete to the current user SID,
//           inspected through Get-Acl so localized icacls text cannot mislead.
import type { TheoremLockStrength } from '@llman-sdd/core';

export type TheoremPlatform = 'linux' | 'darwin' | 'win32';

export interface CommandResult {
  status: number;
  stdout: string;
  stderr: string;
}

// The single side-effect seam: every native command goes through this port.
export type CommandRunner = (command: string, args: readonly string[]) => CommandResult;

export interface LockCapability {
  // False means S8_UNSUPPORTED_FS: refuse rather than pretend.
  supported: boolean;
  platform: TheoremPlatform;
  // Human-readable mechanism label, e.g. 'chattr +i'.
  mechanism: string;
  // Why it is unsupported (only when supported is false).
  reason?: string;
}

// Ordered native command lines. Windows needs several steps (ownership, then the
// deny ACE), so a single string could not express the real recipe. Callers join
// the lines with ' && ' for display only.
export interface NativeLockCommands {
  lock: readonly string[];
  unlock: readonly string[];
  inspect: readonly string[];
}

// Display form of an ordered command list (copy-pasteable in a POSIX shell).
export function joinCommands(commands: readonly string[]): string {
  return commands.join(' && ');
}

// Attribute/flag parsing is deliberately positional-safe: Linux reads the first
// whitespace-separated field of `lsattr -d`, never a fixed column offset.
export function parseLinuxImmutable(lsattrOutput: string): boolean {
  const first = lsattrOutput.trim().split(/\s+/u)[0] ?? '';
  return first.includes('i');
}

// macOS `stat -f '%Sf'` prints a comma-separated flag list.
export function parseDarwinFlags(statOutput: string): TheoremLockStrength {
  const flags = statOutput
    .trim()
    .split(',')
    .map((flag) => flag.trim());
  if (flags.includes('schg')) return 'strong';
  // uchg is user-level: same-user processes can clear it, so it is never strong.
  if (flags.includes('uchg')) return 'weak';
  return 'none';
}

// Parse the current user SID out of `whoami /user /fo csv /nh` (locale-proof).
export function parseWindowsSid(whoamiOutput: string): string {
  const match = /(S-1-(?:\d+-)+\d+)/u.exec(whoamiOutput);
  return match?.[1] ?? '';
}

// The win32 inspection script. Get-Acl returns typed objects, so the fields come
// back as .NET enum text ('Deny', 'Write, Delete') that no translation layer
// rewrites; a localized icacls table cannot be parsed reliably at all.
// IdentityReference prints the localized account name, so each ACE is translated
// back to its SID: the SID is stable across languages and account renames.
export const WINDOWS_ACL_SCRIPT =
  'Get-Acl -LiteralPath "FILE" | ForEach-Object { "OWNER=" + $_.Owner; ' +
  '$_.Access | ForEach-Object { "ACE=" + $_.AccessControlType + "|" + ' +
  '$_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value + "|" + ' +
  '$_.FileSystemRights } }';

export function windowsAclCommand(file: string): string {
  const script = WINDOWS_ACL_SCRIPT.replace('FILE', file);
  return "powershell -NoProfile -NonInteractive -Command '" + script + "'";
}

// The S-1-5-18 well-known SID and the names Windows may print for it instead.
const SYSTEM_SID = 'S-1-5-18';

function isSystemOwner(owner: string): boolean {
  const upper = owner.toUpperCase();
  return upper.includes(SYSTEM_SID) || upper.endsWith('SYSTEM');
}

export interface WindowsAce {
  type: string;
  identity: string;
  rights: string;
}

export interface WindowsAcl {
  owner: string;
  aces: WindowsAce[];
}

// Parse the OWNER=/ACE= lines emitted by windowsAclCommand.
export function parseWindowsAclOutput(output: string): WindowsAcl {
  const acl: WindowsAcl = { owner: '', aces: [] };
  for (const raw of output.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('OWNER=')) {
      acl.owner = line.slice('OWNER='.length).trim();
      continue;
    }
    if (!line.startsWith('ACE=')) continue;
    const parts = line.slice('ACE='.length).split('|');
    acl.aces.push({
      type: (parts[0] ?? '').trim(),
      identity: (parts[1] ?? '').trim(),
      rights: (parts[2] ?? '').trim(),
    });
  }
  return acl;
}

// Our strong lock is present when SYSTEM owns the file and the current user SID
// carries an explicit Deny covering both Write and Delete.
export function parseWindowsAcl(aclOutput: string, sid: string): boolean {
  const acl = parseWindowsAclOutput(aclOutput);
  if (!isSystemOwner(acl.owner)) return false;
  return acl.aces.some(
    (ace) =>
      ace.type.toLowerCase() === 'deny' &&
      (sid === '' || ace.identity.includes(sid)) &&
      /write/iu.test(ace.rights) &&
      /delete/iu.test(ace.rights),
  );
}

// `attrib <file>` prints flag columns before the path; R is the read-only bit
// that our explicit weak fallback sets. Only the flag area is inspected.
export function parseWindowsAttribReadOnly(attribOutput: string): boolean {
  for (const raw of attribOutput.split('\n')) {
    if (raw.trim() === '') continue;
    const flags = raw.slice(0, 12);
    if (/\bR\b/u.test(flags)) return true;
  }
  return false;
}

// Build the exact native commands for a platform. Used both to execute and to
// print (`--print-commands`), so the printed recipe is never a stale copy.
export function nativeCommands(
  platform: TheoremPlatform,
  files: readonly string[],
  sid = '',
): NativeLockCommands {
  const quoted = files.map((file) => "'" + file + "'").join(' ');
  if (platform === 'darwin') {
    return {
      lock: ['sudo chflags schg -- ' + quoted],
      unlock: ['sudo chflags noschg -- ' + quoted],
      inspect: ["stat -f '%Sf' -- " + quoted],
    };
  }
  if (platform === 'win32') {
    const sidExpr = sid === '' ? '*S-1-5-21-*' : '*' + sid;
    return {
      lock: [
        'icacls ' + quoted + ' /setowner "*' + SYSTEM_SID + '"',
        'icacls ' + quoted + ' /deny "' + sidExpr + '":(W,D,WDAC,WO)',
      ],
      // takeown is the documented way back from a SYSTEM-owned file; the deny
      // ACE must be removed before the user can own it again.
      unlock: [
        'takeown /F ' + quoted,
        'icacls ' + quoted + ' /remove:d "' + sidExpr + '"',
        'icacls ' + quoted + ' /setowner "' + sidExpr + '"',
      ],
      inspect: files.map((file) => windowsAclCommand(file)),
    };
  }
  return {
    lock: ['sudo chattr +i -- ' + quoted],
    unlock: ['sudo chattr -i -- ' + quoted],
    inspect: ['lsattr -d -- ' + quoted],
  };
}

// Probe tool presence through the tool itself with a harmless invocation.
// `chattr --version` exits non-zero on util-linux (it is not a real flag), so the
// probe asks for the tool's own usage output, which succeeds whenever the binary
// exists regardless of filesystem capabilities.
function toolAvailable(run: CommandRunner, tool: string): boolean {
  const probe = run(tool, []);
  // A missing binary cannot be spawned at all: the runner reports a non-zero
  // status with the OS 'not found' text and no usage banner.
  const missing = /not found|no such file|cannot find/iu.test(probe.stderr);
  return !missing;
}

// lsattr reports the real filesystem limit: tmpfs, WSL1 and vfat answer with an
// ioctl/support error instead of flags. That is S8, not a silent lock failure.
const UNSUPPORTED_FS_RE = /inappropriate ioctl|operation not supported|not supported/iu;

// Capability probe: decides between S2 (strong), S3 (explicit weak fallback) and
// S8 (unsupported). Never claims a lock the platform cannot actually enforce.
export function probeLockCapability(
  platform: TheoremPlatform,
  run: CommandRunner,
  directory?: string,
): LockCapability {
  if (platform === 'linux') {
    if (!toolAvailable(run, 'chattr')) {
      return {
        supported: false,
        platform,
        mechanism: 'chattr +i',
        reason: 'chattr is not installed on this machine',
      };
    }
    if (directory !== undefined) {
      const probe = run('lsattr', ['-d', '--', directory]);
      if (UNSUPPORTED_FS_RE.test(probe.stderr)) {
        return {
          supported: false,
          platform,
          mechanism: 'chattr +i',
          reason: 'filesystem does not support immutable flags (' + probe.stderr.trim() + ')',
        };
      }
    }
    return { supported: true, platform, mechanism: 'chattr +i' };
  }
  if (platform === 'darwin') {
    if (!toolAvailable(run, 'chflags')) {
      return {
        supported: false,
        platform,
        mechanism: 'chflags schg',
        reason: 'chflags is not installed on this machine',
      };
    }
    return { supported: true, platform, mechanism: 'chflags schg' };
  }
  if (!toolAvailable(run, 'icacls')) {
    return {
      supported: false,
      platform,
      mechanism: 'icacls deny',
      reason: 'icacls is not installed on this machine',
    };
  }
  return { supported: true, platform, mechanism: 'icacls deny' };
}

export interface LockOptions {
  platform: TheoremPlatform;
  run: CommandRunner;
  sid?: string;
  // File mode reader (the CLI passes a statSync wrapper) used to recognize the
  // explicit read-only fallback as weak instead of unlocked.
  modeOf?: (file: string) => number | null;
}

export interface LockOutcome {
  ok: boolean;
  strength: TheoremLockStrength;
  // Message when ok is false, otherwise the mechanism label.
  detail: string;
}

// Apply every step of the platform's strong lock; the first failure aborts.
export function applyStrongLock(files: readonly string[], options: LockOptions): LockOutcome {
  if (files.length === 0) return { ok: true, strength: 'none', detail: 'no files to lock' };
  const commands = nativeCommands(options.platform, files, options.sid);
  for (const line of commands.lock) {
    const result = runCommandLine(options.run, line);
    if (result.status !== 0) {
      return { ok: false, strength: 'none', detail: result.stderr.trim() || 'lock command failed' };
    }
  }
  return { ok: true, strength: 'strong', detail: joinCommands(commands.lock) };
}

// Remove the platform's strong lock from each file (reverse order).
export function removeStrongLock(files: readonly string[], options: LockOptions): LockOutcome {
  if (files.length === 0) return { ok: true, strength: 'none', detail: 'no files to unlock' };
  const commands = nativeCommands(options.platform, files, options.sid);
  for (const line of commands.unlock) {
    const result = runCommandLine(options.run, line);
    if (result.status !== 0) {
      return {
        ok: false,
        strength: 'strong',
        detail: result.stderr.trim() || 'unlock command failed',
      };
    }
  }
  return { ok: true, strength: 'none', detail: joinCommands(commands.unlock) };
}

// A file whose write bits are all gone is the explicit read-only fallback.
function isReadOnlyMode(options: LockOptions, file: string): boolean {
  if (options.modeOf === undefined) return false;
  const mode = options.modeOf(file);
  return mode !== null && (mode & 0o222) === 0;
}

// Inspect one file's lock strength, using the platform's own evidence channel.
// Strong evidence is checked first; the read-only fallback is reported as weak
// so `theorem status` can say S3 instead of S4 after `--fallback-readonly`.
export function inspectLock(file: string, options: LockOptions): TheoremLockStrength {
  const commands = nativeCommands(options.platform, [file], options.sid);
  const line = commands.inspect[0] ?? '';
  const result =
    line === '' ? { status: 1, stdout: '', stderr: '' } : runCommandLine(options.run, line);
  if (options.platform === 'linux') {
    if (result.status === 0 && parseLinuxImmutable(result.stdout)) return 'strong';
    return isReadOnlyMode(options, file) ? 'weak' : 'none';
  }
  if (options.platform === 'darwin') {
    const flags = result.status === 0 ? parseDarwinFlags(result.stdout) : 'none';
    if (flags !== 'none') return flags;
    return isReadOnlyMode(options, file) ? 'weak' : 'none';
  }
  if (result.status === 0 && parseWindowsAcl(result.stdout, options.sid ?? '')) return 'strong';
  const attrib = options.run('attrib', [file]);
  if (attrib.status === 0 && parseWindowsAttribReadOnly(attrib.stdout)) return 'weak';
  return 'none';
}

// Weak fallback (explicit only): chmod 0444 / attrib +R. Always reported as weak.
export function applyWeakFallbackLock(
  files: readonly string[],
  options: Pick<LockOptions, 'platform' | 'run'>,
): LockOutcome {
  if (files.length === 0) return { ok: true, strength: 'none', detail: 'no files to lock' };
  const windows = options.platform === 'win32';
  const cmd = windows ? 'attrib' : 'chmod';
  const args = windows ? ['+R', ...files] : ['0444', ...files];
  const result = options.run(cmd, args);
  if (result.status !== 0) {
    return { ok: false, strength: 'none', detail: result.stderr.trim() || 'fallback lock failed' };
  }
  return { ok: true, strength: 'weak', detail: cmd + ' ' + args.join(' ') };
}

// Split a native command line into argv without a shell (dual-runtime safe).
export function runCommandLine(run: CommandRunner, line: string): CommandResult {
  const tokens = tokenizeCommand(line);
  const command = tokens[0];
  if (command === undefined) return { status: 1, stdout: '', stderr: 'empty command' };
  return run(command, tokens.slice(1));
}

// Minimal POSIX-ish tokenizer: whitespace splits, quote pairs group verbatim.
export function tokenizeCommand(line: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const char of line) {
    if (quote !== null) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (/\s/u.test(char)) {
      if (current !== '') {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += char;
  }
  if (current !== '') tokens.push(current);
  return tokens;
}
