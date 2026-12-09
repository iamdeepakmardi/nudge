import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import analyzer, events, pipeline
from app.schemas import ActionItemOut, MeetingAnalysis


class AiReliabilityTests(unittest.TestCase):
    def test_process_meeting_aborts_before_nats_publish_when_postgres_fails(self):
        fake_analysis = MeetingAnalysis(
            summary=["Point 1"],
            decisions=["Decision 1"],
            action_items=[ActionItemOut(owner="Alex", task="Follow up", deadline="Friday")],
            sentiment_score=0.5,
            sentiment_label="positive",
        )
        with patch.object(pipeline, "run_llm_analysis", return_value=fake_analysis), \
             patch.object(pipeline, "persist_to_postgres", side_effect=RuntimeError("pg error")), \
             patch.object(pipeline, "publish_ai_complete", AsyncMock()) as publish_mock:
            with self.assertRaises(RuntimeError):
                asyncio.run(pipeline.process_meeting("m-1", "Alex: Hello", []))
            publish_mock.assert_not_awaited()

    def test_parse_json_object_raises_value_error_on_malformed_json(self):
        with self.assertRaises(ValueError):
            analyzer._parse_json_object("{not valid json", "meeting analysis")

        with self.assertRaises(ValueError):
            analyzer._parse_json_object('["array"]', "meeting analysis")

    def test_call_chat_with_retry_retries_transient_errors(self):
        fake_client = MagicMock()
        fake_resp = MagicMock()
        fake_client.chat.completions.create.side_effect = [
            RuntimeError("rate limit"),
            fake_resp,
        ]
        with patch.object(analyzer, "client", fake_client), \
             patch.object(analyzer.time, "sleep"):
            result = analyzer._call_chat_with_retry(model="test-model", messages=[])

        self.assertIs(result, fake_resp)
        self.assertEqual(fake_client.chat.completions.create.call_count, 2)

    def test_answer_meeting_question_empty_segments_and_fallback_qa(self):
        empty_res = analyzer.answer_meeting_question("What was decided?", [])
        self.assertIn("No transcript segments", empty_res.answer)
        self.assertEqual(empty_res.citations, [])

        with patch.object(analyzer, "client", None):
            qa_res = analyzer.answer_meeting_question(
                "launch date",
                [
                    {"speaker": "Sam", "text": "We will launch on Friday.", "startTimeMs": 12000},
                    {"speaker": "Pat", "text": "Sounds good.", "startTimeMs": 15000},
                ],
            )
        self.assertIn("launch", qa_res.answer.lower())
        self.assertGreaterEqual(len(qa_res.citations), 1)
        self.assertEqual(qa_res.citations[0].speaker, "Sam")

    def test_nats_subscriber_uses_queue_group(self):
        async def run_once():
            fake_sub = MagicMock()

            async def empty_messages():
                if False:
                    yield None

            fake_sub.messages = empty_messages()
            fake_nc = MagicMock()
            fake_nc.subscribe = AsyncMock(return_value=fake_sub)

            with patch.object(events.nats, "connect", AsyncMock(side_effect=[fake_nc, asyncio.CancelledError()])), \
                 patch.object(events.asyncio, "sleep", AsyncMock()):
                try:
                    await events.nats_subscriber_loop(AsyncMock(), AsyncMock())
                except asyncio.CancelledError:
                    pass

            fake_nc.subscribe.assert_awaited_once_with("transcript.complete", queue="ai-workers")

        asyncio.run(run_once())


if __name__ == "__main__":
    unittest.main()
