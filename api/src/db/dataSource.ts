import { query } from './connect';
import type { AppDataSource } from '../types/AppDataSource';
import type { repoData, secrData, orgsData } from '../types/appData';
import { toCamel } from '../utils/strings';
import { filterData } from '../utils/filter';
import { FILTERABLE_ORGS_FIELDS, FILTERABLE_REPO_FIELDS } from '../consts';
import { buildOrgsFilterClauses, buildRepoFilterClauses, toWhereClause } from './sqlFilters';
import sampleRepoData from '../../data/sample/sampleRepoData.json';
import sampleSecrData from '../../data/sample/sampleSecrData.json';
import sampleOrgsData from '../../data/sample/sampleOrgsData.json';

export function mapRowToCamelCase<T>(row: Record<string, unknown>): T {
    const newObj: Record<string, unknown> = {};
    for (const key in row) {
        const camelKey = toCamel(key);
        let value = row[key];

        if (typeof value === 'string' && /^-?\d+$/.test(value)) {
            const parsedNum = Number(value);

            if (Number.isSafeInteger(parsedNum)) {
                value = parsedNum;
            }
        }

        newObj[camelKey] = value;
    }
    return newObj as T;
}

const REPOS_LIMIT = 10_000_000;
const PRIORITY_OWNERS = `('oss-slu', 'UC_OSPO_Network')`;

export class PostgresDataSource implements AppDataSource {
    // Concurrent identical queries (e.g. the dashboard firing one request per chart with the same
    // filters) share a single in-flight promise instead of each loading its own copy of the rows.
    // Entries are removed as soon as the query settles, so this never serves stale data.
    private inFlightQueries = new Map<string, Promise<unknown[]>>();

    private sharedQuery<T>(sql: string, values: unknown[]): Promise<T[]> {
        const key = JSON.stringify([sql, values]);
        const existing = this.inFlightQueries.get(key);
        if (existing) {
            return existing as Promise<T[]>;
        }

        const pending = query<Record<string, unknown>>(sql, values)
            .then((result) => result.rows.map((row) => mapRowToCamelCase<T>(row)))
            .finally(() => this.inFlightQueries.delete(key));

        this.inFlightQueries.set(key, pending);
        return pending;
    }

    // Filters are applied in Postgres so only matching rows are ever loaded into Node.
    async getRepoData(filters: Record<string, unknown> = {}): Promise<repoData[]> {
        const values: unknown[] = [];
        const clauses = buildRepoFilterClauses(filters, values);
        const filterSql = clauses.length ? ` AND ${clauses.join(' AND ')}` : '';

        return this.sharedQuery<repoData>(
            `
            SELECT * FROM repositories_parquet
            WHERE owner IN ${PRIORITY_OWNERS}${filterSql}
            UNION (
                SELECT * FROM repositories_parquet
                WHERE owner NOT IN ${PRIORITY_OWNERS}${filterSql}
                ORDER BY stargazers_count DESC LIMIT ${REPOS_LIMIT}
            )
        `,
            values,
        );
    }

    async getSecrData(): Promise<secrData[]> {
        return this.sharedQuery<secrData>('SELECT * FROM security_parquet', []);
    }

    async getOrgsData(filters: Record<string, unknown> = {}): Promise<orgsData[]> {
        const values: unknown[] = [];
        const whereClause = toWhereClause(buildOrgsFilterClauses(filters, values));

        return this.sharedQuery<orgsData>(`SELECT * FROM organizations_parquet ${whereClause}`.trim(), values);
    }
}

export class JsonDataSource implements AppDataSource {
    async getRepoData(filters?: Record<string, unknown>): Promise<repoData[]> {
        const rows = sampleRepoData as repoData[];
        return filters ? filterData(rows, filters, FILTERABLE_REPO_FIELDS) : rows;
    }

    async getSecrData(): Promise<secrData[]> {
        return sampleSecrData as secrData[];
    }

    async getOrgsData(filters?: Record<string, unknown>): Promise<orgsData[]> {
        const rows = sampleOrgsData as orgsData[];
        return filters ? filterData(rows, filters, FILTERABLE_ORGS_FIELDS) : rows;
    }
}
