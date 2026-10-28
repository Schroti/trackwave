import { config } from 'dotenv'

// Imported first by index.ts so every module sees the variables when it is evaluated.
// The dev server runs inside server/, while the documented .env lives in the project root;
// in Docker the variables come from env_file and neither file exists.
config({ path: ['.env', '../.env'], quiet: true })
