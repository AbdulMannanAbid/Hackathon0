# Personal AI Employee - Project Context

## Architecture

Local-first autonomous agent: Python Watchers (perception) -> Obsidian Vault (memory) -> Claude Code (reasoning) -> MCP Servers (action) -> HITL Gate (safety)

## Vault Location

All vault files are in ./vault/

## Folder Contract

| Folder | Purpose | Who Writes | Who Reads |
|--------|---------|------------|-----------|
| /Inbox/ | Raw file drops from user | User | Filesystem Watcher |
| /Needs_Action/ | Structured items awaiting processing | Watchers | Claude (process-inbox skill) |
| /Plans/ | Multi-step action plans with checkboxes | Claude (create-plan skill) | User, Claude |
| /Pending_Approval/ | Actions awaiting human review | Claude | User |
| /Approved/ | Human-approved actions | User | Claude (execute-approved skill) |
| /Rejected/ | Human-rejected actions (logged) | User | Claude (logs rejection) |
| /Done/ | Completed task archive | Claude | Weekly briefing skill |
| /Logs/ | JSON audit trail | Claude | Briefing skill, User |
| /Briefings/ | Generated reports | Claude | User |

## File Naming

- `EMAIL_{sender}_{YYYY-MM-DD}.md`
- `FILE_{original_name}_{YYYY-MM-DD}.md`
- `PLAN_{objective}_{YYYY-MM-DD}.md`
- `APPROVAL_{action}_{target}_{YYYY-MM-DD}.md`
- `LINKEDIN_{topic}_{YYYY-MM-DD}.md`
- `{YYYY-MM-DD}.json` (logs)

## Rules (Non-Negotiable)

1. ALWAYS read Company_Handbook.md before any action
2. NEVER send emails or post without file in /Approved/
3. ALWAYS update Dashboard.md after every action cycle
4. ALWAYS append to /Logs/{date}.json after every action
5. For multi-step tasks, create Plan.md BEFORE executing
6. On error: log it, skip the item, continue with next - never crash the cycle
