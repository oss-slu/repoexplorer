// Database-backed check that filtering in Postgres (db/sqlFilters.ts) returns exactly the same rows as
// filtering in memory (utils/filter.ts) on the real data. The other tests mock `query`, so they can only
// check the SQL text; this is the test that checks what the SQL actually returns.
//
// Skipped unless RUN_DB_TESTS=1. Run it with `npm run test:db` (see package.json), which loads ../.env.
import request from 'supertest';
import { createApp } from '../../app';
import { PostgresDataSource } from '../../db/dataSource';
import { closeDB } from '../../db/connect';
import { filterData } from '../../utils/filter';
import { FILTERABLE_ORGS_FIELDS, FILTERABLE_REPO_FIELDS } from '../../consts';
import type { AppDataSource } from '../../types/AppDataSource';
import type { orgsData, repoData, secrData } from '../../types/appData';

const describeWithDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

// Serves real database rows but filters them in memory. It is not a PostgresDataSource, so the routes
// take their in-memory paths (and never read snapshots) when given this source.
class InMemoryDataSource implements AppDataSource {
    constructor(
        private repos: repoData[],
        private secr: secrData[],
        private orgs: orgsData[],
    ) {}

    async getRepoData(filters?: Record<string, unknown>): Promise<repoData[]> {
        return filters ? filterData(this.repos, filters, FILTERABLE_REPO_FIELDS) : this.repos;
    }

    async getSecrData(): Promise<secrData[]> {
        return this.secr;
    }

    async getOrgsData(filters?: Record<string, unknown>): Promise<orgsData[]> {
        return filters ? filterData(this.orgs, filters, FILTERABLE_ORGS_FIELDS) : this.orgs;
    }
}

// Most common non-null values of a field, so the cases use values that exist in whatever data is loaded.
function topValues<T>(rows: T[], field: keyof T, count = 2): string[] {
    const counts = new Map<string, number>();
    for (const row of rows) {
        const value = row[field];
        if (value !== null && value !== undefined && value !== '') {
            counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
        }
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, count)
        .map(([value]) => value);
}

const repoKey = (repo: repoData) => String(repo.id);
const orgKey = (org: orgsData) => `${org.university}|${org.login}`;
const sortedKeys = <T>(rows: T[], key: (row: T) => string) => rows.map(key).sort();

describeWithDb('filter parity: Postgres vs in memory (real database)', () => {
    const postgres = new PostgresDataSource();
    let allRepos: repoData[];
    let allSecr: secrData[];
    let allOrgs: orgsData[];
    let postgresApp: ReturnType<typeof createApp>;
    let inMemoryApp: ReturnType<typeof createApp>;

    beforeAll(async () => {
        [allRepos, allSecr, allOrgs] = await Promise.all([
            postgres.getRepoData(),
            postgres.getSecrData(),
            postgres.getOrgsData(),
        ]);
        postgresApp = createApp(undefined, postgres);
        inMemoryApp = createApp(undefined, new InMemoryDataSource(allRepos, allSecr, allOrgs));
    }, 120_000);

    afterAll(async () => {
        await closeDB();
    });

    it('has data to compare', () => {
        expect(allRepos.length).toBeGreaterThan(0);
        expect(allSecr.length).toBeGreaterThan(0);
        expect(allOrgs.length).toBeGreaterThan(0);
    });

    const repoCases = (): Record<string, unknown>[] => {
        const [university1, university2] = topValues(allRepos, 'university');
        const [language] = topValues(allRepos, 'language');
        const [license] = topValues(allRepos, 'license');
        const [type] = topValues(allRepos, 'typePredictionGpt5Mini');

        return [
            { university: university1 },
            { university: [university1.toUpperCase(), university2] },
            { language: language.toLowerCase(), stargazersCount: '50' },
            { license, forksCount: '5' },
            { affiliationPredictionGpt5Mini: '0.8' },
            { releaseDownloads: '1' },
            { typePredictionGpt5Mini: type },
            { university: 'All', stargazersCount: '10' },
            { university: university1, language: '' },
            { stargazersCount: 'not-a-number' },
        ];
    };

    it('repositories: getRepoData(filters) matches filterData for every case', async () => {
        for (const filters of repoCases()) {
            const fromSql = await postgres.getRepoData(filters);
            const inMemory = filterData(allRepos, filters, FILTERABLE_REPO_FIELDS);

            expect({ filters, rows: sortedKeys(fromSql, repoKey) }).toEqual({
                filters,
                rows: sortedKeys(inMemory, repoKey),
            });
        }
    }, 120_000);

    it('organizations: getOrgsData(filters) and the browse count match filterData', async () => {
        const [university] = topValues(allOrgs, 'university');
        const cases: Record<string, unknown>[] = [
            { university },
            { university: university.toLowerCase() },
            { university: university.toUpperCase() },
            { affiliationPredictionOrgs: '0.5' },
            { affiliationPredictionOrgs: '0.85', university },
            { university: 'All', affiliationPredictionOrgs: '0.9' },
        ];

        for (const filters of cases) {
            const fromSql = await postgres.getOrgsData(filters);
            const inMemory = filterData(allOrgs, filters, FILTERABLE_ORGS_FIELDS);
            const count = await request(postgresApp).get('/organization/organizations/count').query(filters);

            expect({ filters, rows: sortedKeys(fromSql, orgKey) }).toEqual({
                filters,
                rows: sortedKeys(inMemory, orgKey),
            });
            expect({ filters, count: count.body.totalCount }).toEqual({ filters, count: inMemory.length });
        }
    }, 120_000);

    it('security: SQL and in-memory routes return the same scorecard rows and counts', async () => {
        const [university] = topValues(allRepos, 'university');
        const [language] = topValues(allRepos, 'language');
        const [repoLicense] = topValues(allRepos, 'license');
        const [scoreLicense] = topValues(allSecr, 'license');
        const cases: Record<string, unknown>[] = [
            { university },
            { repoLicense },
            { language, stargazersCount: '10' },
            { license: scoreLicense },
            { license: 'All', university },
            { license: scoreLicense, university: 'does-not-exist' },
        ];

        const htmlUrls = (body: { securityScorecardByRepo: secrData[] }) =>
            body.securityScorecardByRepo.map((row) => row.htmlUrl).sort();

        for (const filters of cases) {
            const [sqlRows, memoryRows, sqlCount, memoryCount] = await Promise.all([
                request(postgresApp).get('/security').query(filters),
                request(inMemoryApp).get('/security').query(filters),
                request(postgresApp).get('/security/securityScorecardByRepo/count').query(filters),
                request(inMemoryApp).get('/security/securityScorecardByRepo/count').query(filters),
            ]);

            expect({ filters, rows: htmlUrls(sqlRows.body) }).toEqual({ filters, rows: htmlUrls(memoryRows.body) });
            expect({ filters, count: sqlCount.body.totalCount }).toEqual({
                filters,
                count: memoryCount.body.totalCount,
            });
        }
    }, 120_000);
});
