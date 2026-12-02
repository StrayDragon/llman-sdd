// Cross-platform OS lock driver, 9-state diagnosis and runtime assembly (r161/r189).
// Every native command goes through a mock CommandRunner: no test here calls real
// sudo, chattr, chflags or icacls.
import { describe, expect, test } from 'bun:test';

import {
  RECOVERY_ACTIONS,
  THEOREM_STATE_CODES,
  diagnoseTheoremWorkspace,
  isUnhealthy,
  type DiagnoseInput,
} from '../../apps/cli/src/theorems/diagnose.ts';
import {
  applyStrongLock,
  applyWeakFallbackLock,
  inspectLock,
  nativeCommands,
  parseDarwinFlags,
  parseLinuxImmutable,
  parseWindowsAcl,
  parseWindowsAclOutput,
  parseWindowsAttribReadOnly,
  parseWindowsSid,
  probeLockCapability,
  removeStrongLock,
  runCommandLine,
  tokenizeCommand,
  type CommandResult,
  type CommandRunner,
} from '../../apps/cli/src/theorems/os-lock.ts';

// Record every command and answer with a scripted result.
function mockRunner(answers: (command: string, args: readonly string[]) => CommandResult) {
  const calls: Array<{ command: string; args: readonly string[] }> = [];
  const run: CommandRunner = (command, args) => {
    calls.push({ command, args });
    return answers(command, args);
  };
  return { calls, run };
}

const ok = (stdout = ''): CommandResult => ({ status: 0, stdout, stderr: '' });

describe('native command construction per platform (r161)', () => {
  test('linux locks with chattr +i and inspects with positional lsattr', () => {
    const commands = nativeCommands('linux', ['llmanspec/theorems/a.yaml']);
    expect(commands.lock).toEqual(["sudo chattr +i -- 'llmanspec/theorems/a.yaml'"]);
    expect(commands.unlock[0]).toContain('chattr -i');
    expect(commands.inspect[0]).toContain('lsattr -d');
  });

  test('darwin uses chflags schg and stat -f for inspection', () => {
    const commands = nativeCommands('darwin', ['llmanspec/theorems/a.yaml']);
    expect(commands.lock[0]).toContain('chflags schg');
    expect(commands.unlock[0]).toContain('chflags noschg');
    expect(commands.inspect[0]).toContain("stat -f '%Sf'");
  });

  test('windows sets the SYSTEM owner and denies write and delete to the user SID', () => {
    const commands = nativeCommands('win32', ['llmanspec/theorems/a.yaml'], 'S-1-5-21-1-2-3');
    expect(commands.lock).toHaveLength(2);
    expect(commands.lock[0]).toContain('/setowner');
    expect(commands.lock[0]).toContain('*S-1-5-18');
    expect(commands.lock[1]).toContain('/deny');
    expect(commands.lock[1]).toContain('(W,D,WDAC,WO)');
    expect(commands.lock[1]).toContain('*S-1-5-21-1-2-3');
  });

  test('windows unlock takes ownership back before restoring the SID owner', () => {
    const commands = nativeCommands('win32', ['llmanspec/theorems/a.yaml'], 'S-1-5-21-1-2-3');
    expect(commands.unlock).toHaveLength(3);
    expect(commands.unlock[0]).toContain('takeown /F');
    expect(commands.unlock[1]).toContain('/remove:d');
    expect(commands.unlock[2]).toContain('/setowner');
    expect(commands.unlock[2]).toContain('*S-1-5-21-1-2-3');
  });

  test('windows inspection goes through Get-Acl, never the localized icacls table', () => {
    const commands = nativeCommands('win32', ['llmanspec/theorems/a.yaml'], 'S-1-5-21-1-2-3');
    expect(commands.inspect).toHaveLength(1);
    expect(commands.inspect[0]).toContain('Get-Acl');
    expect(commands.inspect[0]).not.toContain('icacls');
  });
});

