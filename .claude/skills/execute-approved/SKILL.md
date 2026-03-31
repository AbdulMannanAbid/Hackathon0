---
name: execute-approved
description: Process files in vault/Approved/. Parse each file's frontmatter to determine action type, execute via the appropriate MCP tool (email-mcp or linkedin-mcp), log the result to vault/Logs/, move the file to vault/Done/, and update Dashboard.md. If execution fails, move to vault/Needs_Action/ with error details for retry.
---

## Goal

Execute every approved action reliably, log everything, and clean up.

## Inputs

- All `.md` files in `vault/Approved/` (ignore `.gitkeep`)

## Processing Logic

1. List all `.md` files in `vault/Approved/`
2. For each file:
   a. Read and parse YAML frontmatter
   b. Check `expires` field - if past expiry, move to `vault/Rejected/` with reason "expired" and skip
   c. Determine action type from `action` field
   d. Execute via appropriate MCP tool:
      - `action: send_email` -> Use email-mcp `send_email` tool
      - `action: linkedin_post` -> Use linkedin-mcp `create_post` tool
   e. On success: move file to `vault/Done/`
   f. On failure: move file back to `vault/Needs_Action/` with `retry: true` added to frontmatter
   g. Append log entry to `vault/Logs/{date}.json`
3. Update `vault/Dashboard.md` with results

## Action Execution Details

### send_email

Extract parameters from file frontmatter `params` field:
- `to`: recipient email address
- `subject`: email subject line
- `body`: email body text
- `cc`: (optional) CC recipient

Call the email-mcp `send_email` tool with these parameters.

### linkedin_post

Extract content from the "LinkedIn Post Draft" section of the file body (between the `## LinkedIn Post Draft` header and the next `##` header).

Call the linkedin-mcp `create_post` tool with:
- `content`: the post text including hashtags

## Log Entry Format

```json
{
  "timestamp": "ISO-8601",
  "action_type": "send_email|linkedin_post",
  "actor": "claude_code",
  "skill": "execute-approved",
  "target": "recipient or linkedin_feed",
  "parameters": { "subject": "..." },
  "approval_status": "approved",
  "result": "success|failure",
  "duration_ms": 0,
  "error": null
}
```

## After Processing All Files

Update `vault/Dashboard.md`:
- Add each action to "Recent Activity" table
- Update "Metrics" counts
- Refresh "Pending Actions" table

## Constraints

- Process files one at a time, in order of creation date (oldest first)
- If one file fails, log the error and continue with the next file
- Never retry send_email automatically - failed sends go back to Needs_Action for human review
- Never execute an expired approval - move to Rejected with reason

## Gotchas

- If MCP server is unavailable (tool call fails), log the error and move the file back to Needs_Action. Don't block processing of other approved items.
- Check the `expires` field in frontmatter. If past expiry, move to `vault/Rejected/` with reason "expired" - never execute stale approvals.
- NEVER retry send_email automatically. Failed sends go back to Needs_Action for human review.
- The `params` field in frontmatter contains the action parameters. If it's missing, try to extract params from the file body.
- Some files may have been manually created by the user (not by Claude). Handle gracefully even if format is slightly different.
