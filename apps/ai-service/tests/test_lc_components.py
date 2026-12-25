from __future__ import annotations

import json
import types
import unittest
from unittest.mock import MagicMock

from app.lc_components import (
    LC_GUARDRAIL_FAILURES,
    LC_TOKENS_USED,
    GroqStructuredLLM,
    GuardrailValidationError,
    HybridMeetingRetriever,
    MeetingEmbeddingsAdapter,
    build_analysis_prompt,
    build_qa_prompt,
    validate_citation_indices,
)
from app.schemas import MeetingAnalysis
from pydantic import BaseModel


class _SamplePayload(BaseModel):
    answer: str
    score: int


def _metric_value(metric, **labels) -> float:
    return metric.labels(**labels)._value.get()


class TestPromptBuilders(unittest.TestCase):
    def test_build_analysis_prompt_with_and_without_options(self) -> None:
        prompt = build_analysis_prompt()
        msgs_plain = prompt.format_messages(
            transcript="Alice: Let's ship Tuesday.",
            template_instruction="",
            lang_instruction="",
        )
        self.assertEqual(len(msgs_plain), 2)
        self.assertIn("summary", msgs_plain[0].content)
        self.assertIn("action_items", msgs_plain[0].content)
        self.assertEqual(msgs_plain[1].content, "Alice: Let's ship Tuesday.")

        msgs_opts = prompt.format_messages(
            transcript="Bob: Agreed.",
            template_instruction=" Use sales template.",
            lang_instruction=" Respond in Spanish.",
        )
        self.assertIn("Use sales template.", msgs_opts[0].content)
        self.assertIn("Respond in Spanish.", msgs_opts[0].content)

    def test_build_qa_prompt(self) -> None:
        prompt = build_qa_prompt()
        msgs = prompt.format_messages(
            context="[0] Alice: Launch is Friday.",
            question="When is launch?",
        )
        self.assertEqual(len(msgs), 2)
        self.assertIn("citation_indices", msgs[0].content)
        self.assertIn("[0] Alice: Launch is Friday.", msgs[1].content)
        self.assertIn("When is launch?", msgs[1].content)


class TestRetrieverAndEmbeddingsAdapter(unittest.TestCase):
    def test_hybrid_meeting_retriever_invoke_and_legacy_method(self) -> None:
        segments = [
            {"speaker": "Alice", "text": "We will launch the mobile app on Tuesday.", "startTimeMs": 1200},
            {"speaker": "Bob", "text": "Lunch is ordered for noon.", "startTimeMs": 2400},
        ]
        retriever = HybridMeetingRetriever(segments=segments, top_k=1, window=0)
        docs = retriever.invoke("mobile app launch")
        docs_legacy = retriever.get_relevant_documents("mobile app launch")
        self.assertEqual(len(docs), 1)
        self.assertEqual(len(docs_legacy), 1)
        doc = docs[0]
        self.assertIn("Alice:", doc.page_content)
        required_keys = {
            "orig_index",
            "speaker",
            "startTimeMs",
            "rrf_score",
            "bm25_score",
            "char_sim",
            "dense_sim",
            "is_context_neighbor",
        }
        self.assertTrue(required_keys.issubset(doc.metadata.keys()))
        self.assertEqual(doc.metadata["speaker"], "Alice")
        self.assertEqual(doc.metadata["startTimeMs"], 1200)

    def test_meeting_embeddings_adapter(self) -> None:
        fake_embedder = MagicMock()
        fake_embedder.embed_texts.return_value = [[1.0, 0.0], [0.0, 1.0]]
        fake_embedder.embed_query.return_value = [0.6, 0.8]

        adapter = MeetingEmbeddingsAdapter(embedder=fake_embedder)
        self.assertEqual(adapter.embed_documents([]), [])
        self.assertEqual(adapter.embed_documents(["a", "b"]), [[1.0, 0.0], [0.0, 1.0]])
        self.assertEqual(adapter.embed_query("q"), [0.6, 0.8])


