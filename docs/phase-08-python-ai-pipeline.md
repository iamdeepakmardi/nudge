# Phase 8 — Python AI Pipeline (pgvector + Hybrid RAG + LangChain + LangGraph)

## 1. Core Concepts
- **Overlapping Chunking (`app/chunking.py`)**: Splits transcript segments with configurable overlap while preserving `meeting_id`, speaker attribution, timestamps, `source_segment_ids`, and `orig_indices` metadata.
- **Dense Embeddings (`app/embeddings.py`)**: Pluggable `Embedder` protocol with `OpenAICompatibleEmbedder` and a deterministic, L2-normalized `LocalHashEmbedder` fallback for offline mode and tests.
- **pgvector Storage (`packages/db`, `app/repository.py`)**: `MeetingEmbedding` table (`vector(1536)`) with an HNSW cosine index (`vector_cosine_ops`) alongside existing GIN full-text indexes, plus parameterized upsert and cosine similarity search helpers.
- **Full Hybrid RAG (`app/retrieval.py`)**: Combines BM25, char n-gram cosine similarity, and dense/pgvector scores via Reciprocal Rank Fusion (RRF), with optional reranking (`rerank_segments` or custom hook) and graceful fallback to lexical signals if dense retrieval is unavailable.
- **LangChain Components (`app/lc_components.py`)**: Prompt templates (`build_analysis_prompt`, `build_qa_prompt`), `HybridMeetingRetriever`, `MeetingEmbeddingsAdapter`, `GroqStructuredLLM` (targeting Groq `openai/gpt-oss-20b`), citation/schema guardrails, and Prometheus metrics (`lc_call_duration_seconds`, `lc_tokens_used_total`, `lc_guardrail_failures_total`). Uses optional imports so offline environments work without `langchain-*` installed.
- **LangGraph Workflows (`app/graph.py`)**:
  - `build_analysis_graph()` / `run_analysis_graph()`: `ingest -> retrieve_context -> summarize_extract -> verify_grounding -> conditional retry -> finalize`
  - `build_qa_graph()` / `run_qa_graph()`: `embed_query -> hybrid_retrieve -> rerank -> generate_with_citations -> verify_citations`
  - Exposes Prometheus metrics (`graph_node_duration_seconds`, `graph_retries_total`, `graph_grounding_rate`) and includes a deterministic fallback state-graph executor when `langgraph` is not installed.

## 2. Key Files & Endpoints
- `apps/ai-service/main.py` — FastAPI service on port `5002`: `GET /health` (includes `features: { pgvector, langgraph }`), `GET /metrics`, `POST /analyze`, `POST /qa`, `POST /translate`, `POST /verify-actions`.
- `apps/ai-service/app/pipeline.py` — Routes `process_meeting` through `run_analysis_graph` when `USE_LANGGRAPH=true`, performs best-effort chunk/embed/upsert into `pgvector`, and preserves NATS events (`ai.complete` / `ai.failed`).
- `packages/db/prisma/migrations/20261225000000_pgvector_embeddings/migration.sql` & `packages/db/prisma/sql/pgvector_embeddings.sql` — `pgvector` extension, `MeetingEmbedding` schema, and HNSW index.
- `packages/db/src/embeddings.ts` — Typed Prisma helpers (`formatVectorLiteral`, `upsertMeetingEmbeddings`, `searchSimilarMeetingChunks`).

## 3. Environment Variables
See `.env.example`:
- `EMBEDDING_API_KEY`, `EMBEDDING_BASE_URL`, `EMBEDDING_MODEL` (`text-embedding-3-small`), `EMBEDDING_DIM` (`1536`)
- `USE_PGVECTOR` (`true`), `USE_LANGGRAPH` (`true`)

## 4. Verification
All tests run offline with mocks (`unittest` / `node --test`):
- `pnpm test:python` (`apps/ai-service/tests/test_*.py`, `test_main.py`, `apps/transcription-service/tests/test_*.py`, `test_main.py`)
- `pnpm --filter @motivecho/db test`
