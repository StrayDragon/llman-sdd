import { describe, expect, test } from 'bun:test';

import { formatConnectUrl } from '../../../apps/cli/src/studio-server/hub.ts';

describe('studio Hub entry URL formatting (r226)', () => {
  test('maps wildcard bind hosts to loopback and preserves explicit hosts', () => {
    expect(formatConnectUrl('0.0.0.0', 4710)).toBe('http://127.0.0.1:4710');
    expect(formatConnectUrl('::', 4710)).toBe('http://[::1]:4710');
    expect(formatConnectUrl('[::]', 4710)).toBe('http://[::1]:4710');
    expect(formatConnectUrl('::1', 4710)).toBe('http://[::1]:4710');
    expect(formatConnectUrl('localhost', 4710)).toBe('http://localhost:4710');
    expect(formatConnectUrl('192.168.1.8', 4710)).toBe('http://192.168.1.8:4710');
  });
});
