import {
  buildPaginatedResponse,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  resolvePaginationParams,
} from './pagination';

describe('Pagination utilities', () => {
  it('applies safe defaults and clamps limits strictly within 1..MAX_PAGE_LIMIT', () => {
    expect(resolvePaginationParams()).toEqual({
      page: 1,
      limit: DEFAULT_PAGE_LIMIT,
      skip: 0,
    });

    expect(resolvePaginationParams({ page: 3, limit: 500 })).toEqual({
      page: 3,
      limit: MAX_PAGE_LIMIT,
      skip: 200,
    });

    expect(resolvePaginationParams({ page: -2, limit: 0 })).toEqual({
      page: 1,
      limit: 1,
      skip: 0,
    });
  });

  it('builds consistent pagination metadata for empty and multi-page totals', () => {
    expect(buildPaginatedResponse([], 0, 1, 20).pagination).toEqual({
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    });

    expect(buildPaginatedResponse(['a', 'b'], 21, 2, 10).pagination).toEqual({
      page: 2,
      limit: 10,
      total: 21,
      totalPages: 3,
    });
  });
});
