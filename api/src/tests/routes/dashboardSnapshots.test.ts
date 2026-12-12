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
    { dashboard: 'overview', root: '/overview', field: 'totalRepos' },
    { dashboard: 'impact', root: '/impact', field: 'totalStars' },
    { dashboard: 'sustainability', root: '/sustainability', field: 'avgContributors' },
    { dashboard: 'security', root: '/security', field: 'avgScorePerMetric' },
    { dashboard: 'organizations', root: '/organization', field: 'totalOrganizations' },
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

    it.each(snapshotRoutes)('serves the $dashboard snapshot for $root', async ({ dashboard, root, field }) => {
        const snapshot: Record<string, unknown> = {
            [field]: `saved-${field}`,
            marker: 'from snapshot',
        };

        queryMock.mockResolvedValue({ rows: [{ data: snapshot }] });

        const response = await request(createPostgresApp()).get(root);

        expect(response.status).toBe(200);
        expect(response.body).toEqual(snapshot);
        expect(queryMock).toHaveBeenCalledTimes(1);
        expect(queryMock).toHaveBeenCalledWith(
            'SELECT data FROM public.api_snapshots WHERE dashboard = $1',
            [dashboard],
        );
    });

    it.each([
        { dashboard: 'overview', root: '/overview', query: { university: 'All', stargazersCount: '0' } },
        { dashboard: 'impact', root: '/impact', query: { language: '' } },
        { dashboard: 'security', root: '/security', query: { license: 'All' } },
        { dashboard: 'organizations', root: '/organization', query: { university: 'All' } },
    ])('serves the $dashboard snapshot when filter values mean "no filter": $query', async ({ dashboard, root, query }) => {
        queryMock.mockResolvedValue({ rows: [{ data: { marker: 'from snapshot' } }] });

        const response = await request(createPostgresApp()).get(root).query(query);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ marker: 'from snapshot' });
        expect(queryMock).toHaveBeenCalledTimes(1);
        expect(queryMock).toHaveBeenCalledWith(
            'SELECT data FROM public.api_snapshots WHERE dashboard = $1',
            [dashboard],
        );
    });

    it.each(filteredRoutes)('skips snapshot reads for filtered requests to $root', async ({ root, query }) => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get(root).query(query);

        expect(response.status).toBe(200);
        expect(queryMock).toHaveBeenCalled();
        expect(queryMock.mock.calls.some(([sql]) => sql.includes('public.api_snapshots'))).toBe(false);
    });

    it('filters repo rows in Postgres for filtered dashboard requests', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get('/overview/licenseDistribution').query({
            university: 'Biohub',
        });

        expect(response.status).toBe(200);
        expect(queryMock).toHaveBeenCalledTimes(1);
        const [sql, params] = queryMock.mock.calls[0];
        expect(sql).toMatch(/FROM repositories_parquet[\s\S]*LOWER\(university::text\) IN \(\$1\)/);
        expect(params).toEqual(['biohub']);
    });

    it('filters security rows in Postgres without loading the repositories table', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get('/security/avgScorePerMetric').query({
            university: 'Biohub',
        });

        expect(response.status).toBe(200);
        expect(queryMock).toHaveBeenCalledTimes(1);
        const [sql, params] = queryMock.mock.calls[0];
        expect(sql).toMatch(
            /FROM public\.security_parquet s[\s\S]*EXISTS[\s\S]*LOWER\(r\.university::text\) IN \(\$1\)/,
        );
        expect(params).toEqual(['biohub']);
    });

    it('applies repo filters to security rows when the security license filter is All', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp())
            .get('/security/avgScorePerMetric')
            .query({ license: 'All', university: 'Biohub' });

        expect(response.status).toBe(200);
        const [sql, params] = queryMock.mock.calls[0];
        expect(sql).toMatch(/EXISTS[\s\S]*LOWER\(r\.university::text\) IN \(\$1\)/);
        expect(sql).not.toMatch(/s\.license/);
        expect(params).toEqual(['biohub']);
    });

    it('filters organization dashboard data in Postgres for filtered requests', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get('/organization/totalOrganizations').query({
            university: 'Biohub',
        });

        expect(response.status).toBe(200);
        expect(queryMock).toHaveBeenCalledTimes(1);
        expect(queryMock).toHaveBeenCalledWith(
            'SELECT * FROM organizations_parquet WHERE LOWER(university::text) IN ($1)',
            ['biohub'],
        );
    });

    it('calculates the response from raw data when the snapshot is missing', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get('/overview');

        expect(response.status).toBe(200);
        expect(response.body.totalRepos).toBe(0);
        expect(queryMock).toHaveBeenCalledTimes(2);
        expect(queryMock.mock.calls[0]).toEqual([
            'SELECT data FROM public.api_snapshots WHERE dashboard = $1',
            ['overview'],
        ]);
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
        expect(queryMock.mock.calls[0][0]).toMatch(/FROM public\.repositories_parquet[\s\S]*LIMIT \$1 OFFSET \$2/);
        expect(queryMock.mock.calls[0][1]).toEqual([2, 1]);
    });
});