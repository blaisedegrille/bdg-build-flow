import { safeReturnUrl } from './return-url';

describe('safeReturnUrl', () => {
  it.each([
    ['/admin/users?page=2', '/admin/users?page=2'],
    [null, '/'],
    ['', '/'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    ['/login?returnUrl=/x', '/'],
  ])('%j → %j', (input, expected) => {
    expect(safeReturnUrl(input)).toBe(expected);
  });
});
