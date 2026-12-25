from __future__ import annotations

import math
import sys
import types
import unittest
from unittest.mock import MagicMock, patch

from app.chunking import MeetingChunk, chunk_segments
from app.embeddings import (
    LocalHashEmbedder,
    OpenAICompatibleEmbedder,
    format_pgvector,
    get_embedder,
)
from app.repository import (
    search_meeting_embeddings_pgvector,
    upsert_meeting_embeddings,
)
from app.retrieval import (
    RetrievedSegment,
    rerank_segments,
    retrieve_relevant_segments,
)


class TestChunkSegments(unittest.TestCase):
    def test_empty_and_blank_segments(self) -> None:
        self.assertEqual(chunk_segments("m1", []), [])
        self.assertEqual(
            chunk_segments(
                "m1",
                [
                    {"id": "s1", "speaker": "Alice", "text": ""},
                    {"id": "s2", "speaker": "Bob", "text": "   \n\t  "},
                    {"id": "s3", "speaker": "Carol", "text": None},
                ],
            ),
            [],
        )

    def test_invalid_max_chars_raises(self) -> None:
        with self.assertRaises(ValueError):
            chunk_segments("m1", [{"text": "hello"}], max_chars=0)

    def test_single_huge_segment_splits_with_metadata(self) -> None:
        long_text = " ".join(f"word{i}" for i in range(120))
        seg = {
            "id": "seg-huge",
            "speaker": "Alice",
            "text": long_text,
            "startTimeMs": 1000,
            "endTimeMs": 5000,
        }
        chunks = chunk_segments("m-huge", [seg], max_chars=120, overlap_chars=25)
        self.assertGreater(len(chunks), 1)
        for i, chunk in enumerate(chunks):
            self.assertIsInstance(chunk, MeetingChunk)
            self.assertEqual(chunk.chunk_index, i)
            self.assertEqual(chunk.meeting_id, "m-huge")
            self.assertEqual(chunk.speaker, "Alice")
            self.assertEqual(chunk.start_time_ms, 1000)
            self.assertEqual(chunk.end_time_ms, 5000)
            self.assertEqual(chunk.source_segment_ids, ["seg-huge"])
            self.assertTrue(chunk.metadata.get("is_split"))
            self.assertEqual(chunk.metadata.get("orig_indices"), [0])
            self.assertLessEqual(len(chunk.content), 120)
            self.assertTrue(chunk.content.startswith("Alice: "))

    def test_overlapping_segments_preserve_speaker_timestamps_and_ids(self) -> None:
        segments = [
            {"id": "s0", "speaker": "Alice", "text": "alpha beta gamma delta", "startTimeMs": 0, "endTimeMs": 1000},
            {"id": "s1", "speaker": "Bob", "text": "epsilon zeta eta theta", "startTimeMs": 1000, "endTimeMs": 2000},
            {"id": "s2", "speaker": "Carol", "text": "iota kappa lambda mu", "startTimeMs": 2000, "endTimeMs": 3000},
            {"id": "s3", "speaker": "Alice", "text": "nu xi omicron pi", "startTimeMs": 3000, "endTimeMs": 4000},
        ]
        chunks = chunk_segments("m-ov", segments, max_chars=65, overlap_chars=35)
        self.assertGreater(len(chunks), 1)
        # First chunk starts at 0, last ends at 4000.
        self.assertEqual(chunks[0].start_time_ms, 0)
        self.assertEqual(chunks[-1].end_time_ms, 4000)
        # Verify overlap: at least one segment id appears in adjacent chunks.
        has_overlap = any(
            set(chunks[i].source_segment_ids) & set(chunks[i + 1].source_segment_ids)
            for i in range(len(chunks) - 1)
        )
        self.assertTrue(has_overlap)
        for chunk in chunks:
            self.assertIn("orig_indices", chunk.metadata)
            self.assertIn("speakers", chunk.metadata)
            self.assertIn("segment_count", chunk.metadata)


