// Where installs from before `Settings.snapshotsUrl` existed read their daily
// snapshots from — only used to migrate those installs' stored settings (see
// lib/settings.ts). New installs start with no data source at all: this app's
// URL is public, so a built-in default would show one person's portfolio to
// every visitor.
export const LEGACY_SNAPSHOTS_URL =
  'https://raw.githubusercontent.com/jaake01/investment-dashboard/data/snapshots.json';

// Quote service (see lib/chartQuotes.ts). Its CORS allowlist only covers
// jaake01.github.io and localhost, so a deployment on any other domain has to
// run its own worker and point these at it. `env` is undefined under Node,
// where the daily snapshot script imports this file.
const env = (import.meta as { env?: Record<string, string | undefined> }).env;
export const QUOTE_WORKER_URL = env?.VITE_QUOTE_WORKER_URL || 'https://my-chart-live.aa90154.workers.dev';
export const QUOTE_HISTORY_URL = env?.VITE_QUOTE_HISTORY_URL || 'https://jaake01.github.io/my-chart/data';
