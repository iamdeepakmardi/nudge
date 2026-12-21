import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import app.analyzer as analyzer
from app.retrieval import retrieve_relevant_segments
from app.schemas import ActionItemOut
from app.verifier import ExistingActionItem, verify_and_deduplicate_actions
from evals.run_eval import run_benchmark
from evals.scorers import score_action_items, score_decisions
from fastapi.testclient import TestClient
from main import app


class _DummyEmbedder:
    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for text in texts:
            low = text.lower()
            vectors.append(
                [
                    1.0 if "database" in low or "postgres" in low else 0.0,
                    1.0 if "budget" in low or "pricing" in low else 0.0,
                    1.0 if "deploy" in low or "release" in low else 0.0,
                ]
            )
        return vectors


class TestHybridRetrieval(unittest.TestCase):
    def test_empty_segments_returns_empty(self):
        self.assertEqual(retrieve_relevant_segments("roadmap", []), [])

    def test_retrieves_relevant_segment_with_neighbor_window(self):
        segments = [
            {"id": f"s{i}", "speaker": "Alex", "text": f"General status update topic {i} about coffee and schedules.", "startTimeMs": i * 1000}
            for i in range(15)
        ]
        segments[10] = {
            "id": "s10",
            "speaker": "Priya",
            "text": "The Dodo webhook retry bug caused duplicate invoice rows in Postgres.",
            "startTimeMs": 10000,
        }
        segments[11] = {
            "id": "s11",
            "speaker": "Alex",
            "text": "Got it, we will add an atomic unique constraint to fix that.",
            "startTimeMs": 11000,
        }

        hits = retrieve_relevant_segments(
            "What caused duplicate invoice rows?",
            segments,
            top_k=2,
            window=1,
        )
        orig_indices = [h.orig_index for h in hits]
        self.assertIn(10, orig_indices)
        self.assertIn(11, orig_indices)
        self.assertTrue(any(h.orig_index == 11 and h.is_context_neighbor for h in hits))

    def test_pluggable_embedder_boosts_semantic_match(self):
        segments = [
            {"id": f"s{i}", "speaker": "Sam", "text": f"Random chatter number {i}.", "startTimeMs": i * 1000}
            for i in range(12)
        ]
        segments[9] = {
            "id": "s9",
            "speaker": "Maya",
            "text": "We agreed to freeze pricing tiers for enterprise accounts.",
            "startTimeMs": 9000,
        }
        hits = retrieve_relevant_segments(
            "What is the budget decision?",
            segments,
            top_k=2,
            window=0,
            embedder=_DummyEmbedder(),
        )
        best = max(hits, key=lambda h: h.rrf_score)
        self.assertEqual(best.orig_index, 9)
        self.assertGreater(best.dense_sim, 0.0)

    def test_answer_meeting_question_maps_retrieved_orig_index_citations(self):
        segments = [
            {"id": f"s{i}", "speaker": "Host", "text": f"Opening remark {i}.", "startTimeMs": i * 1000}
            for i in range(14)
        ]
        segments[12] = {
            "id": "s12",
            "speaker": "Elena",
            "text": "SAML SSO with Okta is mandatory for Northstar.",
            "startTimeMs": 12000,
        }
        fake_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=lambda **_kwargs: SimpleNamespace(
                        choices=[
                            SimpleNamespace(
                                message=SimpleNamespace(
                                    content=json.dumps(
                                        {
                                            "answer": "Northstar requires SAML SSO with Okta.",
                                            "citation_indices": [12],
                                        }
                                    )
                                )
                            )
                        ],
                        usage=None,
                    )
                )
            )
        )
        with patch.object(analyzer, "client", fake_client):
            resp = analyzer.answer_meeting_question(
                "What SSO provider does Northstar require?",
                segments,
                top_k=3,
                window=0,
            )
        self.assertEqual(len(resp.citations), 1)
        self.assertEqual(resp.citations[0].speaker, "Elena")
        self.assertEqual(resp.citations[0].startTimeMs, 12000)


