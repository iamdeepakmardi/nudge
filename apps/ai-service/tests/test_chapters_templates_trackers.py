import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import app.analyzer as analyzer
from app.pipeline import process_meeting


class TestChaptersTemplatesTrackers(unittest.IsolatedAsyncioTestCase):
    def test_compute_topic_matches_finds_keywords_with_citations(self):
        segments = [
            {
                "id": "s1",
                "speaker": "Buyer",
                "text": "The annual price is too expensive for our Q1 budget.",
                "startTimeMs": 12000,
                "endTimeMs": 16000,
            },
            {
                "id": "s2",
                "speaker": "Rep",
                "text": "We can offer a multi-year discount.",
                "startTimeMs": 18000,
                "endTimeMs": 22000,
            },
        ]
        trackers = [
            {
                "id": "tr-1",
                "name": "Pricing Objections",
                "color": "#f97316",
                "keywords": ["expensive", "discount", "competitor"],
            },
            {
                "id": "tr-2",
                "name": "Security",
                "color": "#3b82f6",
                "keywords": ["SOC2", "GDPR"],
            },
        ]

        matches = analyzer.compute_topic_matches(segments, trackers)
        self.assertEqual(len(matches), 2)
        self.assertEqual(matches[0]["trackerId"], "tr-1")
        self.assertEqual(matches[0]["count"], 2)
        self.assertEqual(matches[0]["matches"][0]["keyword"], "expensive")
        self.assertEqual(matches[0]["matches"][0]["startTimeMs"], 12000)
        self.assertEqual(matches[0]["matches"][1]["keyword"], "discount")
        self.assertEqual(matches[1]["count"], 0)
        self.assertEqual(matches[1]["matches"], [])

    def test_run_llm_analysis_injects_template_prompt_and_parses_chapters(self):
        captured_messages = []

        def fake_create(**kwargs):
            captured_messages.append(kwargs.get("messages", []))
            if kwargs.get("response_format"):
                payload = {
                    "summary": ["Qualified buyer pain points."],
                    "decisions": ["Send SOC2 report"],
                    "action_items": [{"owner": "Rep", "task": "Send quote", "deadline": "Fri"}],
                    "chapters": [
                        {
                            "title": "Discovery & Pain",
                            "summary": "Discussed manual note-taking bottleneck.",
                            "startTimeMs": 0,
                            "endTimeMs": 30000,
                        }
                    ],
                    "sentiment_score": 0.7,
                    "sentiment_label": "positive",
                }
                return SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))],
                    usage=None,
                )
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="Chunk summary"))],
                usage=None,
            )

        fake_client = SimpleNamespace(
            chat=SimpleNamespace(completions=SimpleNamespace(create=fake_create))
        )
        segments = [
            {"speaker": "Rep", "text": "Hi", "startTimeMs": 0, "endTimeMs": 5000},
            {"speaker": "Buyer", "text": "We need automation", "startTimeMs": 5000, "endTimeMs": 30000},
        ]
        with patch.object(analyzer, "client", fake_client):
            res = analyzer.run_llm_analysis(
                "Rep: Hi\nBuyer: We need automation",
                template_prompt="Use MEDDIC framework.",
                segments=segments,
            )

        self.assertEqual(len(res.chapters), 1)
        self.assertEqual(res.chapters[0].title, "Discovery & Pain")
        self.assertEqual(res.chapters[0].endTimeMs, 30000)
        final_system = captured_messages[-1][0]["content"]
        self.assertIn("Use MEDDIC framework.", final_system)
        self.assertIn("chapters", final_system)

    async def test_process_meeting_persists_chapters_and_topic_matches(self):
        segments = [
            {
                "id": "seg-1",
                "speaker": "Alice",
                "text": "Let's review the pricing discount.",
                "startTimeMs": 1000,
                "endTimeMs": 4000,
            }
        ]
        trackers = [
            {"id": "t1", "name": "Pricing", "color": "#f97316", "keywords": ["discount"]}
        ]
        with (
            patch.object(analyzer, "client", None),
            patch("app.pipeline.persist_to_postgres") as mock_persist,
            patch("app.pipeline.fetch_meeting_context", return_value={"title": "Sync"}),
            patch("app.pipeline.publish_ai_complete", new=AsyncMock()) as mock_pub,
        ):
            out = await process_meeting(
                "m-1",
                "Alice: Let's review the pricing discount.",
                segments=segments,
                template_prompt="Standup format",
                topic_trackers=trackers,
            )

        self.assertEqual(len(out["topicMatches"]), 1)
        self.assertEqual(out["topicMatches"][0]["count"], 1)
        self.assertTrue(len(out["analysis"]["chapters"]) >= 1)
        mock_persist.assert_called_once()
        self.assertEqual(mock_persist.call_args.kwargs.get("topic_matches"), out["topicMatches"])
        mock_pub.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
