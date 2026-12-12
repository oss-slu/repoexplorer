import { jest } from '@jest/globals';

type QueryResult = {
    rows: Record<string, unknown>[];
};

const queryMock = jest.fn<(text: string, params?: unknown[]) => Promise<QueryResult>>();
const connectDBMock = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);

let resolveRefreshFinished: () => void = () => {};
const refreshFinished = new Promise<void>((resolve) => {
    resolveRefreshFinished = resolve;
});

const closeDBMock = jest.fn<() => Promise<void>>().mockImplementation(async () => {
    resolveRefreshFinished();
});

jest.unstable_mockModule('../../db/connect', () => ({
    connectDB: connectDBMock,
    closeDB: closeDBMock,
    query: queryMock,
}));

const repoRows = [{ id: 'repo-1' }];
const securityRows = [{ htmlUrl: 'https://example.test/repo' }];
const organizationRows = [{ login: 'example-org' }];

const getRepoDataMock = jest.fn(async () => repoRows);
const getSecurityDataMock = jest.fn(async () => securityRows);
const getOrganizationDataMock = jest.fn(async () => organizationRows);

class MockPostgresDataSource {
    getRepoData = getRepoDataMock;
    getSecrData = getSecurityDataMock;
    getOrgsData = getOrganizationDataMock;
}

jest.unstable_mockModule('../../db/dataSource', () => ({
    PostgresDataSource: MockPostgresDataSource,
}));

const overviewSnapshot = { snapshot: 'overview' };
const impactSnapshot = { snapshot: 'impact' };
const sustainabilitySnapshot = { snapshot: 'sustainability' };
const securitySnapshot = { snapshot: 'security' };
const organizationSnapshot = { snapshot: 'organizations' };

const makeOverviewResponseMock = jest.fn<(rows: unknown[]) => unknown>(() => overviewSnapshot);
const makeImpactResponseMock = jest.fn<(rows: unknown[]) => unknown>(() => impactSnapshot);
const makeSustainabilityResponseMock = jest.fn<(rows: unknown[]) => unknown>(() => sustainabilitySnapshot);
const makeSecurityResponseMock = jest.fn<(rows: unknown[]) => unknown>(() => securitySnapshot);
const makeOrganizationResponseMock = jest.fn<(rows: unknown[]) => unknown>(() => organizationSnapshot);

jest.unstable_mockModule('../../routes/overview', () => ({
    makeResponse: makeOverviewResponseMock,
}));

jest.unstable_mockModule('../../routes/impact', () => ({
    makeResponse: makeImpactResponseMock,
}));

jest.unstable_mockModule('../../routes/sustainability', () => ({
    makeResponse: makeSustainabilityResponseMock,
}));

jest.unstable_mockModule('../../routes/security', () => ({
    makeResponse: makeSecurityResponseMock,
}));

jest.unstable_mockModule('../../routes/organization', () => ({
    makeResponse: makeOrganizationResponseMock,
}));

describe('refreshAggregatedData script', () => {
    it('updates and inserts all 5 dashboard snapshots with their generated JSON data', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        await import('../../scripts/refreshAggregatedData');
        await refreshFinished;

        const expectedDashboards = [
            'overview',
            'impact',
            'sustainability',
            'security',
            'organizations',
        ];

        expect(connectDBMock).toHaveBeenCalledTimes(1);
        expect(closeDBMock).toHaveBeenCalledTimes(1);

        expect(getRepoDataMock).toHaveBeenCalledTimes(1);
        expect(getSecurityDataMock).toHaveBeenCalledTimes(1);
        expect(getOrganizationDataMock).toHaveBeenCalledTimes(1);

        expect(makeOverviewResponseMock).toHaveBeenCalledWith(repoRows);
        expect(makeImpactResponseMock).toHaveBeenCalledWith(repoRows);
        expect(makeSustainabilityResponseMock).toHaveBeenCalledWith(repoRows);
        expect(makeSecurityResponseMock).toHaveBeenCalledWith(securityRows);
        expect(makeOrganizationResponseMock).toHaveBeenCalledWith(organizationRows);

        const calls = queryMock.mock.calls;
        expect(calls).toHaveLength(expectedDashboards.length);

        for (const [sql] of calls) {
            expect(sql).toMatch(/INSERT INTO public\.api_snapshots \(dashboard, data, updated_at\)/);
            expect(sql).toMatch(/VALUES \(\$1, \$2::jsonb, NOW\(\)\)/);
            expect(sql).toMatch(/ON CONFLICT \(dashboard\) DO UPDATE/);
        }

        const insertedDashboards = calls.map(([, params]) => params?.[0]);
        expect(insertedDashboards).toEqual(expectedDashboards);

        const insertedJson = calls.map(([, params]) => params?.[1]);
        expect(insertedJson).toEqual(
            [
                overviewSnapshot,
                impactSnapshot,
                sustainabilitySnapshot,
                securitySnapshot,
                organizationSnapshot,
            ].map((snapshot) => JSON.stringify(snapshot)),
        );
    });
});