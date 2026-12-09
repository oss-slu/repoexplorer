import { query } from './connect';

export type SnapshotTable = 'api_overview' | 'api_impact' | 'api_sustainability' | 'api_security' | 'api_organizations';

export async function getSnapshot<T>(table: SnapshotTable): Promise<T | null> {
    const result = await query<{ data: T }>(`SELECT data FROM public.${table} WHERE id = 1`);
    return result.rows[0]?.data ?? null;
}

// Re-exported so routes can keep importing it alongside getSnapshot; the logic lives with the
// other filter semantics in utils/filter.ts.
export { hasActiveFilters } from '../utils/filter';