class TestEmbeddings(unittest.TestCase):
    def test_local_hash_embedder_deterministic_dim_and_unit_norm(self) -> None:
        emb = LocalHashEmbedder(dim=64)
        v1 = emb.embed_query("quarterly budget approval")
        v2 = emb.embed_query("quarterly budget approval")
        v3 = emb.embed_texts(["quarterly budget approval"])[0]
        self.assertEqual(len(v1), 64)
        self.assertEqual(v1, v2)
        self.assertEqual(v1, v3)
        norm = math.sqrt(sum(x * x for x in v1))
        self.assertAlmostEqual(norm, 1.0, places=6)

    def test_local_hash_embedder_empty_string(self) -> None:
        emb = LocalHashEmbedder(dim=16)
        vec = emb.embed_query("")
        self.assertEqual(vec, [0.0] * 16)
        self.assertEqual(emb.embed_texts(["   "])[0], [0.0] * 16)

    def test_local_hash_embedder_invalid_dim(self) -> None:
        with self.assertRaises(ValueError):
            LocalHashEmbedder(dim=0)

    def test_format_pgvector_valid_and_invalid(self) -> None:
        self.assertEqual(format_pgvector([0.1, -0.2, 1.0]), "[0.1,-0.2,1]")
        for bad in ([], [float("nan")], [float("inf")], [float("-inf")], [True], ["0.1"]):
            with self.assertRaises(ValueError):
                format_pgvector(bad)  # type: ignore[arg-type]

    def test_get_embedder_returns_local_without_key(self) -> None:
        cfg = types.SimpleNamespace(
            EMBEDDING_API_KEY="",
            EMBEDDING_MODEL="text-embedding-3-small",
            EMBEDDING_BASE_URL="",
            EMBEDDING_DIM=32,
        )
        emb = get_embedder(settings_override=cfg)
        self.assertIsInstance(emb, LocalHashEmbedder)
        self.assertEqual(emb.dim, 32)

    def test_get_embedder_returns_openai_compatible_with_key(self) -> None:
        fake_openai_mod = types.ModuleType("openai")
        mock_client = MagicMock()
        item0 = types.SimpleNamespace(index=1, embedding=[0.2, 0.3])
        item1 = types.SimpleNamespace(index=0, embedding=[0.1, 0.4])
        mock_client.embeddings.create.return_value = types.SimpleNamespace(data=[item0, item1])
        mock_openai_cls = MagicMock(return_value=mock_client)
        fake_openai_mod.OpenAI = mock_openai_cls  # type: ignore[attr-defined]

        cfg = types.SimpleNamespace(
            EMBEDDING_API_KEY="test-key-not-real",
            EMBEDDING_MODEL="text-embedding-3-small",
            EMBEDDING_BASE_URL="https://example.invalid/v1",
            EMBEDDING_DIM=2,
        )
        with patch.dict(sys.modules, {"openai": fake_openai_mod}):
            emb = get_embedder(settings_override=cfg)
            self.assertIsInstance(emb, OpenAICompatibleEmbedder)
            vectors = emb.embed_texts(["first", "second"])
            self.assertEqual(vectors, [[0.1, 0.4], [0.2, 0.3]])
            self.assertEqual(emb.embed_query("first"), [0.1, 0.4])
            mock_openai_cls.assert_called_once_with(
                api_key="test-key-not-real",
                base_url="https://example.invalid/v1",
            )


class TestRepositoryPgvector(unittest.TestCase):
    def _make_mock_conn(self, fetchall_result=None):
        mock_cursor = MagicMock()
        mock_cursor.fetchall.return_value = fetchall_result or []
        mock_cursor.__enter__.return_value = mock_cursor
        mock_cursor.__exit__.return_value = False

        mock_conn = MagicMock()
        mock_conn.cursor.return_value = mock_cursor
        mock_conn.__enter__.return_value = mock_conn
        mock_conn.__exit__.return_value = False
        return mock_conn, mock_cursor

    def test_upsert_noop_without_database_url_or_empty(self) -> None:
        with patch("app.repository.settings.DATABASE_URL", ""):
            self.assertEqual(upsert_meeting_embeddings("m1", [], []), 0)
        with patch("app.repository.settings.DATABASE_URL", "postgresql://u:p@h/db"):
            self.assertEqual(upsert_meeting_embeddings("m1", [], []), 0)

    def test_upsert_length_mismatch_raises(self) -> None:
        chunk = MeetingChunk(chunk_index=0, meeting_id="m1", content="hello")
        with patch("app.repository.settings.DATABASE_URL", "postgresql://u:p@h/db"):
            with self.assertRaises(ValueError):
                upsert_meeting_embeddings("m1", [chunk], [[0.1], [0.2]])

    def test_upsert_executes_parameterized_pgvector_sql(self) -> None:
        mock_conn, mock_cursor = self._make_mock_conn()
        chunk = MeetingChunk(
            chunk_index=0,
            meeting_id="m1",
            content="Alice: Ship on Friday",
            speaker="Alice",
            start_time_ms=100,
            end_time_ms=500,
            source_segment_ids=["s0"],
            metadata={"orig_indices": [0]},
        )
        with patch("app.repository.settings.DATABASE_URL", "postgresql://u:p@h/db?pgbouncer=true"), \
             patch("app.repository.psycopg2.connect", return_value=mock_conn) as mock_connect:
            count = upsert_meeting_embeddings("m1", [chunk], [[0.5, -0.5]], model="test-model")

        self.assertEqual(count, 1)
        mock_connect.assert_called_once()
        # pgbouncer param should be stripped by sanitize_pg_dsn
        assert mock_connect.call_args is not None
        self.assertNotIn("pgbouncer", mock_connect.call_args[0][0])
        assert mock_cursor.execute.call_args is not None
        sql, params = mock_cursor.execute.call_args[0]
        self.assertIn("::vector", sql)
        self.assertIn('ON CONFLICT ("meetingId", "chunkIndex")', sql)
        self.assertEqual(params[1], "m1")
        self.assertEqual(params[2], 0)
        self.assertEqual(params[8], "[0.5,-0.5]")
        self.assertEqual(params[9], "test-model")
        mock_conn.close.assert_called_once()

    def test_search_fallback_without_database_url(self) -> None:
        with patch("app.repository.settings.DATABASE_URL", ""):
            self.assertEqual(search_meeting_embeddings_pgvector("m1", [0.1, 0.2]), [])

    def test_search_returns_ranked_dicts_and_uses_vector_cast(self) -> None:
        rows = [
            ("id-1", "m1", 2, "Bob: Budget approved", "Bob", 2000, 3000, '{"orig_indices": [2]}', "m", 0.91),
        ]
        mock_conn, mock_cursor = self._make_mock_conn(fetchall_result=rows)
        with patch("app.repository.settings.DATABASE_URL", "postgresql://u:p@h/db"), \
             patch("app.repository.psycopg2.connect", return_value=mock_conn):
            res = search_meeting_embeddings_pgvector("m1", [0.2, 0.8], top_k=5, min_score=0.5)

        self.assertEqual(len(res), 1)
        self.assertEqual(res[0]["chunkIndex"], 2)
        self.assertEqual(res[0]["metadata"], {"orig_indices": [2]})
        self.assertAlmostEqual(res[0]["score"], 0.91, places=5)
        assert mock_cursor.execute.call_args is not None
        sql, params = mock_cursor.execute.call_args[0]
        self.assertIn("::vector", sql)
        self.assertIn("<=>", sql)
        self.assertEqual(params[0], "[0.2,0.8]")
        self.assertEqual(params[1], "m1")
        self.assertEqual(params[3], 0.5)
        self.assertEqual(params[5], 5)
        mock_conn.close.assert_called_once()

    def test_search_graceful_fallback_on_db_error(self) -> None:
        with patch("app.repository.settings.DATABASE_URL", "postgresql://u:p@h/db"), \
             patch("app.repository.psycopg2.connect", side_effect=RuntimeError("pgvector missing")):
            self.assertEqual(search_meeting_embeddings_pgvector("m1", [0.1, 0.2]), [])


