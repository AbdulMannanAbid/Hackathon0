"""
Gmail Watcher - Monitors Gmail for unread/important emails and creates
structured .md files in vault/Needs_Action/ for Claude to process.

Prerequisites:
  1. Enable Gmail API in Google Cloud Console
  2. Create OAuth 2.0 credentials (Desktop application)
  3. Download credentials.json to watchers/ directory
  4. First run opens browser for OAuth consent -> generates token.json
"""

import os
import base64
import re
from pathlib import Path
from datetime import datetime

from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build

from base_watcher import BaseWatcher

# Gmail API scopes - read-only is sufficient for watching
SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"]


class GmailWatcher(BaseWatcher):
    """Watches Gmail for new unread/important emails and creates action files."""

    def __init__(self, vault_path: str):
        super().__init__(vault_path, check_interval=120)  # Check every 2 minutes

        self.credentials_path = Path(__file__).resolve().parent / "credentials.json"
        self.token_path = Path(__file__).resolve().parent / "token.json"

        # Priority keywords from Company_Handbook.md
        self.p0_keywords = ["urgent", "payment", "invoice", "deadline", "asap"]
        self.p1_keywords = ["important", "request", "help", "meeting", "follow up"]

        # Build Gmail API service
        self.service = self._authenticate()
        self.logger.info("Gmail API authenticated successfully")

    def _authenticate(self):
        """Handle OAuth2 authentication flow."""
        creds = None

        if self.token_path.exists():
            creds = Credentials.from_authorized_user_file(str(self.token_path), SCOPES)

        # Refresh or re-authenticate if needed
        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                try:
                    creds.refresh(Request())
                    self.logger.info("OAuth token refreshed successfully")
                except Exception as e:
                    self.logger.warning(f"Token refresh failed: {e}. Re-authenticating...")
                    creds = None

            if not creds:
                if not self.credentials_path.exists():
                    raise FileNotFoundError(
                        f"credentials.json not found at {self.credentials_path}. "
                        "Download it from Google Cloud Console > APIs & Services > Credentials."
                    )
                flow = InstalledAppFlow.from_client_secrets_file(
                    str(self.credentials_path), SCOPES
                )
                creds = flow.run_local_server(port=0)
                self.logger.info("OAuth consent completed, new token generated")

            # Save token for future runs
            self.token_path.write_text(creds.to_json(), encoding="utf-8")

        return build("gmail", "v1", credentials=creds)

    def check_for_updates(self) -> list:
        """Poll Gmail for unread messages."""
        results = (
            self.service.users()
            .messages()
            .list(userId="me", q="is:unread", maxResults=10)
            .execute()
        )

        messages = results.get("messages", [])
        new_messages = []

        for msg_ref in messages:
            msg_id = msg_ref["id"]
            if msg_id not in self.processed_ids:
                # Fetch full message details
                msg = (
                    self.service.users()
                    .messages()
                    .get(userId="me", id=msg_id, format="full")
                    .execute()
                )
                new_messages.append(msg)
                self.processed_ids.add(msg_id)

        return new_messages

    def create_action_file(self, message: dict) -> Path:
        """Create a structured .md file from a Gmail message."""
        # Extract headers
        headers = {}
        for header in message.get("payload", {}).get("headers", []):
            headers[header["name"].lower()] = header["value"]

        sender = headers.get("from", "Unknown")
        subject = headers.get("subject", "No Subject")
        date = headers.get("date", "")

        # Extract body snippet (first 500 chars)
        snippet = message.get("snippet", "")

        # Try to get plain text body
        body = self._extract_body(message.get("payload", {}))

        # Classify priority
        priority = self._classify_priority(subject, snippet, sender)

        # Sanitize sender for filename
        sender_clean = re.sub(r"[<>@.\s]", "_", sender.split("<")[0].strip())[:30]
        date_str = datetime.now().strftime("%Y-%m-%d")

        filename = f"EMAIL_{sender_clean}_{date_str}.md"
        filepath = self.needs_action / filename

        # Avoid filename collisions
        counter = 1
        while filepath.exists():
            filename = f"EMAIL_{sender_clean}_{date_str}_{counter}.md"
            filepath = self.needs_action / filename
            counter += 1

        content = f"""---
type: email
from: "{sender}"
subject: "{subject}"
received: {datetime.now().isoformat()}
priority: {priority}
status: pending
message_id: "{message['id']}"
---

## Email Content

**From:** {sender}
**Subject:** {subject}
**Date:** {date}

{body[:500] if body else snippet}

## Suggested Actions

- [ ] Reply to sender
- [ ] Forward to relevant party
- [ ] Archive after processing
"""

        filepath.write_text(content, encoding="utf-8")

        # Log the detection
        self.append_to_log(
            {
                "action_type": "email_detected",
                "actor": "gmail_watcher",
                "source": sender,
                "subject": subject,
                "priority": priority,
                "result": "success",
            }
        )

        return filepath

    def _extract_body(self, payload: dict) -> str:
        """Extract plain text body from Gmail message payload."""
        if payload.get("mimeType") == "text/plain":
            data = payload.get("body", {}).get("data", "")
            if data:
                return base64.urlsafe_b64decode(data).decode("utf-8", errors="replace")

        # Check multipart
        for part in payload.get("parts", []):
            if part.get("mimeType") == "text/plain":
                data = part.get("body", {}).get("data", "")
                if data:
                    return base64.urlsafe_b64decode(data).decode(
                        "utf-8", errors="replace"
                    )

        return ""

    def _classify_priority(self, subject: str, snippet: str, sender: str) -> str:
        """Classify email priority based on Company_Handbook.md rules."""
        text = f"{subject} {snippet}".lower()

        if any(kw in text for kw in self.p0_keywords):
            return "P0"
        if any(kw in text for kw in self.p1_keywords):
            return "P1"

        # Known contacts could be P1, but we don't have a contacts list yet
        return "P2"


if __name__ == "__main__":
    vault = os.getenv("VAULT_PATH", str(Path(__file__).resolve().parent.parent / "vault"))
    watcher = GmailWatcher(vault)
    watcher.run()
