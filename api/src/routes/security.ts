import { Router } from 'express';
import { BASE_SECURITY, FILTERABLE_REPO_FIELDS, FILTERABLE_SECR_FIELDS } from '../consts';
import type { RespSecurity } from '../types/routes';
import type { secrData, repoData } from '../types/appData';
import type { AppDataSource } from '../types/AppDataSource';
import { makeAvgScorePerMetricArray } from '../utils/math';
import { filterData } from '../utils/filter';
import { PostgresDataSource, mapRowToCamelCase } from '../db/dataSource';
import { query } from '../db/connect';
import { getSnapshot, hasActiveFilters } from '../db/snapshots';
import { PAGINATION_ERROR, parsePagination } from '../utils/pagination';
import { buildRepoFilterClauses, buildSecrFilterClauses, toWhereClause } from '../db/sqlFilters';

// Security rows can be filtered two ways:
//  - by the security scorecard's own `license` score (when that filter is active, repo filters are ignored), or
//  - by repository fields (`repoLicense` stands in for the repo's `license`), matched through html_url.
function hasSecurityLicenseFilter(filters: Record<string, unknown>): boolean {
    return hasActiveFilters(filters, FILTERABLE_SECR_FIELDS);
}

function toRepoFilters(filters: Record<string, unknown>): Record<string, unknown> {
    // `license` on a security request is the scorecard score, not the repo license, so it never filters repos.
    const repoFilters = { ...filters };
    delete repoFilters.license;
    delete repoFilters.repoLicense;

    return filters.repoLicense === undefined ? repoFilters : { ...repoFilters, license: filters.repoLicense };
}

function hasSecurityFilters(filters: Record<string, unknown>): boolean {
    return hasSecurityLicenseFilter(filters) || hasActiveFilters(toRepoFilters(filters), FILTERABLE_REPO_FIELDS);
}

function buildSecurityWhereClause(filters: Record<string, unknown>, values: unknown[]): string {
    if (hasSecurityLicenseFilter(filters)) {
        return toWhereClause(buildSecrFilterClauses(filters, values, 's'));
    }

    const repoClauses = buildRepoFilterClauses(toRepoFilters(filters), values, 'r');

    if (repoClauses.length === 0) {
        return '';
    }

    return toWhereClause([
        `EXISTS (
            SELECT 1
            FROM public.repositories_parquet r
            WHERE r.html_url = s.html_url
                AND ${repoClauses.join(' AND ')}
        )`,
    ]);
}

// In-memory equivalent of buildSecurityWhereClause, used with the sample JSON data source.
function filterSecurityData(filters: Record<string, unknown>, data: secrData[], repoRows: repoData[]): secrData[] {
    if (hasSecurityLicenseFilter(filters)) {
        return filterData(data, filters, FILTERABLE_SECR_FIELDS);
    }

    const repoFilters = toRepoFilters(filters);

    if (!hasActiveFilters(repoFilters, FILTERABLE_REPO_FIELDS)) {
        return data;
    }

    const matchingUrls = new Set(filterData(repoRows, repoFilters, FILTERABLE_REPO_FIELDS).map((repo) => repo.htmlUrl));

    return data.filter((securityRepo) => matchingUrls.has(securityRepo.htmlUrl));
}

const SUB_ENDPOINTS = {
    securityScorecardByRepo: (rows: secrData[]) => rows,
    avgScorePerMetric: (rows: secrData[]) => makeAvgScorePerMetricArray(rows),
} satisfies { [K in keyof RespSecurity]: (rows: secrData[]) => RespSecurity[K] };

const endpoints = Object.keys(SUB_ENDPOINTS) as (keyof RespSecurity)[];

export function makeResponse(rows: secrData[]): RespSecurity {
    return Object.fromEntries(endpoints.map((endpoint) => [endpoint, SUB_ENDPOINTS[endpoint](rows)])) as RespSecurity;
}

