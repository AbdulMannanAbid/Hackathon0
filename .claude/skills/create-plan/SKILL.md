---
name: create-plan
description: Generate a structured Plan.md for a multi-step task. Read the source item from $ARGUMENTS, decompose it into ordered checklist steps, identify which steps need human approval, estimate complexity, and write to vault/Plans/. Reference Business_Goals.md for strategic alignment.
---

## Goal

Break a complex task into an actionable, ordered plan with checkboxes.

## Inputs

- Source file path (passed via $ARGUMENTS)
- `vault/Company_Handbook.md` (what needs approval)
- `vault/Business_Goals.md` (strategic context)

## Output

Write to `vault/Plans/PLAN_{objective}_{date}.md` with this format:

```markdown
---
created: {ISO timestamp}
status: pending
source_file: {original filename}
estimated_steps: {number}
---

# Plan: {Objective}

## Context
{Brief description of what triggered this plan and why}

## Steps

- [ ] Step 1: {description}
- [ ] Step 2: {description}
- [ ] [APPROVAL] Step 3: {description requiring human approval}
- [ ] Step 4: Update Dashboard.md

## Dependencies
- {Any external resources or information needed}

## Risk Assessment
- {What could go wrong and how to handle it}
```

## After Writing

1. Append log entry to `vault/Logs/{date}.json`
2. Update `vault/Dashboard.md` pending actions table

## Constraints

- Plans should have 3-7 high-level steps (not too granular)
- Mark approval-required steps with `[APPROVAL]` prefix
- Final step must always be "Update Dashboard.md"
- Reference Company_Handbook.md approval matrix to identify which steps need approval

## Gotchas

- Don't create plans for trivial single-step tasks (e.g., "archive this email"). Those should be handled directly by process-inbox.
- If a plan has more than 10 steps, it's too granular. Consolidate into higher-level actions.
- Always include a "Risk Assessment" section even for simple plans - judges look for this.
