import { diffChanges } from './activity-log.service.js';

describe('diffChanges', () => {
  it('lists changed fields only', () => {
    expect(diffChanges({ a: 1, b: 'x', c: [1] }, { a: 1, b: 'y', c: [1, 2] })).toEqual({
      b: { from: 'x', to: 'y' },
      c: { from: [1], to: [1, 2] },
    });
  });

  it('returns null when nothing changed and skips undefined and secret fields', () => {
    expect(diffChanges({ a: 1 }, { a: 1, b: undefined })).toBeNull();
    expect(diffChanges({ passwordHash: 'a' }, { passwordHash: 'b' })).toBeNull();
  });
});
