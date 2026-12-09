import { Router } from 'express';
import { BASE_OVERVIEW, FILTERABLE_REPO_FIELDS } from '../consts';
import type { RespOverview } from '../types/routes';
import type { repoData } from '../types/appData';
import { query } from '../db/connect';
import type { AppDataSource } from '../types/AppDataSource';
import {
    getAvg,
    getCountFieldNotNull,
    getPercentFieldNotNull,
    getSum,
    makeCountsArray,
    makeFieldDistributionArray,
    makeFieldDistributionByArray,
    makeFieldsNotNullArray,
} from '../utils/math';
import { PostgresDataSource } from '../db/dataSource';
import { getSnapshot, hasActiveFilters } from '../db/snapshots';
import { PAGINATION_ERROR, parsePagination } from '../utils/pagination';
import { buildRepoFilterClauses } from '../db/sqlFilters';

// Create endpoint map: the string is the /destination and the function call gets the appropriate data
const SUB_ENDPOINTS = {
    totalRepos: (rows: repoData[]) => rows.length,
    withLicense: (rows: repoData[]) => getCountFieldNotNull(rows, 'license'),
    percentWithLicense: (rows: repoData[]) => getPercentFieldNotNull(rows, 'license'),
    totalContributors: (rows: repoData[]) => getSum(rows, 'contributorCount'),
    avgBusFactor: (rows: repoData[]) => getAvg(rows, 'busFactor'),
    reposPerUniversity: (rows: repoData[]) => makeCountsArray(rows, 'university'),
    languageDistribution: (rows: repoData[]) => makeFieldDistributionArray(rows, 'language'),
    licenseDistribution: (rows: repoData[]) => makeFieldDistributionArray(rows, 'license'),
    typeDistribution: (rows: repoData[]) => makeFieldDistributionArray(rows, 'typePredictionGpt5Mini'),
    communityFilesPresence: (rows: repoData[]) =>
        makeFieldsNotNullArray(rows, [
            'issueTemplates',
            'securityPolicy',
            'codeOfConductFile',
            'pullRequestTemplate',
            'contributing',
            'license',
            'description',
            'readme',
        ]),
    languageDistributionByType: (rows: repoData[]) =>
        makeFieldDistributionByArray(rows, 'language', 'typePredictionGpt5Mini'),
    licenseDistributionByType: (rows: repoData[]) =>
        makeFieldDistributionByArray(rows, 'license', 'typePredictionGpt5Mini'),
} satisfies { [K in keyof RespOverview]: (rows: repoData[]) => RespOverview[K] };

const endpoints = Object.keys(SUB_ENDPOINTS) as (keyof RespOverview)[];

export function makeResponse(rows: repoData[]): RespOverview {
    return Object.fromEntries(endpoints.map((endpoint) => [endpoint, SUB_ENDPOINTS[endpoint](rows)])) as RespOverview;
}

export function createOverviewRouter(dataSource: AppDataSource) {
    const router = Router();
    const isPostgres = dataSource instanceof PostgresDataSource;

    router.get(BASE_OVERVIEW, async (req, res, next) => {
        try {
            if (isPostgres && !hasActiveFilters(req.query, FILTERABLE_REPO_FIELDS)) {
                const snapshot = await getSnapshot<RespOverview>('api_overview');
                if (snapshot) {
                    res.json(snapshot);
                    return;
                }
            }
            const filtered = await dataSource.getRepoData(req.query);
            res.json(makeResponse(filtered));
        } catch (error) {
            next(error);
        }
    });

    for (const endpoint of endpoints) {
        router.get(`${BASE_OVERVIEW}/${endpoint}`, async (req, res, next) => {
            try {
                if (isPostgres && !hasActiveFilters(req.query, FILTERABLE_REPO_FIELDS)) {
                    const snapshot = await getSnapshot<RespOverview>('api_overview');
                    if (snapshot) {
                        res.json({ [endpoint]: snapshot[endpoint] });
                        return;
                    }
                }
                const filtered = await dataSource.getRepoData(req.query);
                const value = SUB_ENDPOINTS[endpoint](filtered);
                res.json({ [endpoint]: value });
            } catch (error) {
                next(error);
            }
        });
    }

    router.get(`${BASE_OVERVIEW}/repositories/count`, async (req, res, next) => {
        try {
            const values: unknown[] = [];
            const filters = buildRepoFilterClauses(req.query as Record<string, unknown>, values);
            const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

            const { rows } = await query<{ totalCount: number | string }>(
                `SELECT COUNT(*) AS "totalCount"
            FROM public.repositories_parquet
            ${whereClause}`,
                values,
            );

            res.json({ totalCount: Number(rows[0]?.totalCount ?? 0) });
        } catch (error) {
            next(error);
        }
    });

    router.get(`${BASE_OVERVIEW}/repositories`, async (req, res, next) => {
        const pagination = parsePagination(req.query);

        if (!pagination) {
            res.status(400).json({ error: PAGINATION_ERROR });
            return;
        }
        const { limit, offset } = pagination;
        try {
            const values: unknown[] = [];
            const filters = buildRepoFilterClauses(req.query as Record<string, unknown>, values);
            const limitPlaceholder = values.push(limit);
            const offsetPlaceholder = values.push(offset);
            const whereClause = filters.length ? `WHERE ${filters.join(' AND ')}` : '';

            const { rows } = await query(
                `SELECT
                university,
                id,
                full_name AS "fullName",
                owner,
                license,
                language,
                html_url AS "htmlUrl",
                description,
                fork,
                created_at AS "createdAt",
                updated_at AS "updatedAt",
                pushed_at AS "pushedAt",
                homepage,
                size,
                stargazers_count AS "stargazersCount",
                readme,
                watchers_count AS "watchersCount",
                forks_count AS "forksCount",
                open_issues_count AS "openIssuesCount",
                watchers,
                organization,
                release_downloads AS "releaseDownloads",
                contributors,
                contributor_count AS "contributorCount",
                bus_factor AS "busFactor",
                code_of_conduct_file AS "codeOfConductFile",
                contributing,
                security_policy AS "securityPolicy",
                issue_templates AS "issueTemplates",
                pull_request_template AS "pullRequestTemplate",
                subscribers_count AS "subscribersCount",
                affiliation_prediction_gpt5_mini AS "affiliationPredictionGpt5Mini",
                type_prediction_gpt5_mini AS "typePredictionGpt5Mini"

            FROM public.repositories_parquet
            ${whereClause}
            ORDER BY university, id
            LIMIT $${limitPlaceholder} OFFSET $${offsetPlaceholder}`,
                values,
            );
            res.json(rows);
        } catch (error) {
            next(error);
        }
    });
    return router;
}