describe('platform evidence parsing (r161)', () => {
  test('linux immutable flag is read positionally, not by column offset', () => {
    expect(parseLinuxImmutable('----i---------e---- llmanspec/theorems/a.yaml')).toBe(true);
    expect(parseLinuxImmutable('--------------e---- llmanspec/theorems/a.yaml')).toBe(false);
  });

  test('darwin schg is strong while uchg is only weak', () => {
    expect(parseDarwinFlags('schg,uchg')).toBe('strong');
    expect(parseDarwinFlags('uchg,nodump')).toBe('weak');
    expect(parseDarwinFlags('')).toBe('none');
  });

  test('windows SID is extracted from a localized whoami csv line', () => {
    const csv = '"DESKTOP-1\\alice","S-1-5-21-111-222-333-1001"';
    expect(parseWindowsSid(csv)).toBe('S-1-5-21-111-222-333-1001');
    expect(parseWindowsSid('no sid here')).toBe('');
  });

  test('windows ACL is read from structured Get-Acl output, not localized text', () => {
    const sid = 'S-1-5-21-111-222-333-1001';
    // Get-Acl output after SID translation: identity is a SID, owner is a name.
    const structured = [
      'OWNER=NT AUTHORITY\\SYSTEM',
      'ACE=Deny|' + sid + '|Write, Delete',
      'ACE=Allow|S-1-5-32-544|FullControl',
    ].join('\n');
    expect(parseWindowsAcl(structured, sid)).toBe(true);
    // A localized icacls table carries no OWNER=/ACE= lines and must not match.
    expect(parseWindowsAcl('a.yaml DESKTOP\\alice:(DENY)(W,D)', sid)).toBe(false);
    // SYSTEM ownership is part of the lock: a user-owned deny alone is not strong.
    expect(
      parseWindowsAcl(
        ['OWNER=DESKTOP-1\\alice', 'ACE=Deny|' + sid + '|Write, Delete'].join('\n'),
        sid,
      ),
    ).toBe(false);
    // A deny that does not cover Delete is not our lock either.
    expect(
      parseWindowsAcl(['OWNER=NT AUTHORITY\\SYSTEM', 'ACE=Deny|' + sid + '|Write'].join('\n'), sid),
    ).toBe(false);
  });

  test('windows attrib R marks the explicit read-only fallback', () => {
    expect(parseWindowsAttribReadOnly('A    R       llmanspec\\theorems\\a.yaml')).toBe(true);
    expect(parseWindowsAttribReadOnly('A            llmanspec\\theorems\\a.yaml')).toBe(false);
  });
});

describe('lock capability probe (r189 S8)', () => {
  test('a supported platform reports its mechanism', () => {
    const { run } = mockRunner(() => ok('/usr/bin/chattr'));
    const capability = probeLockCapability('linux', run);
    expect(capability.supported).toBe(true);
    expect(capability.mechanism).toBe('chattr +i');
  });

  test('a missing tool degrades to unsupported instead of pretending', () => {
    const { run } = mockRunner(() => ({
      status: 127,
      stdout: '',
      stderr: 'spawnSync chattr ENOENT: not found',
    }));
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      const capability = probeLockCapability(platform, run);
      expect(capability.supported).toBe(false);
      expect(capability.reason).toBeString();
    }
  });

  test('linux reports S8 when lsattr answers with an ioctl/support error', () => {
    const { run, calls } = mockRunner((command) => {
      if (command === 'chattr') return ok('');
      return {
        status: 1,
        stdout: '',
        stderr: 'lsattr: Inappropriate ioctl for device While reading flags on /tmp/theorems',
      };
    });
    const capability = probeLockCapability('linux', run, '/tmp/theorems');
    expect(capability.supported).toBe(false);
    expect(capability.reason).toContain('filesystem does not support immutable flags');
    // The probe must actually ask lsattr about the target directory.
    const lsattr = calls.find((call) => call.command === 'lsattr');
    expect(lsattr?.args).toEqual(['-d', '--', '/tmp/theorems']);
  });

  test('linux accepts a directory whose flags are readable', () => {
    const { run } = mockRunner((command) =>
      command === 'chattr' ? ok('') : ok('--------------e---- /tmp/theorems'),
    );
    expect(probeLockCapability('linux', run, '/tmp/theorems').supported).toBe(true);
  });
});

