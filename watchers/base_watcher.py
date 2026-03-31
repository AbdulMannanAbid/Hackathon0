"""
Base Watcher - Abstract template for all perception layer watchers.
Implements common patterns: polling loop, error handling, logging,
graceful shutdown, and processed ID persistence.
"""

import time
import json
import signal
import random
import logging
from pathlib import Path
from abc import ABC, abstractmethod
from datetime import datetime
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


class BaseWatcher(ABC):
    """Abstract base class for all watchers. Subclasses must implement
    check_for_updates() and create_action_file()."""

    def __init__(self, vault_path: str, check_interval: int = 60):
        self.vault_path = Path(vault_path)
        self.needs_action = self.vault_path / "Needs_Action"
        self.check_interval = check_interval
        self.running = True

        # Processed ID tracking — survives restarts
        self.state_file = (
            Path(__file__).resolve().parent / f".{self.__class__.__name__}_state.json"
        )
        self.processed_ids: set = self._load_state()

        # Logging
        self.logger = logging.getLogger(self.__class__.__name__)
        self._setup_logging()

        # Graceful shutdown
        signal.signal(signal.SIGINT, self._shutdown)
        signal.signal(signal.SIGTERM, self._shutdown)
        # Windows-specific
        if hasattr(signal, "SIGBREAK"):
            signal.signal(signal.SIGBREAK, self._shutdown)

    def _setup_logging(self):
        """Configure logging to console and file."""
        log_dir = Path(__file__).resolve().parent / "logs"
        log_dir.mkdir(exist_ok=True)

        formatter = logging.Formatter(
            "%(asctime)s [%(name)s] %(levelname)s: %(message)s"
        )

        # Console handler
        console = logging.StreamHandler()
        console.setFormatter(formatter)
        self.logger.addHandler(console)

        # File handler
        file_handler = logging.FileHandler(
            log_dir / f"{self.__class__.__name__}.log", encoding="utf-8"
        )
        file_handler.setFormatter(formatter)
        self.logger.addHandler(file_handler)

        self.logger.setLevel(logging.INFO)

    def _load_state(self) -> set:
        """Load previously processed IDs from disk."""
        if self.state_file.exists():
            try:
                data = json.loads(self.state_file.read_text(encoding="utf-8"))
                return set(data)
            except (json.JSONDecodeError, KeyError):
                return set()
        return set()

    def _save_state(self):
        """Persist processed IDs to disk."""
        self.state_file.write_text(
            json.dumps(list(self.processed_ids)), encoding="utf-8"
        )

    def _shutdown(self, signum, frame):
        """Graceful shutdown handler."""
        self.logger.info(f"Received signal {signum}, shutting down gracefully...")
        self.running = False
        self._save_state()

    @abstractmethod
    def check_for_updates(self) -> list:
        """Return list of new items to process.
        Must be implemented by subclasses."""
        pass

    @abstractmethod
    def create_action_file(self, item) -> Path:
        """Create a structured .md file in Needs_Action folder.
        Must be implemented by subclasses."""
        pass

    def run(self):
        """Main polling loop with exponential backoff on errors."""
        self.logger.info(
            f"Starting {self.__class__.__name__} "
            f"(interval={self.check_interval}s, vault={self.vault_path})"
        )

        consecutive_errors = 0
        max_backoff = 300  # 5 minutes max

        while self.running:
            try:
                items = self.check_for_updates()

                if items:
                    self.logger.info(f"Found {len(items)} new item(s) to process")

                for item in items:
                    try:
                        filepath = self.create_action_file(item)
                        self.logger.info(f"Created action file: {filepath.name}")
                    except Exception as e:
                        self.logger.error(
                            f"Failed to create action file: {e}", exc_info=True
                        )

                # Save state after each successful cycle
                self._save_state()
                consecutive_errors = 0  # Reset on success

            except Exception as e:
                consecutive_errors += 1
                # Exponential backoff with jitter
                backoff = min(
                    self.check_interval * (2**consecutive_errors)
                    + random.uniform(0, 1),
                    max_backoff,
                )
                self.logger.error(
                    f"Error in check cycle (attempt {consecutive_errors}): {e}. "
                    f"Retrying in {backoff:.1f}s",
                    exc_info=True,
                )
                time.sleep(backoff)
                continue

            # Normal sleep between checks
            time.sleep(self.check_interval)

        self.logger.info(f"{self.__class__.__name__} stopped.")

    def append_to_log(self, entry: dict):
        """Append a JSON log entry to vault/Logs/{date}.json."""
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

        entry["timestamp"] = datetime.now().isoformat()
        logs.append(entry)
        log_file.write_text(
            json.dumps(logs, indent=2, ensure_ascii=False), encoding="utf-8"
        )
