/**
 * Orchestrator - Event-driven master process for the AI Employee.
 *
 * Responsibilities:
 *   1. Watch vault/Needs_Action/ for new files → trigger Claude process-inbox
 *   2. Watch vault/Approved/ for approved actions → trigger Claude execute-approved
 *   3. Spawn and monitor Python watcher processes (Gmail + Filesystem)
 *   4. Run scheduled tasks (briefings, LinkedIn drafts)
 *   5. Health monitoring and logging
 *
 * Architecture:
 *   - Event-driven via chokidar (not polling) for vault folder changes
 *   - Single Claude process at a time via ClaudeRunner mutex
 *   - Process management for Python watchers with auto-restart
 */

const path = require("path");
const { spawn } = require("child_process");
const chokidar = require("chokidar");
const fs = require("fs");

require("dotenv").config({ path: path.resolve(__dirname, "../.env") });

const ClaudeRunner = require("./claude-runner");
const Scheduler = require("./scheduler");

const VAULT_PATH = process.env.VAULT_PATH || path.resolve(__dirname, "../vault");
const WATCHERS_DIR = path.resolve(__dirname, "../watchers");

class Orchestrator {
  constructor() {
    this.claudeRunner = new ClaudeRunner();
    this.scheduler = new Scheduler(this.claudeRunner);
    this.watchers = {};
    this.fileWatchers = {};
    this.running = true;

    // Debounce queue for vault events
    this.pendingNeedsAction = false;
    this.pendingApproved = false;
    this.debounceMs = 3000; // Wait 3s for batch of files before triggering Claude
  }

  async start() {
    console.log("=".repeat(60));
    console.log("  AI Employee Orchestrator");
    console.log(`  Vault: ${VAULT_PATH}`);
    console.log(`  Time: ${new Date().toISOString()}`);
    console.log("=".repeat(60));

    // 1. Start vault folder watchers (event-driven)
    this._watchNeedsAction();
    this._watchApproved();

    // 2. Start Python watchers as child processes
    this._startPythonWatchers();

    // 3. Start scheduled tasks
    this.scheduler.start();

    // 4. Health monitoring loop
    this._startHealthMonitor();

    // Graceful shutdown
    process.on("SIGINT", () => this.stop());
    process.on("SIGTERM", () => this.stop());

    console.log("\n[Orchestrator] All systems online. Waiting for events...\n");
  }

  /**
   * Watch vault/Needs_Action/ for new .md files.
   * Triggers Claude process-inbox skill when new items arrive.
   */
  _watchNeedsAction() {
    const watchPath = path.join(VAULT_PATH, "Needs_Action");

    const watcher = chokidar.watch(watchPath, {
      ignored: /(^|[\/\\])\../, // Ignore dotfiles
      persistent: true,
      ignoreInitial: true, // Don't process existing files on startup
      awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 200 },
    });

    watcher.on("add", (filePath) => {
      if (!filePath.endsWith(".md")) return;
      console.log(`[NeedsAction] New file detected: ${path.basename(filePath)}`);

      // Debounce: wait for batch of files before triggering Claude
      if (!this.pendingNeedsAction) {
        this.pendingNeedsAction = true;
        setTimeout(async () => {
          this.pendingNeedsAction = false;
          console.log("[NeedsAction] Triggering Claude process-inbox skill...");
          const result = await this.claudeRunner.run(
            "Run the /process-inbox skill. Triage all items in vault/Needs_Action/."
          );
          if (result.skipped) {
            console.log(`[NeedsAction] Skipped: ${result.reason}`);
          } else if (result.success) {
            console.log("[NeedsAction] Processing complete.");
          } else {
            console.error(`[NeedsAction] Failed: ${result.error}`);
          }
        }, this.debounceMs);
      }
    });

    this.fileWatchers.needsAction = watcher;
    console.log(`[Orchestrator] Watching: ${watchPath}`);
  }

  /**
   * Watch vault/Approved/ for files moved by human.
   * Triggers Claude execute-approved skill.
   */
  _watchApproved() {
    const watchPath = path.join(VAULT_PATH, "Approved");

    const watcher = chokidar.watch(watchPath, {
      ignored: /(^|[\/\\])\../,
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 1000, pollInterval: 200 },
    });

    watcher.on("add", (filePath) => {
      if (!filePath.endsWith(".md")) return;
      console.log(`[Approved] File approved: ${path.basename(filePath)}`);

      // Debounce
      if (!this.pendingApproved) {
        this.pendingApproved = true;
        setTimeout(async () => {
          this.pendingApproved = false;
          console.log("[Approved] Triggering Claude execute-approved skill...");
          const result = await this.claudeRunner.run(
            "Run the /execute-approved skill. Process all files in vault/Approved/."
          );
          if (result.skipped) {
            console.log(`[Approved] Skipped: ${result.reason}`);
          } else if (result.success) {
            console.log("[Approved] Execution complete.");
          } else {
            console.error(`[Approved] Failed: ${result.error}`);
          }
        }, this.debounceMs);
      }
    });

    this.fileWatchers.approved = watcher;
    console.log(`[Orchestrator] Watching: ${watchPath}`);
  }

  /**
   * Spawn Python watcher processes and monitor them.
   */
  _startPythonWatchers() {
    const uvPath = "python";
    const args = ["-m", "uv", "run", "start_watchers.py"];

    console.log("[Orchestrator] Starting Python watchers...");

    const child = spawn(uvPath, args, {
      cwd: WATCHERS_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    child.stdout.on("data", (data) => {
      const text = data.toString().trim();
      if (text) console.log(`[Watchers] ${text}`);
    });

    child.stderr.on("data", (data) => {
      const text = data.toString().trim();
      if (text) console.error(`[Watchers] ${text}`);
    });

    child.on("exit", (code, signal) => {
      console.error(
        `[Watchers] Process exited (code=${code}, signal=${signal})`
      );
      if (this.running) {
        console.log("[Watchers] Restarting in 5 seconds...");
        setTimeout(() => {
          if (this.running) this._startPythonWatchers();
        }, 5000);
      }
    });

    this.watchers.python = child;
    console.log(`[Orchestrator] Python watchers started (PID: ${child.pid})`);
  }

  /**
   * Periodic health check for all components.
   */
  _startHealthMonitor() {
    setInterval(() => {
      const status = {
        timestamp: new Date().toISOString(),
        claude: this.claudeRunner.getStatus(),
        pythonWatchers: this.watchers.python
          ? { alive: !this.watchers.python.killed, pid: this.watchers.python.pid }
          : { alive: false },
        vaultWatchers: {
          needsAction: !!this.fileWatchers.needsAction,
          approved: !!this.fileWatchers.approved,
        },
      };

      // Log health status every 5 minutes
      console.log(`[Health] ${JSON.stringify(status)}`);
    }, 300000); // Every 5 minutes
  }

  /**
   * Graceful shutdown of all components.
   */
  stop() {
    console.log("\n[Orchestrator] Shutting down...");
    this.running = false;

    // Stop scheduler
    this.scheduler.stop();

    // Stop file watchers
    Object.values(this.fileWatchers).forEach((w) => w.close());

    // Kill Python watchers
    if (this.watchers.python && !this.watchers.python.killed) {
      this.watchers.python.kill("SIGTERM");
    }

    console.log("[Orchestrator] Shutdown complete. Goodbye.");
    process.exit(0);
  }
}

// --- Entry Point ---
const orchestrator = new Orchestrator();
orchestrator.start().catch((err) => {
  console.error("Orchestrator failed to start:", err);
  process.exit(1);
});
