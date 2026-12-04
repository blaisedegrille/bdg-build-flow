import { statusKey } from './project-status-dialog';

describe('statusKey', () => {
  it('turns a Hungarian name into a key', () => {
    expect(statusKey('Felmérés alatt')).toBe('felmeres_alatt');
    expect(statusKey('  Árajánlat — kiküldve! ')).toBe('arajanlat_kikuldve');
    expect(statusKey('2. ütem')).toBe('s_2_utem');
  });
});
