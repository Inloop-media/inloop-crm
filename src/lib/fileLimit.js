// The biggest file the CRM takes in chat, tasks, requirements, briefs, assets and the library. Used by the browser and
// the server. Supabase must allow it too: Storage settings (whole project) and the lead-docs bucket.
export const MAX_FILE_MB = 200;
export const MAX_FILE = MAX_FILE_MB * 1024 * 1024;
