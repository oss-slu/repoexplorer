# Data Source Documentation

## Overview

The API supports two data sources: sample JSON files and PostgreSQL. Both implementations use a shared `AppDataSource` interface, allowing the API to retrieve data without depending on a specific data source.

## Data Source Interface

The `AppDataSource` interface is defined in `api/src/types/AppDataSource.ts` and includes three methods:

- `getRepoData()` - Retrieves repository data.
- `getSecrData()` - Retrieves security data.
- `getOrgsData()` - Retrieves organization data.

All three methods return the same data types regardless of which data source is selected.

## Data Source Implementations

### JsonDataSource

The `JsonDataSource` class in `api/src/db/dataSource.ts` retrieves repository, security, and organization data from the sample JSON files.

This is the default data source and does not require a PostgreSQL connection.

### PostgresDataSource

The `PostgresDataSource` class in `api/src/db/dataSource.ts` retrieves data from the PostgreSQL database using the following tables:

- `repositories_parquet` - Repository data
- `security_parquet` - Security data
- `organizations_parquet` - Organization data

The implementation converts PostgreSQL column names from snake_case to camelCase to match the API's existing data types. Numeric values are also converted where applicable.

When retrieving repository data, `PostgresDataSource` includes repositories owned by `oss-slu` and `UC_OSPO_Network`, along with up to 10,000 additional repositories ordered by star count. Security and organization data are retrieved from their corresponding tables without this limit.

## Selecting a Data Source

The API uses the `DATA_SOURCE` environment variable to select which implementation to use.

- `json` - Uses sample JSON files (default).
- `postgres` - Uses PostgreSQL.

To run the API with PostgreSQL using Docker Compose:

```bash
DATA_SOURCE=postgres docker compose up -d --build api
```

To run the API with the default JSON data source:

```bash
DATA_SOURCE=json docker compose up -d --build api
```

These commands can be run from the repository root. PostgreSQL must be running and contain the required data when using `DATA_SOURCE=postgres`.

## Database Connection

The PostgreSQL connection is managed in `api/src/db/connect.ts`.

The connection uses PostgreSQL environment variables (`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, and `PGDATABASE`) and a shared connection pool.

The connection pool includes limits and timeouts to manage database connections.

## API Routes

The following API routes use the selected data source:

- `/overview`
- `/impact`
- `/security`
- `/sustainability`
- `/organization`
- `/organization/organizations`

These routes work with either JSON or PostgreSQL without requiring changes to their data-processing logic.

## Aggregated Dashboard Data

When PostgreSQL is selected as the data source, the API can retrieve precomputed dashboard responses from the following snapshot table:

- `api_snapshots` (stores one row per dashboard: `overview`, `impact`, `sustainability`, `security`, `organizations`)

Unfiltered dashboard requests use the saved snapshots when available. Requests with active filters continue to retrieve and process the underlying data dynamically.

If a snapshot table exists but does not contain a saved response, the API calculates the response dynamically. The JSON data source continues to work without using the snapshot table.

The snapshots are generated using the `refreshAggregatedData.ts` script and should be refreshed whenever the underlying data or aggregation logic changes.

For more information, see the [API Database Connection](db.md) and [Developer Setup Scripts](setup_scripts.md).

## Testing

Unit tests are included for both data-source implementations, the database connection, and the API routes.

To run the API tests from the repository root:

```bash
cd api
npm test -- --runInBand
```

The API endpoints can also be tested with PostgreSQL by starting the API with `DATA_SOURCE=postgres` and sending requests to the endpoints.

## Summary

The shared data-source interface allows the API to switch between sample JSON files and PostgreSQL while keeping the existing API routes and data types consistent. This makes it easier to change or extend the data source without modifying the downstream application logic.