import { ValidationProblem } from '../../common/errors/problem.exception.js';
import { checkBrandContrast } from './company.service.js';

describe('checkBrandContrast', () => {
  it('accepts readable brand colours', () => {
    expect(() =>
      checkBrandContrast({ primaryColor: '#005cbb', accentColor: '#ffd600', secondaryColor: null }),
    ).not.toThrow();
  });

  it('rejects mid-tones that no text colour reads well on', () => {
    try {
      checkBrandContrast({ primaryColor: '#808080', accentColor: '#005cbb' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationProblem);
      expect((error as ValidationProblem).errors).toEqual([
        expect.objectContaining({ field: 'primaryColor', code: 'lowContrast' }),
      ]);
    }
  });
});
