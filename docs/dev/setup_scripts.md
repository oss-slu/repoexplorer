# Scripts for developers
## Backend
- ### Download UC OSPO parquet file locally
    - */api/src/scripts/localParquet.ts*
    ```
    # (from project root)
    cd api
    npx tsx src/scripts/localParquet.ts
    ```
    - Creates /api/data directory and downloads the parquet files from the public UC USPO S3 buckets

- ### create a new type with the columns in the parquet file 
    - */api/src/scripts/parquetColsToType.ts*
    ```
    # (from project root)
    cd api
    npx tsx src/scripts/parquetColsToType.ts >> src/types/parquetData.ts
    ```
- ### convert parquet data to array of parquetData types, save as json in api/data/sample
    - */api/src/scripts/parqToObjs.ts*
    ```
    # (from project root)
    cd api
    npx tsx src/scripts/parqToObjs.ts
    ```

- ### Import parquet data into PostgreSQL
    - */api/src/scripts/insertParquet.ts*
    - Imports repository, security, and organization data into the PostgreSQL parquet tables.
    - Supports the `--sample` flag to import a smaller dataset for local development and testing.
    - Make sure the PostgreSQL database is running before executing this script.

- ### Refresh aggregated dashboard data
    - */api/src/scripts/refreshAggregatedData.ts*
    - Generates and saves aggregated dashboard data in PostgreSQL so that the API does not need to recalculate it for every unfiltered request.
    - Updates the following snapshot tables:
        - `api_overview`
        - `api_impact`
        - `api_sustainability`
        - `api_security`
        - `api_organizations`
    - Make sure the PostgreSQL database is running, the snapshot tables exist, and the parquet data has been imported before running this script.
    ```bash
    # (from project root)
    (
      set -a
      source .env
      set +a
      export PGHOST=127.0.0.1
      cd api
      npx jiti src/scripts/refreshAggregatedData.ts
    )
    ```
    - Run this script after importing new parquet data or updating the underlying data to keep the saved snapshots up to date.
    - Unfiltered API requests use the saved snapshots, while requests with active filters continue to calculate aggregated data dynamically.
    - See [Database Setup](database.md) for information on creating the snapshot tables.