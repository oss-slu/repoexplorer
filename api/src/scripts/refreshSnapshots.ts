import '../env';
import { connectDB, closeDB, query } from '../db/connect';
import { PostgresDataSource } from '../db/dataSource';
import type { SnapshotDashboard } from '../db/snapshots';
import { makeResponse as makeOverviewResponse } from '../routes/overview';
import { makeResponse as makeImpactResponse } from '../routes/impact';
import { makeResponse as makeSustainabilityResponse } from '../routes/sustainability';
import { makeResponse as makeSecurityResponse } from '../routes/security';
import { makeResponse as makeOrganizationResponse } from '../routes/organization';

async function upsertSnapshot(dashboard: SnapshotDashboard, data: unknown): Promise<void> {
    await query(`
        INSERT INTO public.api_snapshots (dashboard, data, updated_at)
        VALUES ($1, $2::jsonb, NOW())
        ON CONFLICT (dashboard) DO UPDATE
        SET data = EXCLUDED.data, updated_at = NOW()
        `, [dashboard, JSON.stringify(data)],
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

        const snapshots: { dashboard: SnapshotDashboard; data: unknown }[] = [
            { dashboard: 'overview', data: makeOverviewResponse(repoRows) },
            { dashboard: 'impact', data: makeImpactResponse(repoRows) },
            { dashboard: 'sustainability', data: makeSustainabilityResponse(repoRows) },
            { dashboard: 'security', data: makeSecurityResponse(secrRows) },
            { dashboard: 'organizations', data: makeOrganizationResponse(orgsRows) },
        ];

        for (const { dashboard, data } of snapshots) {
            await upsertSnapshot(dashboard, data);
            console.log(`Updated public.api_snapshots (${dashboard})`);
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