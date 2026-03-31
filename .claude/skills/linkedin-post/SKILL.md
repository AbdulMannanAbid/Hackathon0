---
name: linkedin-post
description: Draft a professional LinkedIn post. If $ARGUMENTS contains a topic, use it. Otherwise derive a topic from recent vault/Briefings/ or vault/Business_Goals.md. Write the draft to vault/Pending_Approval/ - NEVER post directly. Include hashtags and a call-to-action.
---

## Goal

Generate engaging LinkedIn content that the user can review and approve before posting.

## Inputs

- `$ARGUMENTS` (optional topic string)
- `vault/Business_Goals.md` (objectives and context)
- `vault/Briefings/` (recent briefings for inspiration)

## Output

Write to `vault/Pending_Approval/LINKEDIN_{topic_slug}_{YYYY-MM-DD}.md`:

```markdown
---
type: approval_request
action: linkedin_post
created: {ISO timestamp}
expires: {+24 hours from now}
status: pending
---

## LinkedIn Post Draft

{Post content: 100-200 words, professional tone}

{3-5 relevant hashtags, e.g., #AIAutomation #TechLearning #BuildInPublic}

## To Approve
Move this file to `/Approved/` folder.

## To Reject
Move this file to `/Rejected/` folder.
```

## Post Structure

LinkedIn algorithm favors posts with this structure:
1. **Hook** (first 2 lines) - Attention-grabbing statement or question
2. **Context** - Brief background or story
3. **Insight** - The key takeaway or lesson
4. **Call-to-Action** - Ask a question or invite engagement

## Topic Selection

If `$ARGUMENTS` has a topic, use it directly.

If no topic given, derive one from:
1. Recent `vault/Briefings/` - turn a metric or achievement into a post
2. `vault/Business_Goals.md` - share progress toward objectives
3. Default fallback: learning/growth theme about AI agent development

## After Writing

1. Append log entry to `vault/Logs/{date}.json`
2. Update `vault/Dashboard.md` pending actions

## Constraints

- NEVER post directly - always write to Pending_Approval for human review
- Keep posts 100-200 words (LinkedIn sweet spot for engagement)
- Never include confidential business metrics, revenue numbers, or client names
- Always include 3-5 relevant hashtags
- Use professional but conversational tone

## Gotchas

- Never include confidential business metrics in LinkedIn posts.
- If no topic given and no recent briefings exist, default to a learning/growth theme related to Business_Goals.md objectives.
- Topic slug in filename should be lowercase, hyphens only, max 30 chars (e.g., "ai-automation-journey").
- Don't repost the same topic within 7 days - check recent files in Done/ and Pending_Approval/.
