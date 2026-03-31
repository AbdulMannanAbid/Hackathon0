/**
 * Email MCP Server
 *
 * Exposes email sending capabilities to Claude Code via the Model Context Protocol.
 * Uses nodemailer for SMTP transport with Gmail App Passwords.
 *
 * Tools:
 *   - send_email: Send an email via SMTP (respects DRY_RUN mode)
 *   - draft_email: Preview what would be sent without actually sending
 *
 * Security:
 *   - Zod input validation on all tool parameters
 *   - DRY_RUN mode (default: true) prevents real sends during development
 *   - Rate limiting: MAX_EMAILS_PER_HOUR (default: 10)
 *   - All actions logged to stdout for audit trail
 */

const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");
const nodemailer = require("nodemailer");
const path = require("path");

// Load env from project root
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });

// --- Configuration ---
const DRY_RUN = (process.env.DRY_RUN || "true").toLowerCase() === "true";
const MAX_EMAILS_PER_HOUR = parseInt(process.env.MAX_EMAILS_PER_HOUR || "10", 10);

// Rate limiter state
let emailsSentThisHour = 0;
let hourResetTime = Date.now() + 3600000;

function checkRateLimit() {
  if (Date.now() > hourResetTime) {
    emailsSentThisHour = 0;
    hourResetTime = Date.now() + 3600000;
  }
  if (emailsSentThisHour >= MAX_EMAILS_PER_HOUR) {
    throw new Error(
      `Rate limit exceeded: ${MAX_EMAILS_PER_HOUR} emails per hour. Try again later.`
    );
  }
}

// --- SMTP Transport ---
function createTransport() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: parseInt(process.env.SMTP_PORT || "587", 10),
    secure: false,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_APP_PASSWORD,
    },
  });
}

// --- MCP Server Setup ---
const server = new McpServer({
  name: "email-mcp",
  version: "1.0.0",
});

// Tool: send_email
server.tool(
  "send_email",
  "Send an email via Gmail SMTP. Requires human approval before calling. Respects DRY_RUN mode.",
  {
    to: z.string().email().describe("Recipient email address"),
    subject: z.string().min(1).describe("Email subject line"),
    body: z.string().min(1).describe("Email body text (plain text)"),
    cc: z.string().email().optional().describe("Optional CC recipient"),
  },
  async ({ to, subject, body, cc }) => {
    const logPrefix = DRY_RUN ? "[DRY RUN]" : "[LIVE]";

    console.error(
      `${logPrefix} send_email called: to=${to}, subject="${subject}"`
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
                message: `[DRY RUN] Would send email to ${to}`,
                details: { to, subject, body: body.substring(0, 100) + "...", cc },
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

    // Verify SMTP credentials are configured
    if (!process.env.SMTP_USER || !process.env.SMTP_APP_PASSWORD) {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              success: false,
              error:
                "SMTP credentials not configured. Set SMTP_USER and SMTP_APP_PASSWORD in .env",
            }),
          },
        ],
        isError: true,
      };
    }

    try {
      const transport = createTransport();
      const mailOptions = {
        from: process.env.SMTP_USER,
        to,
        subject,
        text: body,
      };
      if (cc) mailOptions.cc = cc;

      const info = await transport.sendMail(mailOptions);
      emailsSentThisHour++;

      console.error(
        `[LIVE] Email sent successfully: messageId=${info.messageId}`
      );

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              success: true,
              dry_run: false,
              messageId: info.messageId,
              to,
              subject,
            }),
          },
        ],
      };
    } catch (err) {
      console.error(`[ERROR] Failed to send email: ${err.message}`);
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

// Tool: draft_email
server.tool(
  "draft_email",
  "Preview an email without sending. Returns formatted draft for review.",
  {
    to: z.string().email().describe("Recipient email address"),
    subject: z.string().min(1).describe("Email subject line"),
    body: z.string().min(1).describe("Email body text (plain text)"),
    cc: z.string().email().optional().describe("Optional CC recipient"),
  },
  async ({ to, subject, body, cc }) => {
    console.error(`[DRAFT] draft_email called: to=${to}, subject="${subject}"`);

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              success: true,
              draft: true,
              preview: {
                from: process.env.SMTP_USER || "[SMTP_USER not set]",
                to,
                cc: cc || null,
                subject,
                body,
              },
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
    `Email MCP Server started (DRY_RUN=${DRY_RUN}, MAX_EMAILS_PER_HOUR=${MAX_EMAILS_PER_HOUR})`
  );
}

main().catch((err) => {
  console.error("Failed to start Email MCP Server:", err);
  process.exit(1);
});