class TestHybridRetrieval(unittest.TestCase):
    def setUp(self) -> None:
        self.segments = [
            {"speaker": "Alice", "text": "Welcome everyone to the weekly sync.", "startTimeMs": 0},
            {"speaker": "Bob", "text": "Let us review the mobile app timeline.", "startTimeMs": 1000},
            {"speaker": "Carol", "text": "Database migration passed staging checks.", "startTimeMs": 2000},
            {"speaker": "Dave", "text": "Marketing launch slides are almost ready.", "startTimeMs": 3000},
            {"speaker": "Eve", "text": "Security audit needs two more days.", "startTimeMs": 4000},
            {"speaker": "Frank", "text": "Thanks everyone, see you next week.", "startTimeMs": 5000},
        ]

    def test_dense_embedder_and_pgvector_scores_rrf_fusion(self) -> None:
        class FakeEmbedder:
            def embed_texts(self, texts: list[str]) -> list[list[float]]:
                vecs: list[list[float]] = []
                for t in texts:
                    if "database" in t.lower() or "schema" in t.lower():
                        vecs.append([1.0, 0.0])
                    else:
                        vecs.append([0.0, 1.0])
                return vecs

        results = retrieve_relevant_segments(
            "schema rollout status",
            self.segments,
            top_k=2,
            window=0,
            embedder=FakeEmbedder(),
            pgvector_scores={2: 0.99},
            sort_by="relevance",
        )
        self.assertGreaterEqual(len(results), 1)
        self.assertEqual(results[0].orig_index, 2)
        self.assertGreater(results[0].dense_sim, 0.9)
        self.assertGreater(results[0].rrf_score, 0.0)

    def test_graceful_fallback_when_embedder_raises(self) -> None:
        class BrokenEmbedder:
            def embed_texts(self, texts: list[str]) -> list[list[float]]:
                raise RuntimeError("embedding API down")

        results = retrieve_relevant_segments(
            "security audit",
            self.segments,
            top_k=2,
            window=0,
            embedder=BrokenEmbedder(),
            sort_by="relevance",
        )
        self.assertEqual(results[0].orig_index, 4)
        self.assertGreater(results[0].bm25_score, 0.0)

    def test_rerank_segments_and_custom_reranker_hook(self) -> None:
        items = [
            RetrievedSegment(orig_index=0, segment=self.segments[0], rrf_score=0.02, bm25_score=0.1, char_sim=0.1),
            RetrievedSegment(orig_index=2, segment=self.segments[2], rrf_score=0.02, bm25_score=0.1, char_sim=0.1),
        ]
        reranked = rerank_segments("database migration", items)
        self.assertEqual(reranked[0].orig_index, 2)

        called = {"count": 0}

        def custom_reranker(query: str, docs: list[RetrievedSegment]) -> list[RetrievedSegment]:
            called["count"] += 1
            return list(reversed(docs))

        out = retrieve_relevant_segments(
            "timeline",
            self.segments,
            top_k=3,
            window=0,
            sort_by="relevance",
            reranker=custom_reranker,
        )
        self.assertEqual(called["count"], 1)
        self.assertGreaterEqual(len(out), 1)
        self.assertEqual(out[0].orig_index, 1)


if __name__ == "__main__":
    unittest.main()
