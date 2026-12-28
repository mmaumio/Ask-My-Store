/** Stop a production deploy early, and by name, when a setting is missing. */
if (process.env.VERCEL_ENV === "production") {
  const missing = (name) => !process.env[name]?.trim();

  const required = ["DATABASE_URL", "GOOGLE_GENERATIVE_AI_API_KEY"].filter(missing);
  if (required.length > 0) {
    console.error(
      `Missing in Vercel (Settings > Environment Variables > Production): ${required.join(", ")}`
    );
    process.exit(1);
  }
  if (missing("CRON_SECRET")) {
    console.warn("CRON_SECRET is not set, so the nightly reconcile job will be refused.");
  }
}
