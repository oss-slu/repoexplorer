import { filterData, getActiveFilterValues, hasActiveFilters } from '../../utils/filter';

describe('filterData', () => {
    const repositories = [
        { language: 'Python', stargazersCount: 50 },
        { language: 'JavaScript', stargazersCount: 150 },
        { language: 'Python', stargazersCount: 300 },
    ];

    const filterableFields = {
        language: 'exact' as const,
        stargazersCount: 'min' as const,
    };

    test('returns all repositories when no filters are applied', () => {
        const result = filterData(repositories, {}, filterableFields);

        expect(result).toHaveLength(3);
    });

    test('filters repositories by minimum stars', () => {
        const result = filterData(repositories, { stargazersCount: '100' }, filterableFields);

        expect(result).toHaveLength(2);
        expect(result.every((repo) => repo.stargazersCount >= 100)).toBe(true);
    });

    test('filters repositories by language', () => {
        const result = filterData(repositories, { language: 'Python' }, filterableFields);

        expect(result).toHaveLength(2);
    });

    test('filters repositories by multiple languages', () => {
        const result = filterData(repositories, { language: ['Python', 'JavaScript'] }, filterableFields);

        expect(result).toHaveLength(3);
        expect(result.map((repo) => repo.language)).toContain('Python');
        expect(result.map((repo) => repo.language)).toContain('JavaScript');
    });

    test('applies multiple filters together', () => {
        const result = filterData(repositories, { language: 'Python', stargazersCount: '100' }, filterableFields);

        expect(result).toHaveLength(1);
        expect(result[0].stargazersCount).toBe(300);
    });

    test('returns no repositories for an invalid minimum', () => {
        const result = filterData(repositories, { stargazersCount: 'invalid' }, filterableFields);

        expect(result).toHaveLength(0);
    });

    test('treats empty, All and zero-minimum values as no filter', () => {
        expect(filterData(repositories, { language: 'All', stargazersCount: '0' }, filterableFields)).toHaveLength(3);
        expect(filterData(repositories, { language: '' }, filterableFields)).toHaveLength(3);
        expect(filterData(repositories, { language: ['All', 'Python'] }, filterableFields)).toHaveLength(2);
    });

    test('never matches null row values', () => {
        const rows = [{ language: null, stargazersCount: null }, ...repositories];

        expect(filterData(rows, { language: 'null' }, filterableFields)).toHaveLength(0);
        expect(filterData(rows, { stargazersCount: '1' }, filterableFields)).toHaveLength(3);
    });

    test('compares numeric text values numerically for minimum filters', () => {
        const orgs = [{ score: '0.2' }, { score: '0.9' }, { score: '1' }, { score: '' }, { score: 'n/a' }];

        expect(filterData(orgs, { score: '0.5' }, { score: 'min' })).toEqual([{ score: '0.9' }, { score: '1' }]);
    });
});

describe('getActiveFilterValues', () => {
    test.each([
        { raw: undefined, mode: 'exact', expected: null },
        { raw: '', mode: 'exact', expected: null },
        { raw: 'All', mode: 'exact', expected: null },
        { raw: '0', mode: 'exact', expected: ['0'] },
        { raw: '0', mode: 'min', expected: null },
        { raw: 0, mode: 'min', expected: null },
        { raw: ['All', 'SLU'], mode: 'exact', expected: ['SLU'] },
        { raw: { nested: 'x' }, mode: 'exact', expected: [] },
    ] as const)('$raw ($mode) -> $expected', ({ raw, mode, expected }) => {
        expect(getActiveFilterValues(raw, mode)).toEqual(expected);
    });
});

describe('hasActiveFilters', () => {
    test('agrees with filterData about which values filter', () => {
        const fields = { language: 'exact', stargazersCount: 'min' } as const;

        expect(hasActiveFilters({ language: 'All', stargazersCount: '0' }, fields)).toBe(false);
        expect(hasActiveFilters({ stargazersCount: '1' }, fields)).toBe(true);
        expect(hasActiveFilters({ other: 'x' }, fields)).toBe(false);
    });
});
