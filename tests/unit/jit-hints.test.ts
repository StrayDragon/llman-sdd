import { describe, expect, test } from 'bun:test';

import {
  formatCliHint,
  hintForChangeNew,
  hintForChangeStart,
  hintForStudioDiagnostic,
  hintForValidateCheckPass,
  hintForValidationIssue,
  shouldEmitCliHint,
} from '@llman-sdd/core';

describe('JIT contextual hints (cli r203)', () => {
  test('shouldEmitCliHint blocks json and compact-json, allows human and toon', () => {
    expect(shouldEmitCliHint('json')).toBe(false);
    expect(shouldEmitCliHint('compact-json')).toBe(false);
    expect(shouldEmitCliHint('human')).toBe(true);
    expect(shouldEmitCliHint('toon')).toBe(true);
  });

  test('change new and change start produce actionable single-line next hints', () => {
    const newHint = formatCliHint(hintForChangeNew('demo-feat'));
    expect(newHint).toStartWith('next: ');
    expect(newHint).toContain('llman-sdd change start demo-feat');
    expect(newHint).not.toContain('\n');

    const startHint = formatCliHint(hintForChangeStart('demo-feat'));
    expect(startHint).toStartWith('next: ');
    expect(startHint).toContain('llman-sdd validate demo-feat --check --strict');
    expect(startHint).not.toContain('\n');
  });

  test('validate --check pass hint surfaces review skill and handoff_mode', () => {
    const defaultHint = formatCliHint(hintForValidateCheckPass());
    expect(defaultHint).toContain('llman-sdd-review');
    expect(defaultHint).toContain('ask');

    const fileHint = formatCliHint(hintForValidateCheckPass('file'));
    expect(fileHint).toContain('file');
  });

  test('studio diagnostic and validation issue hints match known codes and return null otherwise', () => {
    expect(hintForStudioDiagnostic('N6')?.kind).toBe('fix');
    expect(hintForStudioDiagnostic('F3')?.text).toContain('@flow');
    expect(hintForStudioDiagnostic('UNKNOWN_CODE')).toBeNull();

    expect(hintForValidationIssue('missing # purpose: header')?.kind).toBe('fix');
    expect(hintForValidationIssue('Change must have a Why section')?.kind).toBe('fix');
    expect(hintForValidationIssue('2 unchecked tasks remain')?.kind).toBe('fix');
    expect(hintForValidationIssue('some unrelated error')).toBeNull();
  });
});
