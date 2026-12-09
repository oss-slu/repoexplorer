import type { filterMode } from '../types/appData';

// Shared filter semantics. Every place that filters data — in memory (`filterData`), in SQL
// (`db/sqlFilters.ts`) and when deciding whether a request can be served from a snapshot
// (`hasActiveFilters`) — reads request query values through `getActiveFilterValues`,
// so they all agree on what a filter means:
//
//  - 'exact': the row value must case-insensitively equal one of the filter values (NULL never matches)
//  - 'min':   the row value, read as a number, must be >= the first filter value (NULL/non-numeric never match)
//
// Values that mean "no filter" are ignored: '' and 'All' for any field, and 0 for 'min' fields.

const NO_FILTER_VALUES = new Set(['', 'all']);

// Returns the values to filter a field by, or `null` when the field is not being filtered.
// An empty array means the field was given but with nothing usable (e.g. a nested object), so nothing matches.
export function getActiveFilterValues(raw: unknown, mode: filterMode): string[] | null {
    if (raw === undefined) {
        return null;
    }

    const values = (Array.isArray(raw) ? raw : [raw])
        .filter((value): value is string | number => typeof value === 'string' || typeof value === 'number')
        .map((value) => String(value).trim());

    if (values.length === 0) {
        return [];
    }

    const active = values.filter(
        (value) => !NO_FILTER_VALUES.has(value.toLowerCase()) && !(mode === 'min' && Number(value) === 0),
    );

    return active.length > 0 ? active : null;
}

//  Parses a 'min' filter's threshold; null when it is not a finite number (which matches nothing).
export function getMinFilterValue(values: string[]): number | null {
    const minValue = Number(values[0]);
    return values.length > 0 && Number.isFinite(minValue) ? minValue : null;
}

//  True when at least one filterable field has an active filter value in the query.
export function hasActiveFilters(query: Record<string, unknown>, filterableFields: Record<string, unknown>): boolean {
    return Object.entries(filterableFields).some(
        ([field, mode]) => getActiveFilterValues(query[field], mode === 'min' ? 'min' : 'exact') !== null,
    );
}

export function filterData<T extends Record<string, unknown>>(
    data: T[],
    query: Record<string, unknown>,
    filterableFields: Partial<Record<keyof T, filterMode>>,
): T[] {
    const activeFilters = (Object.entries(filterableFields) as [keyof T, filterMode][])
        .map(([field, mode]) => ({ field, mode, values: getActiveFilterValues(query[field as string], mode) }))
        .filter((filter): filter is { field: keyof T; mode: filterMode; values: string[] } => filter.values !== null);

    if (activeFilters.length === 0) {
        return data;
    }

    return data.filter((row) =>
        activeFilters.every(({ field, mode, values }) => {
            const rowValue = row[field];

            if (rowValue === null || rowValue === undefined) {
                return false;
            }

            if (mode === 'exact') {
                const normalizedRowValue = String(rowValue).toLowerCase();
                return values.some((value) => value.toLowerCase() === normalizedRowValue);
            }

            const minValue = getMinFilterValue(values);
            const numericRowValue = typeof rowValue === 'string' && rowValue.trim() === '' ? Number.NaN : Number(rowValue);

            return minValue !== null && Number.isFinite(numericRowValue) && numericRowValue >= minValue;
        }),
    );
}
