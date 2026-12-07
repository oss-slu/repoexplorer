import { jest } from '@jest/globals';
import request from 'supertest';

type QueryResult = {
    rows: Record<string, unknown>[];
};

const queryMock = jest.fn<(text: string, params?: unknown[]) => Promise<QueryResult>>();

jest.unstable_mockModule('../../db/connect', () => ({
    query: queryMock,
}));

const { createApp } = await import('../../app');
const { PostgresDataSource } = await import('../../db/dataSource');

const snapshotRoutes = [
    { table: 'api_overview', root: '/overview', field: 'totalRepos' },
    { table: 'api_impact', root: '/impact', field: 'totalStars' },
    { table: 'api_sustainability', root: '/sustainability', field: 'avgContributors' },
    { table: 'api_security', root: '/security', field: 'avgScorePerMetric' },
    { table: 'api_organizations', root: '/organization', field: 'totalOrganizations' },
] as const;

const filteredRoutes = [
    { root: '/overview', query: { university: 'SLU' } },
    { root: '/impact', query: { university: 'SLU' } },
    { root: '/sustainability', query: { university: 'SLU' } },
    { root: '/security', query: { license: '9' } },
    { root: '/organization', query: { university: 'SLU' } },
] as const;

function createPostgresApp() {
    return createApp(undefined, new PostgresDataSource());
}

describe('dashboard snapshot routes', () => {
    beforeEach(() => {
        queryMock.mockReset();
    });

    it.each(snapshotRoutes)('serves the $table snapshot for $root', async ({ table, root, field }) => {
        const snapshot: Record<string, unknown> = {
            [field]: `saved-${field}`,
            marker: 'from snapshot',
        };

        queryMock.mockResolvedValue({ rows: [{ data: snapshot }] });

        const response = await request(createPostgresApp()).get(root);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(snapshot);
        expect(queryMock).toHaveBeenCalledTimes(1);
        expect(queryMock).toHaveBeenCalledWith(`SELECT data FROM public.${table} WHERE id = 1`);
    });

    it.each(filteredRoutes)('skips snapshot reads for filtered requests to $root', async ({ root, query }) => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get(root).query(query);

        expect(response.status).toBe(200);
        expect(queryMock).toHaveBeenCalled();
        expect(queryMock.mock.calls.some(([sql]) => sql.includes('public.api_'))).toBe(false);
    });

    it('calculates the response from raw data when the snapshot is missing', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get('/overview');

        expect(response.status).toBe(200);
        expect(response.body.totalRepos).toBe(0);
        expect(queryMock).toHaveBeenCalledTimes(2);
        expect(queryMock.mock.calls[0][0]).toBe('SELECT data FROM public.api_overview WHERE id = 1');
        expect(queryMock.mock.calls[1][0]).toMatch(/FROM repositories_parquet/);
    });

    it('keeps Browse Repository requests paginated against raw repo table', async () => {
        queryMock.mockResolvedValue({ rows: [{ id: 123 }] });
        const response = await request(createPostgresApp())
            .get('/overview/repositories')
            .query({ limit: 2, offset: 1 });
        expect(response.status).toBe(200);
        expect(response.body).toEqual([{ id: 123 }]);
        expect(queryMock).toHaveBeenCalledTimes(1);
        expect(queryMock.mock.calls[0][0]).toMatch(
            /FROM public\.repositories_parquet[\s\S]*LIMIT \$1 OFFSET \$2/,
        );
        expect(queryMock.mock.calls[0][1]).toEqual([2, 1]);
    });
});