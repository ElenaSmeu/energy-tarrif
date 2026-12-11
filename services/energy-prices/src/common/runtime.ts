/** In-process cron runs everywhere except on Vercel, where Vercel Cron drives ingestion. */
export function schedulingEnabled(env: NodeJS.ProcessEnv): boolean {
  return !env.VERCEL;
}
