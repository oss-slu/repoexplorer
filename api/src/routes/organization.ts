import { Router } from 'express';
import { BASE_ORGANIZATION, FILTERABLE_ORGS_FIELDS } from '../consts';
import type { RespOrganization } from '../types/routes';
import type { orgsData } from '../types/appData';
import type { AppDataSource } from '../types/AppDataSource';
import {
    getPercentFieldNotNull,
    makeCountsArray,
    makeDateDistributionArray,
    makeProfileCompleteDistributionArray,
} from '../utils/math';
import { PostgresDataSource, mapRowToCamelCase } from '../db/dataSource';
import { query } from '../db/connect';
import { buildOrgsFilterClauses, toWhereClause } from '../db/sqlFilters';
import { PAGINATION_ERROR, parsePagination } from '../utils/pagination';
import { getSnapshot, hasActiveFilters } from '../db/snapshots';

// Create endpoint map: the string is the /destination and the function call gets the appropriate data
const SUB_ENDPOINTS = {
    totalOrganizations: (rows: orgsData[]) => rows.length,
    percentOrganizationsURL: (rows: orgsData[]) => getPercentFieldNotNull(rows, 'url'),
    percentOrganizationsDescription: (rows: orgsData[]) => getPercentFieldNotNull(rows, 'description'),
    percentOrganizationsEmail: (rows: orgsData[]) => getPercentFieldNotNull(rows, 'email'),
    orgsPerUniversity: (rows: orgsData[]) => makeCountsArray(rows, 'university'),
    orgsCreatedPerYear: (rows: orgsData[]) => makeDateDistributionArray(rows, 'createdAt'),
    profileCompleteness: (rows: orgsData[]) => makeProfileCompleteDistributionArray(rows),
} satisfies { [K in keyof RespOrganization]: (rows: orgsData[]) => RespOrganization[K] };

const endpoints = Object.keys(SUB_ENDPOINTS) as (keyof RespOrganization)[];

export function makeResponse(rows: orgsData[]): RespOrganization {
    return Object.fromEntries(
        endpoints.map((endpoint) => [endpoint, SUB_ENDPOINTS[endpoint](rows)]),
    ) as RespOrganization;
}

export function createOrganizationRouter(dataSource: AppDataSource) {
    const router = Router();
    const isPostgres = dataSource instanceof PostgresDataSource;

    // Register primary GET response
    router.get(BASE_ORGANIZATION, async (req, res, next) => {
        try {
            if (isPostgres && !hasActiveFilters(req.query, FILTERABLE_ORGS_FIELDS)) {
                const snapshot = await getSnapshot<RespOrganization>('api_organizations');
                if (snapshot) {
                    res.json(snapshot);
                    return;
                }
            }
            const filtered = await dataSource.getOrgsData(req.query);
            res.json(makeResponse(filtered));
        } catch (error) {
            next(error);
        }
    });

    // Register sub GET responses
    for (const endpoint of endpoints) {
        router.get(`${BASE_ORGANIZATION}/${endpoint}`, async (req, res, next) => {
            try {
                if (isPostgres && !hasActiveFilters(req.query, FILTERABLE_ORGS_FIELDS)) {
                    const snapshot = await getSnapshot<RespOrganization>('api_organizations');
                    if (snapshot) {
                        res.json({ [endpoint]: snapshot[endpoint] });
                        return;
                    }
                }
                const filtered = await dataSource.getOrgsData(req.query);
                const value = SUB_ENDPOINTS[endpoint](filtered);
                res.json({ [endpoint]: value });
            } catch (error) {
                next(error);
            }
        });
    }

    // Browse Organizations table: paginated like the repositories and security scorecard tables.
    router.get(`${BASE_ORGANIZATION}/organizations/count`, async (req, res, next) => {
        try {
            if (!isPostgres) {
                const filtered = await dataSource.getOrgsData(req.query);
                res.json({ totalCount: filtered.length });
                return;
            }

            const values: unknown[] = [];
            const whereClause = toWhereClause(buildOrgsFilterClauses(req.query, values));
            const { rows } = await query<{ totalCount: number | string }>(
                `SELECT COUNT(*) AS "totalCount"
                FROM public.organizations_parquet
                ${whereClause}`,
                values,
            );

            res.json({ totalCount: Number(rows[0]?.totalCount ?? 0) });
        } catch (error) {
            next(error);
        }
    });

    router.get(`${BASE_ORGANIZATION}/organizations`, async (req, res, next) => {
        const pagination = parsePagination(req.query);

        if (!pagination) {
            res.status(400).json({ error: PAGINATION_ERROR });
            return;
        }
        const { limit, offset } = pagination;

        try {
            if (!isPostgres) {
                const filtered = await dataSource.getOrgsData(req.query);
                res.json(filtered.slice(offset, offset + limit));
                return;
            }

            const values: unknown[] = [];
            const whereClause = toWhereClause(buildOrgsFilterClauses(req.query, values));
            const limitPlaceholder = values.push(limit);
            const offsetPlaceholder = values.push(offset);

            const { rows } = await query<Record<string, unknown>>(
                `SELECT *
                FROM public.organizations_parquet
                ${whereClause}
                ORDER BY university, login
                LIMIT $${limitPlaceholder} OFFSET $${offsetPlaceholder}`,
                values,
            );

            res.json(rows.map((row) => mapRowToCamelCase<orgsData>(row)));
        } catch (error) {
            next(error);
        }
    });

    return router;
}
