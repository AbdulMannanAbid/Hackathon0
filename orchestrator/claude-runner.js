/**
 * Claude Runner - Wrapper for invoking Claude Code as a child process.
 *
 * Implements:
 *   - Mutex: only one Claude process at a time (prevents concurrent vault writes)
 *   - Timeout: 120s kill timer for hung processes
 *   - Rate limiting: MAX_CLAUDE_CALLS_PER_HOUR (default: 30)
 *   - Circuit breaker: stops calling after 3 consecutive failures (5-min cooldown)
 *   - JSON output parsing from Claude's --output-format json
 */

const { execFile } = require("child_process");
const path = require("path");

const PROJECT_ROOT = path.resolve(__dirname, "..");
const MAX_CALLS_PER_HOUR = parseInt(process.env.MAX_CLAUDE_CALLS_PER_HOUR || "30", 10);
const TIMEOUT_MS = 120000; // 2 minutes

// Circuit breaker settings
const CB_FAILURE_THRESHOLD = 3;
const CB_COOLDOWN_MS = 300000; // 5 minutes

class ClaudeRunner {
  constructor() {
    this.mutex = false;
    this.callCount = 0;
    this.hourResetTime = Date.now() + 3600000;

    // Circuit breaker state
    this.consecutiveFailures = 0;
    this.circuitOpen = false;
    this.circuitOpenUntil = 0;
  }

  /**
   * Invoke Claude Code with a prompt.
   * @param {string} prompt - The prompt to send to Claude
   * @returns {Promise<{success: boolean, result?: any, skipped?: boolean, reason?: string, error?: string}>}
   */
  async run(prompt) {
    // Check circuit breaker
    if (this.circuitOpen) {
      if (Date.now() > this.circuitOpenUntil) {
        console.log("[ClaudeRunner] Circuit half-open: attempting test call...");
        this.circuitOpen = false;
      } else {
        const remainingSec = Math.ceil((this.circuitOpenUntil - Date.now()) / 1000);
        return {
          skipped: true,
          reason: `circuit_breaker_open (${remainingSec}s remaining)`,
        };
      }
    }

    // Check mutex
    if (this.mutex) {
      return { skipped: true, reason: "another_claude_process_running" };
    }

    // Check rate limit
    if (Date.now() > this.hourResetTime) {
      this.callCount = 0;
      this.hourResetTime = Date.now() + 3600000;
    }
    if (this.callCount >= MAX_CALLS_PER_HOUR) {
      return { skipped: true, reason: "rate_limit_exceeded" };
    }

    this.mutex = true;
    const startTime = Date.now();

    try {
      const result = await this._executeClaudeProcess(prompt);
      this.callCount++;
      this.consecutiveFailures = 0; // Reset circuit breaker on success

      const durationMs = Date.now() - startTime;
      console.log(
        `[ClaudeRunner] Completed in ${durationMs}ms (${this.callCount}/${MAX_CALLS_PER_HOUR} calls this hour)`
      );

      return { success: true, result, durationMs };
    } catch (err) {
      this.consecutiveFailures++;
      console.error(
        `[ClaudeRunner] Failed (${this.consecutiveFailures}/${CB_FAILURE_THRESHOLD}): ${err.message}`
      );

      // Trip circuit breaker
      if (this.consecutiveFailures >= CB_FAILURE_THRESHOLD) {
        this.circuitOpen = true;
        this.circuitOpenUntil = Date.now() + CB_COOLDOWN_MS;
        console.error(
          `[ClaudeRunner] Circuit breaker OPEN — pausing for ${CB_COOLDOWN_MS / 1000}s`
        );
      }

      return { success: false, error: err.message };
    } finally {
      this.mutex = false;
    }
  }

  /**
   * Execute Claude Code CLI as a child process.
   * @private
   */
  _executeClaudeProcess(prompt) {
    return new Promise((resolve, reject) => {
      const args = [
        "-p",
        prompt,
        "--output-format",
        "json",
        "--cwd",
        PROJECT_ROOT,
      ];

      const child = execFile("claude", args, {
        timeout: TIMEOUT_MS,
        maxBuffer: 1024 * 1024 * 5, // 5MB output buffer
        windowsHide: true,
      }, (error, stdout, stderr) => {
        if (error) {
          if (error.killed) {
            reject(new Error(`Claude process timed out after ${TIMEOUT_MS / 1000}s`));
          } else {
            reject(new Error(`Claude process failed: ${error.message}`));
          }
          return;
        }

        // Try to parse JSON output
        try {
          const result = JSON.parse(stdout);
          resolve(result);
        } catch {
          // If not valid JSON, return raw stdout
          resolve({ raw: stdout.trim() });
        }
      });

      // Log stderr for debugging (Claude Code writes status info to stderr)
      if (child.stderr) {
        child.stderr.on("data", (data) => {
          // Only log non-empty stderr
          const text = data.toString().trim();
          if (text) {
            console.error(`[Claude stderr] ${text.substring(0, 200)}`);
          }
        });
      }
    });
  }

  /**
   * Get current runner status for health monitoring.
   */
  getStatus() {
    return {
      busy: this.mutex,
      callsThisHour: this.callCount,
      maxCallsPerHour: MAX_CALLS_PER_HOUR,
      circuitBreakerOpen: this.circuitOpen,
      consecutiveFailures: this.consecutiveFailures,
    };
  }
}

module.exports = ClaudeRunner;
