// This entry point must be safe to import from a browser bundle.
export const maxPasswordLength = 1024;

export const analyticsLimits = {
  ANALYTICS_RETENTION_DAYS: [365, 3650],
  ANALYTICS_CONSENT_DAYS: [365, 400],
  ANALYTICS_CONSENT_VERSION: [1, 2147483647],
  ANALYTICS_STORAGE_BUDGET_MB: [250, 1048576],
} as const;

export function analyticsSetting(
  name: keyof typeof analyticsLimits,
  env: Readonly<Record<string, string | undefined>>,
  override?: number,
) {
  const [fallback, max] = analyticsLimits[name];
  const value = override ?? (env[name] ? Number(env[name]) : fallback);
  if (!Number.isSafeInteger(value) || value < 1 || value > max)
    throw new RangeError(`Expected ${name} between 1 and ${max}`);
  return value;
}
