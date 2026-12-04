import { convertToParamMap } from '@angular/router';
import { listQueryParams, readListQuery, sortParam, sortState, toHttpParams } from './list-query';

describe('list query', () => {
  it('reads the URL with safe defaults', () => {
    expect(readListQuery(convertToParamMap({}))).toEqual({ page: 1, pageSize: 25, filters: {} });
    expect(
      readListQuery(
        convertToParamMap({ page: '3', pageSize: '500', sort: '-email', search: 'kov', x: 'y' }),
        ['search'],
      ),
    ).toEqual({ page: 3, pageSize: 100, sort: '-email', filters: { search: 'kov' } });
    expect(readListQuery(convertToParamMap({ page: '-1', pageSize: 'abc' })).page).toBe(1);
  });

  it('leaves defaults out of the URL', () => {
    expect(listQueryParams({ page: 1, pageSize: 25, filters: { search: '' } })).toEqual({
      page: null,
      pageSize: null,
      sort: null,
      search: null,
    });
  });

  it('builds API parameters', () => {
    expect(
      toHttpParams({
        page: 2,
        pageSize: 50,
        sort: 'fullName',
        filters: { search: 'á' },
      }).toString(),
    ).toBe('page=2&pageSize=50&sort=fullName&search=%C3%A1');
  });

  it('converts between mat-sort and the sort parameter', () => {
    expect(sortParam('email', 'desc')).toBe('-email');
    expect(sortParam('email', '')).toBeUndefined();
    expect(sortState('-email,fullName')).toEqual({ active: 'email', direction: 'desc' });
    expect(sortState(undefined)).toEqual({ active: '', direction: '' });
  });
});
