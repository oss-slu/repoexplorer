import { jest } from '@jest/globals';
import request from 'supertest';
import sampleOrgsData from '../../../data/sample/sampleOrgsData.json';

type QueryResult = {
    rows: Record<string, unknown>[];
};

const queryMock = jest.fn<(text: string, params?: unknown[]) => Promise<QueryResult>>();

jest.unstable_mockModule('../../db/connect', () => ({
    query: queryMock,
}));

const { createApp } = await import('../../app');
const { PostgresDataSource } = await import('../../db/dataSource');

const createPostgresApp = () => createApp(undefined, new PostgresDataSource());

describe('GET /organization/organizations pagination (Postgres)', () => {
    beforeEach(() => {
        queryMock.mockReset();
    });

    it('returns the total organization count for selected filters', async () => {
        queryMock.mockResolvedValue({ rows: [{ totalCount: '18801' }] });

        const response = await request(createPostgresApp())
            .get('/organization/organizations/count')
            .query({ university: 'Biohub', affiliationPredictionOrgs: '0.5' });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ totalCount: 18801 });
        expect(queryMock).toHaveBeenCalledWith(
            expect.stringMatching(
                /SELECT COUNT\(\*\) AS "totalCount"[\s\S]*FROM public\.organizations_parquet[\s\S]*WHERE LOWER\(university::text\) IN \(\$1\) AND [\s\S]*>= \$2/,
            ),
            ['biohub', 0.5],
        );
    });

    it('defaults to 500 rows starting at offset zero', async () => {
        queryMock.mockResolvedValue({ rows: [] });

        const response = await request(createPostgresApp()).get('/organization/organizations');

        expect(response.status).toBe(200);
        expect(response.body).toEqual([]);
        expect(queryMock).toHaveBeenCalledWith(
            expect.stringMatching(
                /FROM public\.organizations_parquet[\s\S]*ORDER BY university, login[\s\S]*LIMIT \$1 OFFSET \$2/,
            ),
            [500, 0],
        );
    });

    it('uses the requested limit and offset with filters and maps rows to camelCase', async () => {
        queryMock.mockResolvedValue({ rows: [{ login: 'example-org', created_at: '2020-01-01' }] });

        const response = await request(createPostgresApp())
            .get('/organization/organizations')
            .query({ university: 'Biohub', limit: 25, offset: 50 });

        expect(response.status).toBe(200);
        expect(response.body).toEqual([{ login: 'example-org', createdAt: '2020-01-01' }]);
        expect(queryMock).toHaveBeenCalledWith(
            expect.stringMatching(/WHERE LOWER\(university::text\) IN \(\$1\)[\s\S]*LIMIT \$2 OFFSET \$3/),
            ['biohub', 25, 50],
        );
    });

    it.each([{ limit: '0' }, { limit: '1001' }, { limit: '1.5' }, { offset: '-1' }])(
        'rejects invalid pagination parameters: %o',
        async (params) => {
            const response = await request(createPostgresApp()).get('/organization/organizations').query(params);

            expect(response.status).toBe(400);
            expect(queryMock).not.toHaveBeenCalled();
        },
    );
});

describe('GET /organization/organizations pagination (sample data)', () => {
    it('pages and counts the filtered sample organizations', async () => {
        const app = createApp();
        const university = sampleOrgsData[0].university;
        const expectedTotal = sampleOrgsData.filter((org) => org.university === university).length;

        const [count, page] = await Promise.all([
            request(app).get('/organization/organizations/count').query({ university }),
            request(app).get('/organization/organizations').query({ university, limit: 10, offset: 5 }),
        ]);

        expect(count.body).toEqual({ totalCount: expectedTotal });
        expect(page.body).toHaveLength(Math.min(10, Math.max(0, expectedTotal - 5)));
    });
});
