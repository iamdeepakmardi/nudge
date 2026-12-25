from __future__ import annotations

import asyncio
import unittest
from unittest.mock import AsyncMock, patch

import main as ai_main
from app.graph import (
    build_analysis_graph,
    build_qa_graph,
    run_analysis_graph,
    run_qa_graph,
)
from app.pipeline import process_meeting
from app.schemas import ActionItemOut, MeetingAnalysis, QACitation, QAResponse
from app.verifier import VerificationResult, VerificationSummary
from fastapi.testclient import TestClient


def _sample_analysis(with_actions: bool = True) -> MeetingAnalysis:
    return MeetingAnalysis(
        summary=["Reviewed roadmap", "Confirmed launch date"],
        decisions=["Launch on Friday"],
        action_items=(
            [ActionItemOut(owner="Alice", task="Finalize release notes", deadline="Thursday")]
            if with_actions
            else []
        ),
        chapters=[],
        sentiment_score=0.5,
        sentiment_label="positive",
    )


def _sample_verification(grounding_rate: float) -> VerificationResult:
    total = 1
    approved = 1 if grounding_rate >= 0.5 else 0
    return VerificationResult(
        approved_action_items=(
            [ActionItemOut(owner="Alice", task="Finalize release notes", deadline="Thursday")]
            if approved
            else []
        ),
        items=[],
        summary=VerificationSummary(
            total_extracted=total,
            verified_count=approved,
            ungrounded_count=total - approved,
            duplicate_count=0,
            already_done_count=0,
            grounding_rate=grounding_rate,
        ),
    )


class TestAnalysisGraph(unittest.TestCase):
    def test_happy_path_no_retry(self) -> None:
        self.assertIsNotNone(build_analysis_graph())
        analyze_calls = {"n": 0}

        def fake_analyze(*args, **kwargs):
            analyze_calls["n"] += 1
            return _sample_analysis()

        def fake_verify(*args, **kwargs):
            return _sample_verification(1.0)

        out = run_analysis_graph(
            "m1",
            "Alice: I will finalize release notes Thursday.",
            segments=[{"speaker": "Alice", "text": "I will finalize release notes Thursday.", "startTimeMs": 0}],
            max_retries=2,
            min_grounding_rate=0.5,
            analyze_fn=fake_analyze,
            verify_fn=fake_verify,
        )
        self.assertEqual(out["retryCount"], 0)
        self.assertEqual(analyze_calls["n"], 1)
        self.assertEqual(out["analysis"]["decisions"], ["Launch on Friday"])
        self.assertIn("• Reviewed roadmap", out["summaryText"])

    def test_conditional_retry_recovers_on_second_attempt(self) -> None:
        rates = iter([0.2, 0.9])
        analyze_calls = {"n": 0}

        def fake_analyze(*args, **kwargs):
            analyze_calls["n"] += 1
            return _sample_analysis()

        def fake_verify(*args, **kwargs):
            return _sample_verification(next(rates))

        out = run_analysis_graph(
            "m2",
            "Alice: Release notes Thursday.",
            segments=[{"speaker": "Alice", "text": "Release notes Thursday.", "startTimeMs": 0}],
            max_retries=2,
            min_grounding_rate=0.5,
            analyze_fn=fake_analyze,
            verify_fn=fake_verify,
        )
        self.assertEqual(out["retryCount"], 1)
        self.assertEqual(analyze_calls["n"], 2)
        self.assertAlmostEqual(out["verification"]["summary"]["grounding_rate"], 0.9)

    def test_max_retry_cap_respected(self) -> None:
        analyze_calls = {"n": 0}

        def fake_analyze(*args, **kwargs):
            analyze_calls["n"] += 1
            return _sample_analysis()

        def fake_verify(*args, **kwargs):
            return _sample_verification(0.0)

        out = run_analysis_graph(
            "m3",
            "Alice: Release notes Thursday.",
            segments=[{"speaker": "Alice", "text": "Release notes Thursday.", "startTimeMs": 0}],
            max_retries=2,
            min_grounding_rate=0.5,
            analyze_fn=fake_analyze,
            verify_fn=fake_verify,
        )
        self.assertEqual(out["retryCount"], 2)
        self.assertEqual(analyze_calls["n"], 3)


