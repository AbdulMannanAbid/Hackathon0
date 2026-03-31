"""
Filesystem Watcher - Monitors vault/Inbox/ for new file drops and creates
structured .md files in vault/Needs_Action/ for Claude to process.

Uses the watchdog library for event-driven filesystem monitoring.
Includes debouncing for Windows (which fires multiple events per operation).
"""

import os
import time
import shutil
import logging
import signal
from pathlib import Path
from datetime import datetime
from threading import Timer

from watchdog.observers import Observer
from watchdog.events import FileSystemEventHandler
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


class DebouncedHandler(FileSystemEventHandler):
    """Handles filesystem events with debouncing to avoid duplicate processing.
    Windows fires multiple events per file operation — this handler coalesces
    them within a 2-second window."""

    def __init__(self, vault_path: str):
        super().__init__()
        self.vault_path = Path(vault_path)
        self.needs_action = self.vault_path / "Needs_Action"
        self.needs_action.mkdir(exist_ok=True)

        self.logger = logging.getLogger("FilesystemWatcher")
        self._pending = {}  # filepath -> Timer (debounce tracker)
        self.debounce_seconds = 2.0

        # Files to ignore
        self.ignore_patterns = {".gitkeep", ".tmp", ".crdownload", "Thumbs.db", ".DS_Store"}

    def on_created(self, event):
        """Called when a file is created in the watched directory."""
        if event.is_directory:
            return

        filepath = Path(event.src_path)

        # Ignore dotfiles, temp files, and known system files
        if filepath.name.startswith(".") or filepath.name in self.ignore_patterns:
            return
        if filepath.suffix in {".tmp", ".crdownload"}:
            return
        # Ignore very small files (likely incomplete writes)
        try:
            if filepath.stat().st_size < 1:
                return
        except OSError:
            return

        # Debounce: cancel previous timer for this path, start new one
        if str(filepath) in self._pending:
            self._pending[str(filepath)].cancel()

        timer = Timer(
            self.debounce_seconds,
            self._process_file,
            args=[filepath],
        )
        self._pending[str(filepath)] = timer
        timer.start()

    def _process_file(self, filepath: Path):
        """Process a new file after debounce period."""
        # Clean up pending tracker
        self._pending.pop(str(filepath), None)

        if not filepath.exists():
            return

        self.logger.info(f"New file detected: {filepath.name}")

        try:
            # Copy file to Needs_Action
            date_str = datetime.now().strftime("%Y-%m-%d")
            dest_name = f"FILE_{filepath.name}_{date_str}{filepath.suffix}"
            dest = self.needs_action / dest_name

            # Avoid collisions
            counter = 1
            while dest.exists():
                dest_name = f"FILE_{filepath.stem}_{date_str}_{counter}{filepath.suffix}"
                dest = self.needs_action / dest_name
                counter += 1

            shutil.copy2(filepath, dest)

            # Create metadata .md file
            meta_name = f"FILE_{filepath.stem}_{date_str}.md"
            meta_path = self.needs_action / meta_name

            counter = 1
            while meta_path.exists():
                meta_name = f"FILE_{filepath.stem}_{date_str}_{counter}.md"
                meta_path = self.needs_action / meta_name
                counter += 1

            file_size = filepath.stat().st_size
            file_ext = filepath.suffix.lstrip(".")

            content = f"""---
type: file_drop
original_name: "{filepath.name}"
size: {file_size}
extension: "{file_ext}"
received: {datetime.now().isoformat()}
priority: P2
status: pending
copied_to: "{dest.name}"
---

## New File Dropped

**File:** {filepath.name}
**Size:** {self._format_size(file_size)}
**Type:** {file_ext.upper() if file_ext else 'Unknown'}
**Received:** {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}

The file has been copied to Needs_Action for processing.

## Suggested Actions

- [ ] Review file contents
- [ ] Categorize and route to appropriate handler
- [ ] Archive or process as needed
"""

            meta_path.write_text(content, encoding="utf-8")
            self.logger.info(f"Created action file: {meta_path.name}")

            # Log to vault
            self._append_log(filepath.name, file_size)

        except Exception as e:
            self.logger.error(f"Failed to process {filepath.name}: {e}", exc_info=True)

    def _format_size(self, size_bytes: int) -> str:
        """Format file size in human-readable form."""
        for unit in ["B", "KB", "MB", "GB"]:
            if size_bytes < 1024:
                return f"{size_bytes:.1f} {unit}"
            size_bytes /= 1024
        return f"{size_bytes:.1f} TB"

    def _append_log(self, filename: str, size: int):
        """Append detection event to vault logs."""
        import json

        log_dir = self.vault_path / "Logs"
        log_dir.mkdir(exist_ok=True)
        log_file = log_dir / f"{datetime.now().strftime('%Y-%m-%d')}.json"

        if log_file.exists():
            try:
                logs = json.loads(log_file.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, ValueError):
                logs = []
        else:
            logs = []

        logs.append(
            {
                "timestamp": datetime.now().isoformat(),
                "action_type": "file_detected",
                "actor": "filesystem_watcher",
                "source": filename,
                "size": size,
                "result": "success",
            }
        )
        log_file.write_text(
            json.dumps(logs, indent=2, ensure_ascii=False), encoding="utf-8"
        )


def run_filesystem_watcher(vault_path: str):
    """Start the filesystem watcher as a blocking process."""
    logger = logging.getLogger("FilesystemWatcher")
    handler = logging.StreamHandler()
    handler.setFormatter(
        logging.Formatter("%(asctime)s [%(name)s] %(levelname)s: %(message)s")
    )
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

    inbox_path = Path(vault_path) / "Inbox"
    inbox_path.mkdir(exist_ok=True)

    event_handler = DebouncedHandler(vault_path)
    observer = Observer()
    observer.schedule(event_handler, str(inbox_path), recursive=False)
    observer.start()

    logger.info(f"Filesystem Watcher started. Monitoring: {inbox_path}")

    # Graceful shutdown
    running = True

    def shutdown(signum, frame):
        nonlocal running
        logger.info(f"Received signal {signum}, stopping filesystem watcher...")
        running = False

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, shutdown)

    try:
        while running:
            time.sleep(1)
    finally:
        observer.stop()
        observer.join()
        logger.info("Filesystem Watcher stopped.")


if __name__ == "__main__":
    vault = os.getenv(
        "VAULT_PATH", str(Path(__file__).resolve().parent.parent / "vault")
    )
    run_filesystem_watcher(vault)