describe('lock application and inspection', () => {
  test('a successful lock reports strong and echoes the exact command', () => {
    const { run, calls } = mockRunner(() => ok());
    const outcome = applyStrongLock(['a.yaml'], { platform: 'linux', run });
    expect(outcome.ok).toBe(true);
    expect(outcome.strength).toBe('strong');
    expect(calls[0]!.command).toBe('sudo');
    expect(calls[0]!.args[0]).toBe('chattr');
  });

  test('a failing lock surfaces the native error and claims nothing', () => {
    const { run } = mockRunner(() => ({
      status: 1,
      stdout: '',
      stderr: 'Operation not permitted',
    }));
    const outcome = applyStrongLock(['a.yaml'], { platform: 'linux', run });
    expect(outcome.ok).toBe(false);
    expect(outcome.detail).toContain('Operation not permitted');
  });

  test('unlocking an empty set is a no-op success', () => {
    const { run, calls } = mockRunner(() => ok());
    expect(removeStrongLock([], { platform: 'linux', run }).ok).toBe(true);
    expect(calls).toHaveLength(0);
  });

  test('inspectLock maps each platform evidence channel to a strength', () => {
    const linux = mockRunner(() => ok('----i---------e---- a.yaml'));
    expect(inspectLock('a.yaml', { platform: 'linux', run: linux.run })).toBe('strong');

    const darwin = mockRunner(() => ok('uchg'));
    expect(inspectLock('a.yaml', { platform: 'darwin', run: darwin.run })).toBe('weak');

    const failing = mockRunner(() => ({ status: 1, stdout: '', stderr: 'boom' }));
    expect(inspectLock('a.yaml', { platform: 'linux', run: failing.run })).toBe('none');
  });

  test('the read-only fallback is recognized as weak on linux and darwin', () => {
    // No immutable flag, but every write bit is gone: the explicit fallback.
    const linux = mockRunner(() => ok('--------------e---- a.yaml'));
    expect(
      inspectLock('a.yaml', { platform: 'linux', run: linux.run, modeOf: () => 0o100444 }),
    ).toBe('weak');
    // Still writable by the owner: genuinely unlocked.
    expect(
      inspectLock('a.yaml', { platform: 'linux', run: linux.run, modeOf: () => 0o100644 }),
    ).toBe('none');
    // Without a mode reader only strong evidence counts.
    expect(inspectLock('a.yaml', { platform: 'linux', run: linux.run })).toBe('none');
    const darwin = mockRunner(() => ok(''));
    expect(
      inspectLock('a.yaml', { platform: 'darwin', run: darwin.run, modeOf: () => 0o100444 }),
    ).toBe('weak');
  });

  test('windows weak fallback is read from attrib R', () => {
    const { run } = mockRunner((command) => {
      if (command === 'attrib') return ok('A    R       a.yaml');
      return ok('');
    });
    expect(inspectLock('a.yaml', { platform: 'win32', run, sid: 'S-1-5-21-1' })).toBe('weak');
  });

  test('the weak fallback is always labelled weak, never strong', () => {
    const { run } = mockRunner(() => ok());
    const outcome = applyWeakFallbackLock(['a.yaml'], { platform: 'linux', run });
    expect(outcome.ok).toBe(true);
    expect(outcome.strength).toBe('weak');
    expect(outcome.detail).toContain('0444');
  });
});

describe('command tokenizer (no shell)', () => {
  test('quoted arguments survive and no shell is invoked', () => {
    expect(tokenizeCommand("sudo chattr +i -- 'a b.yaml'")).toEqual([
      'sudo',
      'chattr',
      '+i',
      '--',
      'a b.yaml',
    ]);
    const { run, calls } = mockRunner(() => ok());
    runCommandLine(run, "stat -f '%Sf' -- x.yaml");
    expect(calls[0]).toEqual({ command: 'stat', args: ['-f', '%Sf', '--', 'x.yaml'] });
  });
});

// Diagnosis fixture: a healthy single strong-locked theorem.
const healthyTheorem = {
  id: 'a',
  title: 'A',
  statement: 's',
  rationale: 'r',
  severity: 'hard' as const,
  status: 'active' as const,
  tags: [] as string[],
  filePath: 'llmanspec/theorems/a.yaml',
};

function diagnoseInput(overrides: Partial<DiagnoseInput> = {}): DiagnoseInput {
  return {
    directoryExists: true,
    validation: { ok: true, theorems: [healthyTheorem], issues: [], legacyFiles: [] },
    legacyFiles: [],
    files: [{ filePath: 'llmanspec/theorems/a.yaml', strength: 'strong', untracked: false }],
    capabilitySupported: true,
    ...overrides,
  };
}

