import { statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { chromiumEnv } from './pdf-renderer.js';

describe('chromiumEnv', () => {
  it('points every folder Chromium writes to into the temp directory', () => {
    const env = chromiumEnv({ PATH: '/usr/bin', HOME: '/home/node' });
    expect(env['PATH']).toBe('/usr/bin');
    for (const key of ['HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME']) {
      expect(env[key]?.startsWith(tmpdir())).toBe(true);
    }
    expect(statSync(env['HOME']!).isDirectory()).toBe(true);
  });
});
