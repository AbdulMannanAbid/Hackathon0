---
name: process-inbox
description: When triggered, triage all .md files in vault/Needs_Action/. Classify each by priority using Company_Handbook.md rules. For simple items, move directly to Done. For complex items, invoke create-plan. For items needing external action, create approval requests in Pending_Approval. Always update Dashboard.md when done.
---

## Goal

Process every unhandled item in `vault/Needs_Action/` and route it to the correct destination.

## Inputs

- All `.md` files in `vault/Needs_Action/`
- `vault/Company_Handbook.md` (approval matrix + priority rules)

## Outputs

- Simple items: moved to `vault/Done/` with status update
- Complex items: `vault/Plans/PLAN_{objective}_{date}.md` created
- Action items: `vault/Pending_Approval/APPROVAL_{action}_{target}_{date}.md` created
- `vault/Dashboard.md`: updated with current state
- `vault/Logs/{date}.json`: append entry for each processed item

## Processing Logic

1. Read `vault/Company_Handbook.md` to load priority rules and approval matrix
2. List all `.md` files in `vault/Needs_Action/` (ignore `.gitkeep`)
3. For each file:
   a. Parse YAML frontmatter for `type`, `priority`, `from`, `subject`
   b. If frontmatter missing or malformed, treat as P2 with `type: unknown`
   c. Classify priority using keyword matching from Company_Handbook.md
   d. Route based on type and complexity:
      - **Simple read/archive**: Move directly to `vault/Done/`
      - **Multi-step task**: Invoke `/create-plan` skill with the file path
      - **Needs external action** (send email, post, etc.): Create approval file in `vault/Pending_Approval/`
   e. Append a log entry to `vault/Logs/{YYYY-MM-DD}.json`
4. Update `vault/Dashboard.md`:
   - Refresh "Pending Actions" table
   - Add entries to "Recent Activity" (keep last 20 only)
   - Update "Metrics" counts

## Approval File Format

When creating an approval request, write to `vault/Pending_Approval/APPROVAL_{action}_{target}_{date}.md`:

```markdown
---
type: approval_request
action: send_email
target: recipient@example.com
created: {ISO timestamp}
expires: {+24 hours}
status: pending
params:
  to: recipient@example.com
  subject: "Subject line"
  body: "Email body text"
---

## Action Preview
**Action**: Send email to recipient@example.com
**Subject**: Subject line
**Body Preview**: Email body text...

## Instructions
- Move to `/Approved/` to execute this action
- Move to `/Rejected/` to cancel
- Expires in 24 hours
```

## Log Entry Format

Append to `vault/Logs/{YYYY-MM-DD}.json` (create file with `[]` if it doesn't exist):

```json
{
  "timestamp": "ISO-8601",
  "action_type": "inbox_triage",
  "actor": "claude_code",
  "skill": "process-inbox",
  "source_file": "filename.md",
  "classification": "P0|P1|P2|P3",
  "routing": "done|plan|approval",
  "result": "success|error",
  "error": null
}
```

## Constraints

- Never skip an item - process all or log why one was skipped
- Never execute send/post actions directly - always route through Pending_Approval
- If an item is ambiguous, create an approval request with `status: needs_clarification`
- Only process files that exist when you start - don't chase newly arriving files

## Gotchas

- Files may arrive mid-processing (watcher is async). Only process files that existed when you started - don't chase newly arriving files in the same cycle.
- Some .md files may have malformed or missing frontmatter. Treat them as P2 with `type: unknown`.
- Dashboard.md can grow large. Only keep the last 20 entries in "Recent Activity". The Logs folder is the real audit trail.
- The Logs JSON file might not exist yet. Create it with an empty array `[]` before appending.
- If a file has `retry: true` in frontmatter, it failed previously. Log this and still process it normally.
