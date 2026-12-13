// import this in scripts/main rather than dotenv/config, prevents from needing to pass --env-file when running

import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

config({
    path: [here('../.env'), here('../../.env')],
    quiet: true,
});