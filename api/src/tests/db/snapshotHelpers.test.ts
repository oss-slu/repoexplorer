import { jest } from '@jest/globals';

type QueryResult = {
    rows: Record<string, unknown>[];
};

const queryMock = jest.fn<(text: string, params?: unknown[]) => Promise<QueryResult>>();

jest.unstable_mockModule('../../db/connect', () => ({
    query: queryMock,
}));

const { getSnapshot, hasActiveFilters } = await import('../../db/snapshots');

const snapshotTables = [
    'api_overview',
    'api_impact',
    'api_sustainability',
    'api_security',
    'api_organizations'
] as const;

describe('snapshot helpers', () => {
    beforeEach(() => {
        queryMock.mockReset();
    });

    it.each(snapshotTables)('reads the saved dataset from public.%s', async (table) => {
        const expected = { value: `saved-${table}` };
        queryMock.mockResolvedValue({ rows: [{ data: expected }] });

        await expect(getSnapshot<typeof expected>(table)).resolves.toEqual(expected);
        expect(queryMock).toHaveBeenCalledWith(`SELECT data FROM public.${table} WHERE id = 1`);
    });

    it('returns null when the snapshot has not been populated', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        await expect(getSnapshot('api_overview')).resolves.toBeNull();
    });   

    it('propagates database errors', async () => {
        queryMock.mockRejectedValue(new Error('database unavailable'));

        await expect(getSnapshot('api_overview')).rejects.toThrow('database unavailable');
    });  

    describe('hasActiveFilters', () => {
        const filterableFields = {
            university: 'exact',
            stars: 'min',
        };

        it.each([
            { name: 'a real filter', query: { university: 'SLU' }, active: true },
            { name: 'an empty value', query: { university: '' }, active: false },
            { name: 'the All sentinel', query: { university: 'All' }, active: false },
            { name: 'the zero sentinel', query: { stars: 0 }, active: false },
            { name: 'an unknown parameter', query: { ignored: 'value' }, active: false },
        ])('recognizes $name', ({ query, active }) => {
            expect(hasActiveFilters(query, filterableFields)).toBe(active);
        });
    });
});