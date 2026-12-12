# Phase 8 — Python AI Pipeline (LLM Summarization + NLP)

## 1. Core Concepts
- **Map-Reduce Chunking**: Splits long transcripts into ~6,000-char (~1,500-token) chunks, summarizes each, then reduces into a final structured output.
- **Structured Output (`MeetingAnalysis`)**: Uses Pydantic + `client.beta.chat.completions.parse` so the LLM always returns valid `{ summary, decisions, action_items }`.

## 2. What We Built
- [apps/ai-service/main.py](file:///Users/deepakmardi/dev/motivecho/apps/ai-service/main.py) — FastAPI service on port `5002` with `GET /health` and `POST /analyze`.
