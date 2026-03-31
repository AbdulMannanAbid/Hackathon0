"""
Watcher Launcher - Starts Gmail and Filesystem watchers in parallel threads.
Handles graceful shutdown and thread health monitoring.

Usage:
  uv run start_watchers.py
  # or
  python start_watchers.py
"""

import os
import sys
import time
import signal
import logging
import threading
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

# Setup root logger
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s: %(message)s",
)
logger = logging.getLogger("WatcherLauncher")

# Resolve vault path
VAULT_PATH = os.getenv(
    "VAULT_PATH", str(Path(__file__).resolve().parent.parent / "vault")
)

running = True


def shutdown(signum, frame):
    global running
    logger.info(f"Received signal {signum}, shutting down all watchers...")
    running = False


signal.signal(signal.SIGINT, shutdown)
signal.signal(signal.SIGTERM, shutdown)
if hasattr(signal, "SIGBREAK"):
    signal.signal(signal.SIGBREAK, shutdown)


def run_gmail_watcher():
    """Thread target: run the Gmail watcher."""
    try:
        from gmail_watcher import GmailWatcher

        watcher = GmailWatcher(VAULT_PATH)
        watcher.run()
    except FileNotFoundError as e:
        logger.error(f"Gmail Watcher cannot start: {e}")
        logger.info(
            "To set up Gmail API: download credentials.json from Google Cloud Console"
        )
    except Exception as e:
        logger.error(f"Gmail Watcher crashed: {e}", exc_info=True)


def run_filesystem_watcher():
    """Thread target: run the filesystem watcher."""
    try:
        from filesystem_watcher import run_filesystem_watcher

        run_filesystem_watcher(VAULT_PATH)
    except Exception as e:
        logger.error(f"Filesystem Watcher crashed: {e}", exc_info=True)


def main():
    global running

    logger.info("=" * 60)
    logger.info("AI Employee - Watcher Launcher")
    logger.info(f"Vault path: {VAULT_PATH}")
    logger.info("=" * 60)

    # Start watchers in daemon threads
    threads = {}

    # Gmail watcher
    gmail_thread = threading.Thread(target=run_gmail_watcher, name="GmailWatcher", daemon=True)
    gmail_thread.start()
    threads["Gmail"] = gmail_thread
    logger.info("Gmail Watcher thread started")

    # Filesystem watcher
    fs_thread = threading.Thread(target=run_filesystem_watcher, name="FSWatcher", daemon=True)
    fs_thread.start()
    threads["Filesystem"] = fs_thread
    logger.info("Filesystem Watcher thread started")

    logger.info("All watchers running. Press Ctrl+C to stop.")

    # Health monitoring loop
    while running:
        time.sleep(10)

        for name, thread in threads.items():
            if not thread.is_alive():
                logger.warning(f"{name} Watcher thread died! Restarting...")
                if name == "Gmail":
                    new_thread = threading.Thread(
                        target=run_gmail_watcher, name="GmailWatcher", daemon=True
                    )
                else:
                    new_thread = threading.Thread(
                        target=run_filesystem_watcher, name="FSWatcher", daemon=True
                    )
                new_thread.start()
                threads[name] = new_thread
                logger.info(f"{name} Watcher restarted")

    logger.info("All watchers stopped. Goodbye.")


if __name__ == "__main__":
    main()