export function createSecurityRouter(dataSource: AppDataSource) {
    const router = Router();
    const isPostgresDataSource = dataSource instanceof PostgresDataSource;

    async function getFilteredSecurityData(filters: Record<string, unknown>): Promise<secrData[]> {
        if (isPostgresDataSource) {
            // Filter in Postgres (same WHERE as the paginated/count endpoints) so neither the full
            // security table nor the full repositories table has to be loaded into memory.
            const values: unknown[] = [];
            const whereClause = buildSecurityWhereClause(filters, values);
            const result = await query<Record<string, unknown>>(
                `SELECT s.* FROM public.security_parquet s ${whereClause}`,
                values,
            );

            return result.rows.map((row) => mapRowToCamelCase<secrData>(row));
        }

        const [data, repoRows] = await Promise.all([dataSource.getSecrData(), dataSource.getRepoData()]);

        return filterSecurityData(filters, data, repoRows);
    }

    router.get(BASE_SECURITY, async (req, res, next) => {
        try {
            if (isPostgresDataSource && !hasSecurityFilters(req.query)) {
                const snapshot = await getSnapshot<RespSecurity>('api_security');
                if (snapshot) {
                    res.json(snapshot);
                    return;
                }
            }
            const filtered = await getFilteredSecurityData(req.query);
            res.json(makeResponse(filtered));
        } catch (error) {
            next(error);
        }
    });

    router.get(`${BASE_SECURITY}/securityScorecardByRepo/count`, async (req, res, next) => {
        try {
            const filters = req.query as Record<string, unknown>;

            if (!isPostgresDataSource) {
                const filtered = await getFilteredSecurityData(req.query);
                res.json({ totalCount: filtered.length });
                return;
            }

            const values: unknown[] = [];
            const whereClause = buildSecurityWhereClause(filters, values);
            const result = await query<{
                totalCount: number | string;
            }>(
                `SELECT COUNT(*) AS "totalCount"
                    FROM public.security_parquet s
                    ${whereClause}`,
                values,
            );

            res.json({
                totalCount: Number(result.rows[0]?.totalCount ?? 0),
            });
        } catch (error) {
            next(error);
        }
    });

    for (const endpoint of endpoints) {
        router.get(`${BASE_SECURITY}/${endpoint}`, async (req, res, next) => {
            try {
                if (endpoint === 'securityScorecardByRepo') {
                    const pagination = parsePagination(req.query);

                    if (!pagination) {
                        res.status(400).json({ error: PAGINATION_ERROR });
                        return;
                    }
                    const { limit, offset } = pagination;

                    if (!isPostgresDataSource) {
                        const filtered = await getFilteredSecurityData(req.query);
                        res.json({
                            [endpoint]: filtered.slice(offset, offset + limit),
                        });

                        return;
                    }

                    const filters = req.query as Record<string, unknown>;
                    const values: unknown[] = [];
                    const whereClause = buildSecurityWhereClause(filters, values);
                    const limitPlaceholder = values.push(limit);
                    const offsetPlaceholder = values.push(offset);

                    const result = await query<Record<string, unknown>>(
                        `SELECT s.*
                        FROM public.security_parquet s
                        ${whereClause}
                        ORDER BY s.html_url
                        LIMIT $${limitPlaceholder}
                        OFFSET $${offsetPlaceholder}`,
                        values,
                    );

                    res.json({
                        [endpoint]: result.rows.map((row) => mapRowToCamelCase<secrData>(row)),
                    });
                    return;
                }

                if (isPostgresDataSource && !hasSecurityFilters(req.query)) {
                    const snapshot = await getSnapshot<RespSecurity>('api_security');
                    if (snapshot) {
                        res.json({ [endpoint]: snapshot[endpoint] });
                        return;
                    }
                }

                const filtered = await getFilteredSecurityData(req.query);
                const value = SUB_ENDPOINTS[endpoint](filtered);
                res.json({ [endpoint]: value });
            } catch (error) {
                next(error);
            }
        });
    }

    return router;
}
