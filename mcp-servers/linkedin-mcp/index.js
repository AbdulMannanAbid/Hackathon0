/**
 * LinkedIn MCP Server
 *
 * Exposes LinkedIn posting capabilities to Claude Code via MCP.
 * Uses Playwright to automate the LinkedIn web interface.
 *
 * Tools:
 *   - create_post: Post content to LinkedIn (respects DRY_RUN mode)
 *   - draft_post: Preview formatted LinkedIn post without posting
 *
 * Security:
 *   - All posts require HITL approval before this server is invoked
 *   - DRY_RUN mode (default: true) prevents real posts during development
 *   - Rate limiting: MAX_LINKEDIN_POSTS_PER_DAY (default: 3)
 *   - Persistent browser session to avoid repeated logins
 *
 * First run:
 *   Set DRY_RUN=false and LINKEDIN_EMAIL/LINKEDIN_PASSWORD in .env,
 *   then run once manually to complete LinkedIn login. The session is
 *   saved to playwright-session/ for reuse.
 */

const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const { chromium } = require("playwright");
const path = require("path");

// Load env from project root
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

// --- Configuration ---
const DRY_RUN = (process.env.DRY_RUN || "true").toLowerCase() === "true";
const MAX_POSTS_PER_DAY = parseInt(process.env.MAX_LINKEDIN_POSTS_PER_DAY || "3", 10);
const SESSION_DIR = path.resolve(__dirname, "../../playwright-session");

// Rate limiter state
let postsToday = 0;
let dayResetTime = Date.now() + 86400000;

function checkRateLimit() {
  if (Date.now() > dayResetTime) {
    postsToday = 0;
    dayResetTime = Date.now() + 86400000;
  }
  if (postsToday >= MAX_POSTS_PER_DAY) {
    throw new Error(
      `Rate limit exceeded: ${MAX_POSTS_PER_DAY} LinkedIn posts per day.`
    );
  }
}

// --- Playwright Browser Management ---
let browserContext = null;

async function getBrowserContext() {
  if (browserContext) return browserContext;

  browserContext = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: false, // Visible for first login, can set to true after
    viewport: { width: 1280, height: 720 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  });

  return browserContext;
}

async function postToLinkedIn(content) {
  const context = await getBrowserContext();
  const page = context.pages()[0] || (await context.newPage());

  // Navigate to LinkedIn feed
  await page.goto("https://www.linkedin.com/feed/", {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });

  // Check if logged in (look for feed or login page)
  const isLoggedIn = await page
    .locator('[data-test-id="feed-shared-new-post__cta-button"], .share-box-feed-entry__trigger')
    .first()
    .isVisible({ timeout: 5000 })
    .catch(() => false);

  if (!isLoggedIn) {
    // Attempt auto-login
    const email = process.env.LINKEDIN_EMAIL;
    const password = process.env.LINKEDIN_PASSWORD;

    if (!email || !password) {
      throw new Error(
        "Not logged in to LinkedIn and LINKEDIN_EMAIL/LINKEDIN_PASSWORD not set in .env. " +
          "Please log in manually first (run with DRY_RUN=false once)."
      );
    }

    await page.goto("https://www.linkedin.com/login", {
      waitUntil: "domcontentloaded",
    });
    await page.fill("#username", email);
    await page.fill("#password", password);
    await page.click('[data-litms-control-urn="login-submit"]');
    await page.waitForURL("**/feed/**", { timeout: 30000 });
  }

  // Click "Start a post" button
  const startPostBtn = page.locator(
    '[data-test-id="feed-shared-new-post__cta-button"], .share-box-feed-entry__trigger, button:has-text("Start a post")'
  );
  await startPostBtn.first().click();

  // Wait for the post editor to appear
  const editor = page.locator(
    '.ql-editor[data-placeholder], [role="textbox"][aria-label*="post"], .share-creation-state__text-editor .ql-editor'
  );
  await editor.first().waitFor({ state: "visible", timeout: 10000 });

  // Type the post content
  await editor.first().fill(content);

  // Small delay to let LinkedIn process the content
  await page.waitForTimeout(1000);

  // Click "Post" button
  const postBtn = page.locator(
    'button:has-text("Post"):not(:has-text("Repost")), button.share-actions__primary-action'
  );
  await postBtn.first().click();

  // Wait for post to be submitted
  await page.waitForTimeout(3000);

  return { success: true, message: "Post published to LinkedIn" };
}

// --- MCP Server Setup ---
const server = new McpServer({
  name: "linkedin-mcp",
  version: "1.0.0",
});

// Tool: create_post
server.tool(
  "create_post",
  "Post content to LinkedIn via browser automation. Requires prior human approval. Respects DRY_RUN mode.",
  {
    content: z
      .string()
      .min(10)
      .max(3000)
      .describe("LinkedIn post text content (100-200 words recommended)"),
    hashtags: z
      .array(z.string())
      .optional()
      .describe("Optional array of hashtags (without # prefix)"),
  },
  async ({ content, hashtags }) => {
    const logPrefix = DRY_RUN ? "[DRY RUN]" : "[LIVE]";

    // Append hashtags to content if provided
    let fullContent = content;
    if (hashtags && hashtags.length > 0) {
      const hashtagStr = hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
      fullContent = `${content}\n\n${hashtagStr}`;
    }

    console.error(
      `${logPrefix} create_post called: ${fullContent.substring(0, 80)}...`
    );

    if (DRY_RUN) {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                success: true,
                dry_run: true,
                message: "[DRY RUN] Would post to LinkedIn",
                preview: fullContent,
                char_count: fullContent.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }

    // Rate limit check
    checkRateLimit();

    try {
      const result = await postToLinkedIn(fullContent);
      postsToday++;

      console.error("[LIVE] LinkedIn post published successfully");

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              success: true,
              dry_run: false,
              message: "Post published to LinkedIn",
              char_count: fullContent.length,
            }),
          },
        ],
      };
    } catch (err) {
      console.error(`[ERROR] Failed to post to LinkedIn: ${err.message}`);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              success: false,
              error: err.message,
            }),
          },
        ],
        isError: true,
      };
    }
  }
);

// Tool: draft_post
server.tool(
  "draft_post",
  "Preview a formatted LinkedIn post without actually posting. Use for reviewing content.",
  {
    content: z.string().min(10).max(3000).describe("LinkedIn post text content"),
    hashtags: z
      .array(z.string())
      .optional()
      .describe("Optional array of hashtags"),
  },
  async ({ content, hashtags }) => {
    let fullContent = content;
    if (hashtags && hashtags.length > 0) {
      const hashtagStr = hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ");
      fullContent = `${content}\n\n${hashtagStr}`;
    }

    console.error(`[DRAFT] draft_post called: ${fullContent.substring(0, 80)}...`);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              success: true,
              draft: true,
              preview: fullContent,
              char_count: fullContent.length,
              word_count: fullContent.split(/\s+/).length,
              hashtag_count: (fullContent.match(/#\w+/g) || []).length,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

// --- Start Server ---
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(
    `LinkedIn MCP Server started (DRY_RUN=${DRY_RUN}, MAX_POSTS_PER_DAY=${MAX_POSTS_PER_DAY})`
  );
}

main().catch((err) => {
  console.error("Failed to start LinkedIn MCP Server:", err);
  process.exit(1);
});

// Cleanup on exit
process.on("exit", async () => {
  if (browserContext) {
    await browserContext.close().catch(() => {});
  }
});
