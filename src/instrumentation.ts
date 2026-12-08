// Runs once when the server starts.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const [feedback, interactionLog, interactionLogSettings] = await Promise.all([
    import("@/lib/feedbackStore"),
    import("@/lib/interactionLogStore"),
    import("@/lib/interactionLogSettingsStore"),
  ]);
  // In the background, so the server starts serving at once; a request that needs
  // the tables first waits for the run in progress.
  void migrateAtStartup([
    feedback.migrateFeedbackDatabase,
    interactionLog.migrateInteractionLogDatabase,
    interactionLogSettings.migrateInteractionLogSettingsDatabase,
  ]);
}

// Postgres may still be starting, so a failed run is retried for about half a minute.
// After that the first read or write that needs the tables tries again.
async function migrateAtStartup(runs: Array<() => Promise<void>>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const results = await Promise.allSettled(runs.map((run) => run()));
    const failures = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failures.length === 0) return;
    if (attempt === 10) {
      // Both interaction-log stores migrate the same tables, so a message can come twice.
      const messages = new Set(failures.map(({ reason }) => (reason instanceof Error ? reason.message : String(reason))));
      for (const message of messages) console.error(`[startup] ${message}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}
