import type { repoData, secrData, orgsData } from './appData';

export interface AppDataSource {
    // Returns repository rows, optionally narrowed by request query filters
    // (keys/modes defined by FILTERABLE_REPO_FIELDS).
    getRepoData(filters?: Record<string, unknown>): Promise<repoData[]>;
    getSecrData(): Promise<secrData[]>;
    // Returns organization rows, optionally narrowed by request query filters
    // (keys/modes defined by FILTERABLE_ORGS_FIELDS).
    getOrgsData(filters?: Record<string, unknown>): Promise<orgsData[]>;
}