class TestActionVerifier(unittest.TestCase):
    def test_flags_ungrounded_duplicates_and_already_done(self):
        segments = [
            {
                "id": "s1",
                "speaker": "Elena Gomez",
                "text": "I will deploy the idempotency migration for webhook processing by Thursday.",
                "startTimeMs": 1000,
            },
            {
                "id": "s2",
                "speaker": "Devon Brooks",
                "text": "I will add a Grafana alert for webhook failures.",
                "startTimeMs": 5000,
            },
        ]
        transcript = "\n".join(f"{s['speaker']}: {s['text']}" for s in segments)
        extracted = [
            ActionItemOut(
                owner="Elena Gomez",
                task="Deploy idempotency migration for webhook processing",
                deadline="Thursday",
            ),
            ActionItemOut(
                owner="Devon Brooks",
                task="Add Grafana alert for webhook failures",
                deadline="Friday",
            ),
            ActionItemOut(
                owner="Devon Brooks",
                task="Add Grafana alert for webhook failures",
                deadline="Friday",
            ),
            ActionItemOut(
                owner="Ghost User",
                task="Purchase purple quantum helicopters for office roof",
                deadline="Monday",
            ),
        ]
        existing = [
            ExistingActionItem(
                id="item-old-1",
                owner="Elena Gomez",
                task="Deploy idempotency migration for webhook processing",
                done=True,
            )
        ]

        res = verify_and_deduplicate_actions(extracted, transcript, segments, existing)
        self.assertEqual(res.items[0].recommended_action, "already_done")
        self.assertTrue(res.items[0].owner_verified)
        self.assertEqual(res.items[1].recommended_action, "create")
        self.assertEqual(res.items[2].recommended_action, "skip_duplicate")
        self.assertEqual(res.items[3].recommended_action, "review_ungrounded")
        self.assertFalse(res.items[3].verified)
        self.assertEqual(len(res.approved_action_items), 1)
        self.assertEqual(res.summary.ungrounded_count, 1)
        self.assertEqual(res.summary.already_done_count, 1)

    def test_verify_actions_http_endpoint(self):
        client = TestClient(app)
        resp = client.post(
            "/verify-actions",
            json={
                "transcript": "Alex: I will update the onboarding checklist by Friday.",
                "segments": [
                    {
                        "id": "s1",
                        "speaker": "Alex",
                        "text": "I will update the onboarding checklist by Friday.",
                        "startTimeMs": 0,
                    }
                ],
                "action_items": [
                    {
                        "owner": "Alex",
                        "task": "Update the onboarding checklist",
                        "deadline": "Friday",
                    }
                ],
                "existing_action_items": [],
            },
        )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["summary"]["verified_count"], 1)
        self.assertEqual(body["items"][0]["recommended_action"], "create")


class TestEvalHarness(unittest.TestCase):
    def test_scorers_and_offline_benchmark_run(self):
        ai_score = score_action_items(
            [ActionItemOut(owner="Alex Rivera", task="Update Figma onboarding flow", deadline="Fri")],
            [{"owner": "Alex Rivera", "task": "Update Figma onboarding flow and share it"}],
        )
        self.assertEqual(ai_score["f1"], 1.0)
        self.assertEqual(ai_score["owner_accuracy"], 1.0)

        dec_cov = score_decisions(
            ["Ship guided 3-step onboarding checklist first"],
            ["Ship guided 3-step onboarding checklist first"],
        )
        self.assertEqual(dec_cov, 1.0)

        report = run_benchmark(mode="fallback")
        summary = report["summary"]
        self.assertGreaterEqual(summary["cases"], 3)
        self.assertEqual(summary["schema_valid_rate"], 1.0)
        self.assertGreaterEqual(summary["retrieval_hit_at_3"], 0.6)


if __name__ == "__main__":
    unittest.main()
