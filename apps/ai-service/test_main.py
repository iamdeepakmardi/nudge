import unittest
from unittest.mock import AsyncMock, patch
import main as ai_main


class AIServiceTests(unittest.TestCase):
    def test_compute_participants(self):
        segments = [
            {"speaker": "Alice", "startTimeMs": 0, "endTimeMs": 3000},
            {"speaker": "Bob", "startTimeMs": 3000, "endTimeMs": 4000},
        ]
        participants = ai_main.compute_participants(segments)
        self.assertEqual(participants[0]["name"], "Alice")
        self.assertEqual(participants[0]["talkPct"], 75)
        self.assertEqual(participants[1]["name"], "Bob")
        self.assertEqual(participants[1]["talkPct"], 25)

    def test_fallback_analyze(self):
        transcript = "Alice: Welcome everyone.\nBob: I will ship the SSO fix by Friday."
        result = ai_main.fallback_analyze(transcript)
        self.assertGreaterEqual(len(result.summary), 1)
        self.assertGreaterEqual(len(result.action_items), 1)
        self.assertEqual(result.action_items[0].owner, "Bob")


class AIServicePipelineTests(unittest.IsolatedAsyncioTestCase):
    async def test_process_meeting_publishes_context_fields(self):
        published = {}

        async def fake_publish(payload, nc=None):
            published.update(payload)

        with patch("app.pipeline.persist_to_postgres"), \
             patch("app.pipeline.fetch_meeting_context", return_value={
                 "title": "Weekly Sync",
                 "workspaceId": "ws-1",
                 "recipientEmail": "owner@nudge.ai",
                 "slackWebhookUrl": "https://hooks.slack.com/services/T/B/X",
             }), \
             patch("app.pipeline.publish_ai_complete", new=AsyncMock(side_effect=fake_publish)):
            await ai_main.process_meeting("m-1", "Alice: Hello", [])

        self.assertEqual(published["recipientEmail"], "owner@nudge.ai")
        self.assertEqual(published["title"], "Weekly Sync")
        self.assertEqual(published["slackWebhookUrl"], "https://hooks.slack.com/services/T/B/X")

    def test_sanitize_pg_dsn_strips_pgbouncer(self):
        from app.repository import sanitize_pg_dsn

        cleaned = sanitize_pg_dsn(
            "postgresql://u:p@host:6543/postgres?pgbouncer=true&sslmode=require"
        )
        self.assertEqual(cleaned, "postgresql://u:p@host:6543/postgres?sslmode=require")


if __name__ == "__main__":
    unittest.main()
