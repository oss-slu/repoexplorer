import { query } from './connect';

export type SnapshotDashboard = 'overview' | 'impact' | 'sustainability' | 'security' | 'organizations';

export async function getSnapshot<T>(dashboard: SnapshotDashboard): Promise<T | null> {
    const result = await query<{ data: T }>(
        'SELECT data FROM public.api_snapshots WHERE dashboard = $1',
        [dashboard]
    );
    return result.rows[0]?.data ?? null;
}

// Re-exported so routes can keep importing it alongside getSnapshot; the logic lives with the
// other filter semantics in utils/filter.ts.
export { hasActiveFilters } from '../utils/filter';