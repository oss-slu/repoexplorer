import { buildFilterClauses, buildOrgsFilterClauses, buildRepoFilterClauses, toWhereClause } from '../../db/sqlFilters';

describe('SQL filter builders', () => {
    it('builds case-insensitive exact and numeric minimum clauses with shared placeholders', () => {
        const values: unknown[] = [];
        const clauses = buildRepoFilterClauses({ university: ['SLU', 'UCSC'], stargazersCount: '10' }, values);

        expect(clauses).toEqual(['LOWER(university::text) IN ($1, $2)', 'stargazers_count >= $3']);
        expect(values).toEqual(['slu', 'ucsc', 10]);
    });

    it('continues numbering after existing parameters and applies an alias', () => {
        const values: unknown[] = ['already-there'];

        expect(buildRepoFilterClauses({ language: 'Python' }, values, 'r')).toEqual([
            'LOWER(r.language::text) IN ($2)',
        ]);
    });

    it('ignores values that mean "no filter"', () => {
        const values: unknown[] = [];

        expect(buildRepoFilterClauses({ university: 'All', language: '', stargazersCount: '0' }, values)).toEqual([]);
        expect(values).toEqual([]);
    });

    it('matches nothing for unusable values', () => {
        expect(buildRepoFilterClauses({ stargazersCount: 'abc' }, [])).toEqual(['FALSE']);
        expect(buildRepoFilterClauses({ university: { nested: 'x' } }, [])).toEqual(['FALSE']);
    });

    it('casts numeric text columns safely for minimum filters', () => {
        const values: unknown[] = [];
        const [clause] = buildOrgsFilterClauses({ affiliationPredictionOrgs: '0.5' }, values);

        expect(clause).toMatch(
            /CASE WHEN affiliation_prediction_orgs ~ .* THEN affiliation_prediction_orgs::double precision END\) >= \$1/,
        );
        expect(values).toEqual([0.5]);
    });

    it('throws when a filterable field has no column mapping', () => {
        expect(() => buildFilterClauses({ missing: 'x' }, { missing: 'exact' }, {}, [])).toThrow(/missing/);
    });

    it('joins clauses into a WHERE clause', () => {
        expect(toWhereClause([])).toBe('');
        expect(toWhereClause(['a', 'b'])).toBe('WHERE a AND b');
    });
});
