import { jest } from '@jest/globals';

type QueryResult = {
    rows: Record<string, unknown>[];
};

const queryMock = jest.fn<(text: string, params?: unknown[]) => Promise<QueryResult>>();

jest.unstable_mockModule('../../db/connect', () => ({
    query: queryMock,
}));

const { getSnapshot, hasActiveFilters } = await import('../../db/snapshots');

const snapshotDashboards = [
    'overview',
    'impact',
    'sustainability',
    'security',
    'organizations',
] as const;

describe('snapshot helpers', () => {
    beforeEach(() => {
        queryMock.mockReset();
    });

    it.each(snapshotDashboards)('reads the saved dataset for %s from public.api_snapshots', async (dashboard) => {
        const expected = { value: `saved-${dashboard}` };
        queryMock.mockResolvedValue({ rows: [{ data: expected }] });

        await expect(getSnapshot<typeof expected>(dashboard)).resolves.toEqual(expected);
        expect(queryMock).toHaveBeenCalledWith(
            'SELECT data FROM public.api_snapshots WHERE dashboard = $1',
            [dashboard],
        );
    });

    it('returns null when the snapshot has not been populated', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        await expect(getSnapshot('overview')).resolves.toBeNull();
    });

    it('propagates database errors', async () => {
        queryMock.mockRejectedValue(new Error('database unavailable'));

        await expect(getSnapshot('overview')).rejects.toThrow('database unavailable');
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