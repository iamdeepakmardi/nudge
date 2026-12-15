import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import events, repository  # noqa: E402
from app.schemas import MeetingAnalysis  # noqa: E402


class AiServiceAuditFixesTests(unittest.TestCase):
    def test_fetch_meeting_context_never_exposes_encrypted_webhook_url(self):
        mock_cur = MagicMock()
        mock_cur.fetchone.return_value = ("Weekly Sync", "ws-1", "owner@example.com")
        mock_cur.fetchall.return_value = [("slack", True, "v1:iv:tag:ciphertext")]
        mock_cur.__enter__ = lambda s: mock_cur
        mock_cur.__exit__ = lambda *a: False

        mock_conn = MagicMock()
        mock_conn.cursor.return_value = mock_cur

        with patch.object(repository.settings, "DATABASE_URL", "postgres://user:pass@localhost/db"), patch.object(
            repository.psycopg2, "connect", return_value=mock_conn
        ):
            ctx = repository.fetch_meeting_context("m-1")

        self.assertEqual(ctx["title"], "Weekly Sync")
        self.assertNotIn("slackWebhookUrl", ctx)

    def test_empty_transcript_calls_on_failure_instead_of_silent_drop(self):
        on_complete = AsyncMock()
        on_failure = AsyncMock()
        msg = MagicMock()
        msg.data = json.dumps({"meetingId": "m-empty", "segments": []}).encode()

        asyncio.run(events.process_nats_message(msg, on_complete, on_failure, nc=MagicMock()))
        on_complete.assert_not_awaited()
        on_failure.assert_awaited_once()
        self.assertEqual(on_failure.call_args.args[0], "m-empty")

    def test_sentiment_score_rejects_out_of_range(self):
        with self.assertRaises(Exception):
            MeetingAnalysis(
                summary=["ok"],
                decisions=[],
                action_items=[],
                sentiment_score=2.5,
                sentiment_label="positive",
            )

    def test_publish_ai_complete_raises_when_nats_fails(self):
        with patch.object(events.nats, "connect", side_effect=RuntimeError("nats down")):
            with self.assertRaises(RuntimeError):
                asyncio.run(events.publish_ai_complete({"meetingId": "m-1"}))

    def test_call_chat_with_retry_does_not_retry_non_transient_errors(self):
        from app import analyzer

        fake_client = MagicMock()
        fake_client.chat.completions.create.side_effect = ValueError("bad prompt")
        with patch.object(analyzer, "client", fake_client), \
             patch.object(analyzer.time, "sleep") as sleep_mock:
            with self.assertRaises(ValueError):
                analyzer._call_chat_with_retry(model="test-model", messages=[])
        self.assertEqual(fake_client.chat.completions.create.call_count, 1)
        sleep_mock.assert_not_called()

    def test_verify_service_token_fails_closed_in_production(self):
        import os

        import main as ai_main
        from fastapi import HTTPException

        prev_env = os.environ.get("NODE_ENV")
        os.environ["NODE_ENV"] = "production"
        try:
            with patch.object(ai_main.settings, "INTERNAL_SERVICE_SECRET", ""):
                with self.assertRaises(HTTPException) as ctx:
                    ai_main.verify_service_token(None)
                self.assertEqual(ctx.exception.status_code, 503)
        finally:
            if prev_env is None:
                os.environ.pop("NODE_ENV", None)
            else:
                os.environ["NODE_ENV"] = prev_env


if __name__ == "__main__":
    unittest.main()
