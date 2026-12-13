import { FILTERABLE_ORGS_FIELDS, FILTERABLE_REPO_FIELDS, FILTERABLE_SECR_FIELDS } from '../consts';
import type { filterMode, orgsData, repoData, secrData } from '../types/appData';
import { getActiveFilterValues, getMinFilterValue } from '../utils/filter';

// SQL counterpart of utils/filter.ts `filterData`. Both read query values through
// `getActiveFilterValues`, so a filter means the same thing in Postgres and in memory.

type ColumnSpec = {
    column: string;
    // The column is TEXT holding numbers (e.g. affiliation_prediction_orgs = '0.9'); 'min' filters
    // cast it to a number, treating non-numeric text like NULL instead of erroring.
    numericText?: boolean;
};

export const REPO_FILTER_COLUMNS: Partial<Record<keyof repoData, ColumnSpec>> = {
    university: { column: 'university' },
    language: { column: 'language' },
    license: { column: 'license' },
    typePredictionGpt5Mini: { column: 'type_prediction_gpt5_mini' },
    affiliationPredictionGpt5Mini: { column: 'affiliation_prediction_gpt5_mini' },
    stargazersCount: { column: 'stargazers_count' },
    forksCount: { column: 'forks_count' },
    releaseDownloads: { column: 'release_downloads' },
};

export const ORGS_FILTER_COLUMNS: Partial<Record<keyof orgsData, ColumnSpec>> = {
    university: { column: 'university' },
    affiliationPredictionOrgs: { column: 'affiliation_prediction_orgs', numericText: true },
};

export const SECR_FILTER_COLUMNS: Partial<Record<keyof secrData, ColumnSpec>> = {
    license: { column: 'license' },
};

// Builds WHERE clauses for the active filters in `filters`. Parameter values are pushed onto `values`
// and referenced as $n, so clauses from several builders can share one `values` array.
// `alias` prefixes column names (e.g. 'r' -> r.university) for use inside joins or subqueries.
export function buildFilterClauses(
    filters: Record<string, unknown>,
    filterableFields: Partial<Record<string, filterMode>>,
    columns: Partial<Record<string, ColumnSpec>>,
    values: unknown[],
    alias?: string,
): string[] {
    const clauses: string[] = [];

    for (const [field, mode] of Object.entries(filterableFields)) {
        if (!mode) {
            continue;
        }

        const filterValues = getActiveFilterValues(filters[field], mode);
        if (filterValues === null) {
            continue;
        }

        const spec = columns[field];
        if (!spec) {
            // Fail loudly: silently skipping would return unfiltered data for a filter the user applied.
            throw new Error(`No SQL column mapped for filterable field "${field}"`);
        }

        const column = alias ? `${alias}.${spec.column}` : spec.column;

        if (filterValues.length === 0) {
            clauses.push('FALSE');
            continue;
        }

        if (mode === 'exact') {
            const placeholders = filterValues.map((value) => `$${values.push(value.toLowerCase())}`);
            clauses.push(`LOWER(${column}::text) IN (${placeholders.join(', ')})`);
            continue;
        }

        const minValue = getMinFilterValue(filterValues);
        if (minValue === null) {
            clauses.push('FALSE');
            continue;
        }

        const placeholder = `$${values.push(minValue)}`;
        const numericColumn = spec.numericText
            ? `(CASE WHEN ${column} ~ '^\\s*-?[0-9]+(\\.[0-9]+)?\\s*$' THEN ${column}::double precision END)`
            : column;
        clauses.push(`${numericColumn} >= ${placeholder}`);
    }

    return clauses;
}

export function buildRepoFilterClauses(filters: Record<string, unknown>, values: unknown[], alias?: string): string[] {
    return buildFilterClauses(filters, FILTERABLE_REPO_FIELDS, REPO_FILTER_COLUMNS, values, alias);
}

export function buildOrgsFilterClauses(filters: Record<string, unknown>, values: unknown[], alias?: string): string[] {
    return buildFilterClauses(filters, FILTERABLE_ORGS_FIELDS, ORGS_FILTER_COLUMNS, values, alias);
}

export function buildSecrFilterClauses(filters: Record<string, unknown>, values: unknown[], alias?: string): string[] {
    return buildFilterClauses(filters, FILTERABLE_SECR_FIELDS, SECR_FILTER_COLUMNS, values, alias);
}

export function toWhereClause(clauses: string[]): string {
    return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
}
