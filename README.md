# Personal AI Employee

> Your life on autopilot. Local-first, agent-driven, human-in-the-loop.

![Python](https://img.shields.io/badge/Python-3.13+-blue?logo=python)
![Node.js](https://img.shields.io/badge/Node.js-24+-green?logo=node.js)
![Claude Code](https://img.shields.io/badge/Claude_Code-Pro-purple?logo=anthropic)
![MCP](https://img.shields.io/badge/MCP-1.0-orange)
![Tier](https://img.shields.io/badge/Hackathon_Tier-Silver-silver)

## What Is This?

An autonomous **Digital FTE** (Full-Time Equivalent) that proactively manages your personal email, filesystem tasks, and LinkedIn presence. Built for the [Panaversity Hackathon 0](https://panaversity.org/hackathons), it uses **Claude Code** as the reasoning engine and **Obsidian** as a local-first dashboard and memory system.

Instead of waiting for commands, this AI Employee **perceives** (watchers), **reasons** (Claude Code + Agent Skills), **plans** (Plan.md generation), and **acts** (MCP servers) — all gated by **human-in-the-loop** approval for sensitive actions.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    EXTERNAL SOURCES                         │
│          Gmail API          │       Local Filesystem        │
└──────────┬──────────────────┴──────────────┬────────────────┘
           │                                 │
           ▼                                 ▼
┌─────────────────────────────────────────────────────────────┐
│              PERCEPTION LAYER (Python Watchers)             │
│    gmail_watcher.py (polls every 2min)                      │
│    filesystem_watcher.py (event-driven via watchdog)        │
│    Output: Structured .md files → vault/Needs_Action/       │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              OBSIDIAN VAULT (Local Markdown)                │
│  Dashboard.md │ Company_Handbook.md │ Business_Goals.md     │
│  /Needs_Action │ /Plans │ /Pending_Approval │ /Done │ /Logs │
└──────────────────────────┬──────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────┐
│         REASONING LAYER (Claude Code + Agent Skills)        │
│  process-inbox │ create-plan │ weekly-briefing              │
│  linkedin-post │ execute-approved                           │
│  Read → Think → Plan → Write → Request Approval            │
└──────────────────────────┬──────────────────────────────────┘
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
┌──────────────────────┐  ┌──────────────────────────────────┐
│  HUMAN-IN-THE-LOOP   │  │      ACTION LAYER (MCP)          │
│  Review in Obsidian  │──│  email-mcp (nodemailer/SMTP)     │
│  Move to /Approved/  │  │  linkedin-mcp (Playwright)       │
└──────────────────────┘  └──────────────────────────────────┘
                                        │
                                        ▼
┌─────────────────────────────────────────────────────────────┐
│              ORCHESTRATION LAYER (Node.js)                  │
│  Event-driven (chokidar) │ Scheduler (node-cron)           │
│  Claude Runner (mutex + circuit breaker + rate limiter)     │
│  Python Watcher Manager (auto-restart on crash)             │
└─────────────────────────────────────────────────────────────┘
```

## Features

- **Gmail monitoring** with priority classification (P0-P3) based on keyword rules
- **Filesystem drop-folder** for instant task creation (drop file into vault/Inbox)
- **LinkedIn auto-posting** via Playwright with HITL approval gate
- **5 Agent Skills** for autonomous reasoning (SKILL.md files with Gotchas sections)
- **Event-driven orchestrator** using chokidar (not polling) for instant response
- **Human-in-the-loop** approval workflow for all sensitive actions
- **Circuit breaker** pattern prevents wasting API credits on failures
- **Full audit logging** to vault/Logs/ in structured JSON format
- **DRY_RUN mode** (default) for safe development and testing

## Quick Start

### Prerequisites

- **Python** 3.13+ with [uv](https://docs.astral.sh/uv/)
- **Node.js** 24+ LTS
- **Claude Code** Pro subscription
- **Obsidian** v1.10.6+ (free)
- **Gmail API** credentials (Google Cloud Console)

### 1. Clone & Install

```bash
git clone https://github.com/YOUR_USERNAME/personal-ai-employee.git
cd personal-ai-employee

# Node.js dependencies
npm install
cd mcp-servers/email-mcp && npm install && cd ../..
cd mcp-servers/linkedin-mcp && npm install && npx playwright install chromium && cd ../..

# Python dependencies
cd watchers && pip install uv && uv sync && cd ..
```

### 2. Configure Environment

```bash
cp .env.example .env
# Edit .env with your credentials (see Configuration section below)
```

### 3. Gmail API Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project → Enable **Gmail API**
3. Create **OAuth 2.0 credentials** (Desktop application type)
4. Download `credentials.json` → place in `watchers/` directory
5. First run will open browser for OAuth consent

### 4. Open Vault in Obsidian

Open Obsidian → "Open folder as vault" → select `vault/` directory

### 5. Start the System

```bash
# Start everything (orchestrator + watchers + scheduler)
npm start

# Or start watchers separately
npm run start:watchers
```

## Configuration

### Environment Variables (`.env`)

| Variable | Required | Description |
|----------|----------|-------------|
| `GMAIL_CLIENT_ID` | For Gmail | Google OAuth client ID |
| `GMAIL_CLIENT_SECRET` | For Gmail | Google OAuth client secret |
| `SMTP_USER` | For sending | Gmail address |
| `SMTP_APP_PASSWORD` | For sending | Gmail App Password (16 chars) |
| `LINKEDIN_EMAIL` | For LinkedIn | LinkedIn login email |
| `LINKEDIN_PASSWORD` | For LinkedIn | LinkedIn password |
| `VAULT_PATH` | Yes | Absolute path to vault directory |
| `DRY_RUN` | - | `true` (default) = no real actions |
| `MAX_EMAILS_PER_HOUR` | - | Rate limit (default: 10) |
| `MAX_LINKEDIN_POSTS_PER_DAY` | - | Rate limit (default: 3) |
| `MAX_CLAUDE_CALLS_PER_HOUR` | - | Rate limit (default: 30) |

### Gmail App Password

1. Google Account → Security → 2-Step Verification (enable)
2. App Passwords → Generate for "Mail"
3. Copy 16-char password → set as `SMTP_APP_PASSWORD`

## Agent Skills

All AI functionality is implemented as [Claude Code Agent Skills](https://code.claude.com/docs/en/skills):

| Skill | Purpose | Reads | Writes |
|-------|---------|-------|--------|
| `process-inbox` | Triage items in /Needs_Action | Needs_Action/*.md, Company_Handbook.md | Plans/, Pending_Approval/, Dashboard.md, Logs/ |
| `create-plan` | Generate multi-step action plans | Source file, Business_Goals.md | Plans/PLAN_*.md |
| `weekly-briefing` | CEO-style weekly report | Done/, Logs/, Business_Goals.md | Briefings/*.md |
| `linkedin-post` | Draft LinkedIn content | Business_Goals.md, Briefings/ | Pending_Approval/LINKEDIN_*.md |
| `execute-approved` | Execute approved actions via MCP | Approved/*.md | Done/, Logs/, Dashboard.md |

## Security

- **Credentials**: Stored in `.env` only, never in vault or code. `.gitignore` enforced.
- **HITL Gate**: ALL external actions (email, LinkedIn) require human approval via file move
- **DRY_RUN**: Default `true` — must explicitly set `false` for real actions
- **Rate Limiting**: Configurable limits on emails (10/hr), LinkedIn (3/day), Claude (30/hr)
- **Input Validation**: Zod schemas on all MCP tool parameters
- **Expiring Approvals**: Stale approval files are auto-rejected (24-hour expiry)
- **Audit Trail**: Every action logged to `vault/Logs/` in structured JSON
- **Circuit Breaker**: Stops calling Claude after 3 consecutive failures (5-min cooldown)

## Vault Folder Structure

```
vault/
├── Dashboard.md          # Real-time status overview
├── Company_Handbook.md   # AI Employee rules & approval matrix
├── Business_Goals.md     # Objectives and metrics
├── Inbox/                # Drop folder — put files here for processing
├── Needs_Action/         # Watcher output (structured .md files)
├── Plans/                # Claude-generated action plans
├── Pending_Approval/     # Actions awaiting human review
├── Approved/             # Move files here to execute actions
├── Rejected/             # Move files here to cancel actions
├── Done/                 # Completed task archive
├── Logs/                 # JSON audit trail
└── Briefings/            # Generated reports
```

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Reasoning | Claude Code + Agent Skills | AI decision-making engine |
| Memory/GUI | Obsidian (local markdown) | Dashboard and knowledge base |
| Perception | Python (google-api-python-client, watchdog) | Gmail and filesystem monitoring |
| Action | Node.js MCP servers (nodemailer, Playwright) | Email sending, LinkedIn posting |
| Orchestration | Node.js (chokidar, node-cron) | Event-driven coordination |
| Validation | Zod | MCP input schema validation |
| Process Mgmt | NSSM (optional) | Windows service for always-on |

## Tier Declaration: Silver

- [x] Obsidian vault with Dashboard.md and Company_Handbook.md
- [x] Two Watcher scripts (Gmail + Filesystem)
- [x] Automatically post on LinkedIn (Playwright MCP, HITL-gated)
- [x] Claude reasoning loop that creates Plan.md files
- [x] One working MCP server for external action (Email MCP)
- [x] Human-in-the-loop approval workflow for sensitive actions
- [x] Basic scheduling via node-cron
- [x] All AI functionality implemented as Agent Skills (5 SKILL.md files)

## License

MIT