class TestQAGraph(unittest.TestCase):
    def test_full_qa_flow_and_drops_invalid_citations(self) -> None:
        self.assertIsNotNone(build_qa_graph())
        segments = [
            {"speaker": "Alice", "text": "Launch is Friday.", "startTimeMs": 100},
            {"speaker": "Bob", "text": "Docs are ready.", "startTimeMs": 200},
        ]
        order: list[str] = []

        class FakeEmbedder:
            def embed_query(self, text: str) -> list[float]:
                order.append("embed")
                return [1.0, 0.0]

            def embed_texts(self, texts: list[str]) -> list[list[float]]:
                return [[1.0, 0.0] for _ in texts]

        def fake_rerank(q, items):
            order.append("rerank")
            return list(items)

        def fake_qa(q, segs):
            order.append("qa")
            return QAResponse(
                answer="Launch is on Friday.",
                citations=[
                    QACitation(speaker="Alice", text="Launch is Friday.", startTimeMs=100),
                ],
            )

        def fake_validate(raw_indices, num_segments):
            order.append("validate")
            # Simulate dropping an invalid index injected alongside a valid one
            return [i for i in raw_indices if isinstance(i, int) and not isinstance(i, bool) and 0 <= i < num_segments]

        resp = run_qa_graph(
            "m-qa",
            "When is launch?",
            segments,
            embedder=FakeEmbedder(),
            rerank_fn=fake_rerank,
            qa_fn=fake_qa,
            validate_citations_fn=fake_validate,
        )
        self.assertIsInstance(resp, QAResponse)
        self.assertEqual(resp.answer, "Launch is on Friday.")
        self.assertEqual(len(resp.citations), 1)
        self.assertEqual(resp.citations[0].speaker, "Alice")
        self.assertEqual(order, ["embed", "rerank", "qa", "validate"])

    def test_qa_graph_empty_segments(self) -> None:
        resp = run_qa_graph(
            "m-empty",
            "Anything?",
            [],
            qa_fn=lambda q, segs: QAResponse(answer="No transcript available.", citations=[]),
        )
        self.assertEqual(resp.answer, "No transcript available.")
        self.assertEqual(resp.citations, [])


class TestPipelineWithLangGraph(unittest.TestCase):
    def test_process_meeting_with_langgraph_and_best_effort_pgvector_failure(self) -> None:
        segments = [
            {"id": "s0", "speaker": "Alice", "text": "I will finalize release notes Thursday.", "startTimeMs": 0, "endTimeMs": 1000},
        ]
        mock_publish = AsyncMock()
        with patch("app.pipeline.settings.USE_LANGGRAPH", True), \
             patch("app.pipeline.settings.USE_PGVECTOR", True), \
             patch("app.pipeline.run_llm_analysis", return_value=_sample_analysis()), \
             patch("app.pipeline.verify_and_deduplicate_actions", return_value=_sample_verification(1.0)), \
             patch("app.pipeline.persist_to_postgres") as mock_persist, \
             patch("app.pipeline.fetch_meeting_context", return_value={"title": "Sync"}), \
             patch("app.pipeline.publish_ai_complete", mock_publish), \
             patch("app.repository.upsert_meeting_embeddings", side_effect=RuntimeError("pgvector unavailable")):
            result = asyncio.run(
                process_meeting(
                    "m-lg-1",
                    "Alice: I will finalize release notes Thursday.",
                    segments=segments,
                )
            )

        self.assertEqual(
            set(result.keys()),
            {"analysis", "participants", "topicMatches", "verification", "summaryText"},
        )
        mock_persist.assert_called_once()
        mock_publish.assert_awaited_once()
        assert mock_publish.await_args is not None
        published_payload = mock_publish.await_args.args[0]
        self.assertEqual(published_payload["meetingId"], "m-lg-1")
        self.assertEqual(published_payload["title"], "Sync")
        self.assertEqual(published_payload["decisions"], ["Launch on Friday"])


class TestEndpoints(unittest.TestCase):
    def test_health_includes_features(self) -> None:
        with patch.object(ai_main.settings, "USE_PGVECTOR", True), \
             patch.object(ai_main.settings, "USE_LANGGRAPH", True):
            client = TestClient(ai_main.app)
            resp = client.get("/health")
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["status"], "ok")
        self.assertIn("features", body)
        self.assertEqual(body["features"], {"pgvector": True, "langgraph": True})

    def test_qa_endpoint_returns_qa_response(self) -> None:
        expected = QAResponse(
            answer="Launch is Friday.",
            citations=[QACitation(speaker="Alice", text="Launch is Friday.", startTimeMs=100)],
        )
        with patch.object(ai_main.settings, "INTERNAL_SERVICE_SECRET", ""), \
             patch.object(ai_main.settings, "USE_LANGGRAPH", True), \
             patch.object(ai_main, "answer_meeting_question", return_value=expected):
            client = TestClient(ai_main.app)
            resp = client.post(
                "/qa",
                json={
                    "meeting_id": "m-qa-http",
                    "question": "When is launch?",
                    "segments": [{"speaker": "Alice", "text": "Launch is Friday.", "startTimeMs": 100}],
                },
            )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["answer"], "Launch is Friday.")
        self.assertEqual(len(body["citations"]), 1)
        self.assertEqual(body["citations"][0]["speaker"], "Alice")


if __name__ == "__main__":
    unittest.main()
