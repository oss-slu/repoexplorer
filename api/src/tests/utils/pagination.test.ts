import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PAGINATION_ERROR, parsePagination } from '../../utils/pagination';

describe('parsePagination', () => {
    it('defaults to the first page of DEFAULT_PAGE_SIZE rows', () => {
        expect(parsePagination({})).toEqual({ limit: DEFAULT_PAGE_SIZE, offset: 0 });
    });

    it.each([
        { query: { limit: '1' }, expected: { limit: 1, offset: 0 } },
        { query: { limit: String(MAX_PAGE_SIZE) }, expected: { limit: MAX_PAGE_SIZE, offset: 0 } },
        { query: { offset: '0' }, expected: { limit: DEFAULT_PAGE_SIZE, offset: 0 } },
        { query: { limit: '25', offset: '50' }, expected: { limit: 25, offset: 50 } },
        { query: { limit: ' 25 ' }, expected: { limit: 25, offset: 0 } },
        { query: { limit: '25', unrelated: 'x' }, expected: { limit: 25, offset: 0 } },
    ])('accepts $query', ({ query, expected }) => {
        expect(parsePagination(query)).toEqual(expected);
    });

    it.each([
        { limit: '0' },
        { limit: String(MAX_PAGE_SIZE + 1) },
        { limit: '-5' },
        { limit: '1.5' },
        { limit: '' },
        { limit: '   ' },
        { limit: 'abc' },
        { limit: ['10', '20'] },
        { offset: '-1' },
        { offset: '2.5' },
        { offset: '' },
        { offset: String(Number.MAX_SAFE_INTEGER + 2) },
    ])('rejects %o', (query) => {
        expect(parsePagination(query)).toBeNull();
    });

    it('describes the accepted range in its error message', () => {
        expect(PAGINATION_ERROR).toContain(`between 1 and ${MAX_PAGE_SIZE}`);
    });
});
