/**
 * Scheduler - Cron-based scheduled tasks for the AI Employee.
 *
 * Schedules:
 *   - Daily 8:00 AM: Generate daily briefing
 *   - Mon/Wed/Fri 10:00 AM: Draft LinkedIn post for approval
 *   - Sunday 8:00 PM: Generate weekly briefing
 */

const cron = require("node-cron");

class Scheduler {
  constructor(claudeRunner) {
    this.claudeRunner = claudeRunner;
    this.jobs = [];
  }

  start() {
    console.log("[Scheduler] Starting scheduled tasks...");

    // Daily briefing at 8:00 AM
    this.jobs.push(
      cron.schedule("0 8 * * *", async () => {
        console.log("[Scheduler] Triggering daily briefing...");
        const result = await this.claudeRunner.run(
          "Run the /weekly-briefing skill. Generate a briefing for recent activity."
        );
        console.log("[Scheduler] Daily briefing result:", result.success ? "OK" : result.error || result.reason);
      })
    );

    // LinkedIn post draft on Mon/Wed/Fri at 10:00 AM
    this.jobs.push(
      cron.schedule("0 10 * * 1,3,5", async () => {
        console.log("[Scheduler] Triggering LinkedIn post draft...");
        const result = await this.claudeRunner.run(
          "Run the /linkedin-post skill. Draft a LinkedIn post for approval."
        );
        console.log("[Scheduler] LinkedIn draft result:", result.success ? "OK" : result.error || result.reason);
      })
    );

    // Weekly briefing on Sunday at 8:00 PM
    this.jobs.push(
      cron.schedule("0 20 * * 0", async () => {
        console.log("[Scheduler] Triggering weekly briefing...");
        const result = await this.claudeRunner.run(
          "Run the /weekly-briefing skill. Generate a comprehensive weekly CEO briefing."
        );
        console.log("[Scheduler] Weekly briefing result:", result.success ? "OK" : result.error || result.reason);
      })
    );

    console.log("[Scheduler] Scheduled tasks:");
    console.log("  - Daily briefing: 8:00 AM every day");
    console.log("  - LinkedIn draft: 10:00 AM Mon/Wed/Fri");
    console.log("  - Weekly briefing: 8:00 PM Sunday");
  }

  stop() {
    this.jobs.forEach((job) => job.stop());
    this.jobs = [];
    console.log("[Scheduler] All scheduled tasks stopped.");
  }
}

module.exports = Scheduler;
