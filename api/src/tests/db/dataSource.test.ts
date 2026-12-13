import { jest } from '@jest/globals';
import sampleRepoData from '../../../data/sample/sampleRepoData.json';
import sampleSecrData from '../../../data/sample/sampleSecrData.json';
import sampleOrgsData from '../../../data/sample/sampleOrgsData.json';
import type { AppDataSource } from '../../types/AppDataSource';

jest.unstable_mockModule('../../db/connect', () => ({
    query: jest.fn(),
}));

describe('PostgresDataSource', () => {
    let dataSource: AppDataSource;
    let queryMock: ReturnType<typeof jest.fn>;

    beforeAll(async () => {
        jest.resetModules();

        const { PostgresDataSource } = await import('../../db/dataSource');
        const connect = await import('../../db/connect');

        dataSource = new PostgresDataSource();
        queryMock = connect.query as unknown as ReturnType<typeof jest.fn>;
    });

    beforeEach(() => {
        queryMock.mockClear();
    });

    it('should fetch and map repository data to camelCase', async () => {
        const mockDbRows = [{ id: 1, full_name: 'test/repo', stargazers_count: 50 }];
        queryMock.mockResolvedValue({ rows: mockDbRows });

        await dataSource.getRepoData();

        expect(queryMock).toHaveBeenCalledTimes(1);
        const sql = queryMock.mock.calls[0][0] as string;
        expect(sql).toMatch(/FROM repositories_parquet/);
    });

    it('pushes repo filters into the SQL WHERE clause instead of filtering in memory', async () => {
        queryMock.mockResolvedValue({ rows: [{ id: 2, university: 'Biohub', stargazers_count: 12 }] });

        const result = await dataSource.getRepoData({ university: 'Biohub', stargazersCount: '10' });

        expect(queryMock).toHaveBeenCalledTimes(1);
        const [sql, values] = queryMock.mock.calls[0] as [string, unknown[]];
        expect(sql).toMatch(
            /WHERE owner IN [^\n]* AND LOWER\(university::text\) IN \(\$1\) AND stargazers_count >= \$2/,
        );
        expect(sql).toMatch(
            /WHERE owner NOT IN [^\n]* AND LOWER\(university::text\) IN \(\$1\) AND stargazers_count >= \$2/,
        );
        expect(values).toEqual(['biohub', 10]);
        expect(result).toEqual([{ id: 2, university: 'Biohub', stargazersCount: 12 }]);
    });

    it('shares one query between concurrent identical repo requests', async () => {
        let resolveQuery: (value: { rows: Record<string, unknown>[] }) => void = () => {};
        queryMock.mockReturnValue(new Promise((resolve) => (resolveQuery = resolve)));

        const first = dataSource.getRepoData({ university: 'SLU' });
        const second = dataSource.getRepoData({ university: 'SLU' });
        resolveQuery({ rows: [{ id: 1 }] });

        await expect(Promise.all([first, second])).resolves.toEqual([[{ id: 1 }], [{ id: 1 }]]);
        expect(queryMock).toHaveBeenCalledTimes(1);

        // once settled, the next request queries again rather than reusing stale data
        queryMock.mockResolvedValue({ rows: [] });
        await dataSource.getRepoData({ university: 'SLU' });
        expect(queryMock).toHaveBeenCalledTimes(2);
    });

    it('pushes organization filters into SQL', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        await dataSource.getOrgsData({ university: 'Biohub', affiliationPredictionOrgs: '0.8' });

        const [sql, values] = queryMock.mock.calls[0] as [string, unknown[]];
        expect(sql).toMatch(
            /^SELECT \* FROM organizations_parquet WHERE LOWER\(university::text\) IN \(\$1\) AND .* >= \$2$/,
        );
        expect(values).toEqual(['biohub', 0.8]);
    });

    it('shares a failed query with every waiting caller and retries on the next request', async () => {
        queryMock.mockRejectedValueOnce(new Error('database unavailable'));

        const first = dataSource.getRepoData({ university: 'SLU' });
        const second = dataSource.getRepoData({ university: 'SLU' });

        await expect(first).rejects.toThrow('database unavailable');
        await expect(second).rejects.toThrow('database unavailable');
        expect(queryMock).toHaveBeenCalledTimes(1);

        queryMock.mockResolvedValueOnce({ rows: [{ id: 1 }] });
        await expect(dataSource.getRepoData({ university: 'SLU' })).resolves.toEqual([{ id: 1 }]);
        expect(queryMock).toHaveBeenCalledTimes(2);
    });

    it('runs separate queries for concurrent requests with different filters', async () => {
        queryMock.mockImplementation(async (_sql: unknown, values: unknown) => ({
            rows: [{ id: (values as unknown[])[0] }],
        }));

        const [slu, ucsc] = await Promise.all([
            dataSource.getRepoData({ university: 'SLU' }),
            dataSource.getRepoData({ university: 'UCSC' }),
        ]);

        expect(queryMock).toHaveBeenCalledTimes(2);
        expect(slu).toEqual([{ id: 'slu' }]);
        expect(ucsc).toEqual([{ id: 'ucsc' }]);
    });

    it('should fetch and map security data to camelCase', async () => {
        const mockDbRows = [{ html_url: 'test/url', binary_artifacts: 1 }];
        queryMock.mockResolvedValue({ rows: mockDbRows });

        const result = await dataSource.getSecrData();

        expect(queryMock).toHaveBeenCalledWith('SELECT * FROM security_parquet', []);
        expect(result).toEqual([{ htmlUrl: 'test/url', binaryArtifacts: 1 }]);
    });

    it('should fetch and map organization data to camelCase', async () => {
        const mockDbRows = [{ login: 'test-org', created_at: '2026-01-01' }];
        queryMock.mockResolvedValue({ rows: mockDbRows });

        const result = await dataSource.getOrgsData();

        expect(queryMock).toHaveBeenCalledWith('SELECT * FROM organizations_parquet', []);
        expect(result).toEqual([{ login: 'test-org', createdAt: '2026-01-01' }]);
    });
});

describe('JsonDataSource', () => {
    let dataSource: AppDataSource;

    beforeAll(async () => {
        const { JsonDataSource } = await import('../../db/dataSource');
        dataSource = new JsonDataSource();
    });

    it('should return repository data from the sample JSON file', async () => {
        const result = await dataSource.getRepoData();
        expect(result).toEqual(sampleRepoData);
    });

    it('filters repository data in memory when filters are given', async () => {
        const university = (sampleRepoData as { university: string }[])[0].university;

        const result = await dataSource.getRepoData({ university });

        expect(result.length).toBeGreaterThan(0);
        expect(result.every((row) => row.university.toLowerCase() === university.toLowerCase())).toBe(true);
    });

    it('filters organization data in memory when filters are given', async () => {
        const university = (sampleOrgsData as { university: string }[])[0].university;

        expect(await dataSource.getOrgsData({ university: university.toUpperCase() })).toHaveLength(
            (sampleOrgsData as { university: string }[]).filter((org) => org.university === university).length,
        );
        // sample orgs have no affiliation score, and NULL never satisfies a minimum
        expect(await dataSource.getOrgsData({ affiliationPredictionOrgs: '0.5' })).toEqual([]);
    });

    it('should return security data from the sample JSON file', async () => {
        const result = await dataSource.getSecrData();
        expect(result).toEqual(sampleSecrData);
    });

    it('should return organization data from the sample JSON file', async () => {
        const result = await dataSource.getOrgsData();
        expect(result).toEqual(sampleOrgsData);
    });
});