describe('9-state diagnosis (r189)', () => {
  test('every state code has a deterministic recovery action', () => {
    expect(THEOREM_STATE_CODES).toHaveLength(9);
    for (const code of THEOREM_STATE_CODES) {
      expect(RECOVERY_ACTIONS[code].length).toBeGreaterThan(0);
    }
  });

  test('S0 and S1 are the backward-compatible and empty states', () => {
    expect(diagnoseTheoremWorkspace(diagnoseInput({ directoryExists: false })).code).toBe(
      'S0_ABSENT',
    );
    const empty = diagnoseInput({
      validation: { ok: true, theorems: [], issues: [], legacyFiles: [] },
      files: [],
    });
    expect(diagnoseTheoremWorkspace(empty).code).toBe('S1_EMPTY');
  });

  test('legacy leftovers win over every other signal', () => {
    const legacy = diagnoseInput({
      legacyFiles: ['llmanspec/theorems/.theorems.lock.json'],
      capabilitySupported: false,
    });
    const diagnosis = diagnoseTheoremWorkspace(legacy);
    expect(diagnosis.code).toBe('S7_LEGACY_CONFLICT');
    expect(diagnosis.culprits).toEqual(['llmanspec/theorems/.theorems.lock.json']);
    expect(diagnosis.recovery).toContain('theorem migrate');
  });

  test('schema problems are S6 and block even under a strong lock', () => {
    const broken = diagnoseInput({
      validation: {
        ok: false,
        theorems: [],
        issues: [{ code: 'schema', filePath: 'llmanspec/theorems/a.yaml', message: 'bad' }],
        legacyFiles: [],
      },
    });
    expect(diagnoseTheoremWorkspace(broken).code).toBe('S6_SCHEMA_INVALID');
  });

  test('an unsupported filesystem with no lock at all is S8', () => {
    const unsupported = diagnoseInput({
      capabilitySupported: false,
      files: [{ filePath: 'llmanspec/theorems/a.yaml', strength: 'none', untracked: false }],
    });
    expect(diagnoseTheoremWorkspace(unsupported).code).toBe('S8_UNSUPPORTED_FS');
  });

  test('an explicit read-only fallback on an unsupported filesystem is S3, not S8', () => {
    const fallback = diagnoseInput({
      capabilitySupported: false,
      files: [{ filePath: 'llmanspec/theorems/a.yaml', strength: 'weak', untracked: false }],
    });
    expect(diagnoseTheoremWorkspace(fallback).code).toBe('S3_LOCKED_WEAK');
  });

  test('untracked wild files or mixed strengths are S5', () => {
    const wild = diagnoseInput({
      files: [{ filePath: 'llmanspec/theorems/a.yaml', strength: 'strong', untracked: true }],
    });
    const wildDiagnosis = diagnoseTheoremWorkspace(wild);
    expect(wildDiagnosis.code).toBe('S5_SPLIT_BRAIN');
    expect(wildDiagnosis.culprits).toContain('llmanspec/theorems/a.yaml');

    const mixed = diagnoseInput({
      files: [
        { filePath: 'llmanspec/theorems/a.yaml', strength: 'strong', untracked: false },
        { filePath: 'llmanspec/theorems/b.yaml', strength: 'none', untracked: false },
      ],
    });
    expect(diagnoseTheoremWorkspace(mixed).code).toBe('S5_SPLIT_BRAIN');
  });

  test('healthy strong and explicit weak and unlocked states are distinguished', () => {
    expect(diagnoseTheoremWorkspace(diagnoseInput()).code).toBe('S2_LOCKED_STRONG');
    const weak = diagnoseInput({
      files: [{ filePath: 'llmanspec/theorems/a.yaml', strength: 'weak', untracked: false }],
    });
    expect(diagnoseTheoremWorkspace(weak).code).toBe('S3_LOCKED_WEAK');
    const unlocked = diagnoseInput({
      files: [{ filePath: 'llmanspec/theorems/a.yaml', strength: 'none', untracked: false }],
    });
    expect(diagnoseTheoremWorkspace(unlocked).code).toBe('S4_UNLOCKED');
  });

  test('doctor treats S4-S8 as unhealthy and S0-S3 as healthy', () => {
    const unhealthy = new Set([
      'S4_UNLOCKED',
      'S5_SPLIT_BRAIN',
      'S6_SCHEMA_INVALID',
      'S7_LEGACY_CONFLICT',
      'S8_UNSUPPORTED_FS',
    ]);
    for (const code of THEOREM_STATE_CODES) {
      expect(isUnhealthy(code)).toBe(unhealthy.has(code));
    }
  });
});
