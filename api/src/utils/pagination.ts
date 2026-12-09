// Shared limit/offset handling for the paginated browse tables
// (overview/repositories, security/securityScorecardByRepo, organization/organizations).

export const DEFAULT_PAGE_SIZE = 500;
export const MAX_PAGE_SIZE = 1000;
export const PAGINATION_ERROR = `limit must be between 1 and ${MAX_PAGE_SIZE}; offset must be a non-negative integer`;

export type Pagination = { limit: number; offset: number };

function parseIntegerQueryValue(value: unknown): number | null {
    if (typeof value !== 'string' || value.trim() === '') {
        return null;
    }

    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
}

//  Reads `limit`/`offset` from the request query; returns null when either is invalid (respond 400).
export function parsePagination(query: Record<string, unknown>): Pagination | null {
    const limit = query.limit === undefined ? DEFAULT_PAGE_SIZE : parseIntegerQueryValue(query.limit);
    const offset = query.offset === undefined ? 0 : parseIntegerQueryValue(query.offset);

    if (limit === null || limit < 1 || limit > MAX_PAGE_SIZE || offset === null || offset < 0) {
        return null;
    }

    return { limit, offset };
}