class TestGroqStructuredLLM(unittest.TestCase):
    def _mock_client_returning(self, content: str, prompt_tokens: int = 10, completion_tokens: int = 5):
        mock_client = MagicMock()
        choice = types.SimpleNamespace(message=types.SimpleNamespace(content=content))
        usage = types.SimpleNamespace(prompt_tokens=prompt_tokens, completion_tokens=completion_tokens)
        mock_client.chat.completions.create.return_value = types.SimpleNamespace(
            choices=[choice],
            usage=usage,
        )
        return mock_client

    def test_invoke_structured_valid_json_and_token_metrics(self) -> None:
        before_prompt = _metric_value(
            LC_TOKENS_USED, service="ai-service", model="test-groq-model", kind="prompt"
        )
        before_comp = _metric_value(
            LC_TOKENS_USED, service="ai-service", model="test-groq-model", kind="completion"
        )
        client = self._mock_client_returning(
            json.dumps({"answer": "ok", "score": 7}),
            prompt_tokens=12,
            completion_tokens=6,
        )
        llm = GroqStructuredLLM(
            api_key="test-key",
            model="test-groq-model",
            client=client,
            use_langchain=False,
        )
        result = llm.invoke_structured(
            [{"role": "user", "content": "hi"}],
            _SamplePayload,
            operation="qa_structured_test",
        )
        self.assertIsInstance(result, _SamplePayload)
        self.assertEqual(result.answer, "ok")
        self.assertEqual(result.score, 7)
        self.assertEqual(
            _metric_value(LC_TOKENS_USED, service="ai-service", model="test-groq-model", kind="prompt")
            - before_prompt,
            12,
        )
        self.assertEqual(
            _metric_value(LC_TOKENS_USED, service="ai-service", model="test-groq-model", kind="completion")
            - before_comp,
            6,
        )

    def test_invoke_structured_malformed_json_raises_and_increments_metric(self) -> None:
        before = _metric_value(
            LC_GUARDRAIL_FAILURES,
            service="ai-service",
            operation="malformed_test",
            reason="malformed_json",
        )
        client = self._mock_client_returning("{not valid json")
        llm = GroqStructuredLLM(
            api_key="test-key",
            model="test-groq-model",
            client=client,
            use_langchain=False,
        )
        with self.assertRaises(GuardrailValidationError):
            llm.invoke_structured(
                [{"role": "user", "content": "hi"}],
                _SamplePayload,
                operation="malformed_test",
            )
        after = _metric_value(
            LC_GUARDRAIL_FAILURES,
            service="ai-service",
            operation="malformed_test",
            reason="malformed_json",
        )
        self.assertEqual(after - before, 1.0)

    def test_invoke_structured_schema_mismatch_raises_and_increments_metric(self) -> None:
        before = _metric_value(
            LC_GUARDRAIL_FAILURES,
            service="ai-service",
            operation="schema_test",
            reason="schema_validation_failed",
        )
        client = self._mock_client_returning(json.dumps({"answer": "ok", "score": "bad-int"}))
        llm = GroqStructuredLLM(
            api_key="test-key",
            model="test-groq-model",
            client=client,
            use_langchain=False,
        )
        with self.assertRaises(GuardrailValidationError):
            llm.invoke_structured(
                [{"role": "user", "content": "hi"}],
                _SamplePayload,
                operation="schema_test",
            )
        after = _metric_value(
            LC_GUARDRAIL_FAILURES,
            service="ai-service",
            operation="schema_test",
            reason="schema_validation_failed",
        )
        self.assertEqual(after - before, 1.0)

    def test_invoke_structured_meeting_analysis(self) -> None:
        payload = {
            "summary": ["Shipped v1"],
            "decisions": ["Use pgvector"],
            "action_items": [{"owner": "Alice", "task": "Run migration", "deadline": "Friday"}],
            "chapters": [],
            "sentiment_score": 0.6,
            "sentiment_label": "positive",
        }
        client = self._mock_client_returning(json.dumps(payload))
        llm = GroqStructuredLLM(api_key="test-key", client=client, use_langchain=False)
        res = llm.invoke_structured(
            build_analysis_prompt().format_messages(
                transcript="Alice: We will run migration Friday.",
                template_instruction="",
                lang_instruction="",
            ),
            MeetingAnalysis,
            operation="analysis_test",
        )
        self.assertIsInstance(res, MeetingAnalysis)
        self.assertEqual(res.decisions, ["Use pgvector"])


class TestValidateCitationIndices(unittest.TestCase):
    def test_drops_invalid_out_of_range_bool_and_deduplicates(self) -> None:
        raw = [0, 2, 2, -1, 5, True, False, "1", 1.5, None, 1]
        self.assertEqual(validate_citation_indices(raw, 3), [0, 2, 1])

    def test_handles_none_and_non_container(self) -> None:
        self.assertEqual(validate_citation_indices(None, 3), [])
        self.assertEqual(validate_citation_indices("not-a-list", 3), [])


if __name__ == "__main__":
    unittest.main()
