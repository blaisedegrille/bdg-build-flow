import type { IncomingMessage } from 'node:http';
import { resolveRequestId } from './request-id.js';

const req = (headers: IncomingMessage['headers'] = {}): IncomingMessage =>
  ({ headers }) as IncomingMessage;

describe('resolveRequestId', () => {
  it('keeps a well-formed incoming X-Request-Id', () => {
    expect(resolveRequestId(req({ 'x-request-id': '0f2c9b3e4a5d6e7f8091a2b3c4d5e6f7' }))).toBe(
      '0f2c9b3e4a5d6e7f8091a2b3c4d5e6f7',
    );
  });

  it('generates a UUID when the header is missing', () => {
    expect(resolveRequestId(req())).toMatch(/^[0-9a-f-]{36}$/);
  });

  it.each(['short', 'has space in it', 'line\nbreak-injection', 'x'.repeat(129)])(
    'replaces an unsafe incoming ID (%j)',
    (value) => {
      const id = resolveRequestId(req({ 'x-request-id': value }));
      expect(id).not.toBe(value);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it('returns the same ID on repeated calls for one request', () => {
    const r = req();
    expect(resolveRequestId(r)).toBe(resolveRequestId(r));
  });
});
