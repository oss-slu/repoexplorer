import { connectDB, closeDB, query } from '../db/connect';
import { PostgresDataSource } from '../db/dataSource';
import { makeResponse as makeOverviewResponse } from '../routes/overview';
import { makeResponse as makeImpactResponse } from '../routes/impact';
import { makeResponse as makeSustainabilityResponse } from '../routes/sustainability';
import { makeResponse as makeSecurityResponse } from '../routes/security';
import { makeResponse as makeOrganizationResponse } from '../routes/organization';

type SnapshotTable = 'api_overview' | 'api_impact' | 'api_sustainability' | 'api_security' | 'api_organizations';

async function upsertSnapshot(table: SnapshotTable, data: unknown): Promise<void> {
    await query(
        `INSERT INTO public.${table} (id, data, updated_at)
         VALUES (1, $1::jsonb, NOW())
         ON CONFLICT (id) DO UPDATE
         SET data = EXCLUDED.data, updated_at = NOW()`,
        [JSON.stringify(data)],
    );
}

async function main(): Promise<void> {
    await connectDB();

    try {
        const dataSource = new PostgresDataSource();

        console.log('Fetching raw data from Postgres...');
        const [repoRows, secrRows, orgsRows] = await Promise.all([
            dataSource.getRepoData(),
            dataSource.getSecrData(),
            dataSource.getOrgsData(),
        ]);

        console.log(`Loaded ${repoRows.length} repos, ${secrRows.length} security records, ${orgsRows.length} orgs.`);

        const snapshots: { table: SnapshotTable; data: unknown }[] = [
            { table: 'api_overview', data: makeOverviewResponse(repoRows) },
            { table: 'api_impact', data: makeImpactResponse(repoRows) },
            { table: 'api_sustainability', data: makeSustainabilityResponse(repoRows) },
            { table: 'api_security', data: makeSecurityResponse(secrRows) },
            { table: 'api_organizations', data: makeOrganizationResponse(orgsRows) },
        ];

        for (const { table, data } of snapshots) {
            await upsertSnapshot(table, data);
            console.log(`Updated public.${table}`);
        }

        console.log('All aggregated snapshots refreshed successfully.');
    } finally {
        await closeDB();
    }
}

main().catch((err) => {
    console.error('Failed to refresh aggregated data:', err);
    process.exit(1);
});
