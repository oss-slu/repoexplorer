import { query } from './connect';

export type SnapshotTable = 'api_overview' | 'api_impact' | 'api_sustainability' | 'api_security' | 'api_organizations';

export async function getSnapshot<T>(table: SnapshotTable): Promise<T | null> {
    const result = await query<{ data: T }>(`SELECT data FROM public.${table} WHERE id = 1`);
    return result.rows[0]?.data ?? null;
}

export function hasActiveFilters(
    reqQuery: Record<string, unknown>,
    filterableFields: Record<string, unknown>,
): boolean {
    return Object.keys(reqQuery).some(
        (key) =>
            key in filterableFields && reqQuery[key] !== undefined && !['', 'All', '0'].includes(String(reqQuery[key])),
    );
}
