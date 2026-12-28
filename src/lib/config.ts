// Quote service (see lib/chartQuotes.ts). Its CORS allowlist only covers
// jaake01.github.io and localhost, so a deployment on any other domain has to
// run its own worker and point these at it.
const env = import.meta.env;
export const QUOTE_WORKER_URL = env.VITE_QUOTE_WORKER_URL || 'https://my-chart-live.aa90154.workers.dev';
export const QUOTE_HISTORY_URL = env.VITE_QUOTE_HISTORY_URL || 'https://jaake01.github.io/my-chart/data';
