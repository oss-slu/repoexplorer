// fetch the parquet file from the public UC OSPO S3 bucket
// usage: localParquet [REPO|SECR|ORGS|EACH] [--overwrite|-o]
// by default, skips fetching when a local parquet file already exists; pass --overwrite to fetch anyway
import { parseArgs } from 'util';
import { findRecentParquetInDir, getParquet } from '../utils/parquet';
import type { parqFileOpts } from '../types/scripts';

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        overwrite: { type: 'boolean', short: 'o', default: false },
    },
});
const overwrite = values.overwrite ?? false;
const modeOpts = ['REPO', 'SECR', 'ORGS', 'EACH'];
const mode = positionals[0]?.toUpperCase();
const runMode: string = modeOpts.includes(mode) ? mode : 'EACH';

const QUEUE = runMode === 'EACH' ? ['REPO', 'SECR', 'ORGS'] : [runMode];

QUEUE.forEach(async (run) => {
    console.log(`Beginning ${run} parquet fetch...`);
    const existingParq = await findRecentParquetInDir(run as parqFileOpts);
    if (existingParq) {
        if (!overwrite) {
            console.log(
                `Skipping ${run}: parquet file already exists locally (${existingParq}). Pass --overwrite to fetch anyway.`,
            );
            return;
        }
        console.log(`${run} parquet file exists locally (${existingParq}) - --overwrite passed, fetching new file`);
    }

    await getParquet(run as parqFileOpts);
});
