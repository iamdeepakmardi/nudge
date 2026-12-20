from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import app.analyzer as analyzer  # noqa: E402
from app.retrieval import retrieve_relevant_segments  # noqa: E402
from evals.scorers import (  # noqa: E402
    score_action_items,
    score_decisions,
    score_grounding,
    score_qa,
    score_summary,
)

DEFAULT_DATASET = Path(__file__).resolve().parent / "dataset.json"


def run_benchmark(
    dataset_path: Path = DEFAULT_DATASET,
    mode: str = "fallback",
) -> dict[str, Any]:
    cases = json.loads(dataset_path.read_text(encoding="utf-8"))
    results: list[dict[str, Any]] = []

    original_client = analyzer.client
    if mode == "fallback":
        analyzer.client = None

    try:
        for case in cases:
            segments = case["segments"]
            transcript = "\n".join(
                f"{s['speaker']}: {s['text']}" for s in segments
            )

            t0 = time.perf_counter()
            schema_valid = True
            try:
                analysis = analyzer.run_llm_analysis(transcript, segments=segments)
            except Exception as exc:
                schema_valid = False
                analysis = analyzer.fallback_analyze(transcript, segments=segments)
                print(f"[warn] {case['id']} analysis error: {exc}", file=sys.stderr)
            analysis_ms = round((time.perf_counter() - t0) * 1000, 2)

            ai_scores = score_action_items(analysis.action_items, case["expected_action_items"])
            decision_cov = score_decisions(analysis.decisions, case["expected_decisions"])
            ground_scores = score_grounding(analysis.action_items, transcript, segments)
            summary_scores = score_summary(analysis.summary, transcript)

            qa_cfg = case["expected_qa"]
            t1 = time.perf_counter()
            qa_resp = analyzer.answer_meeting_question(qa_cfg["question"], segments)
            qa_ms = round((time.perf_counter() - t1) * 1000, 2)
            citations = [c.model_dump() for c in qa_resp.citations]
            qa_scores = score_qa(
                qa_resp.answer,
                citations,
                qa_cfg["expected_keywords"],
                qa_cfg["expected_speaker"],
            )

            retrieved = retrieve_relevant_segments(qa_cfg["question"], segments, top_k=3, window=0)
            retrieval_hit = 1.0 if any(
                qa_cfg["expected_speaker"].lower() in str(r.segment.get("speaker") or "").lower()
                for r in retrieved
            ) else 0.0

            results.append(
                {
                    "id": case["id"],
                    "title": case["title"],
                    "schema_valid": 1.0 if schema_valid else 0.0,
                    "analysis_ms": analysis_ms,
                    "qa_ms": qa_ms,
                    "retrieval_hit_at_3": retrieval_hit,
                    **ai_scores,
                    "decision_coverage": decision_cov,
                    **ground_scores,
                    **summary_scores,
                    **qa_scores,
                }
            )
    finally:
        analyzer.client = original_client

    def avg(key: str) -> float:
        return round(sum(r[key] for r in results) / max(1, len(results)), 4)

    summary = {
        "mode": mode,
        "cases": len(results),
        "schema_valid_rate": avg("schema_valid"),
        "avg_analysis_ms": avg("analysis_ms"),
        "avg_qa_ms": avg("qa_ms"),
        "action_precision": avg("precision"),
        "action_recall": avg("recall"),
        "action_f1": avg("f1"),
        "owner_accuracy": avg("owner_accuracy"),
        "decision_coverage": avg("decision_coverage"),
        "grounding_rate": avg("grounding_rate"),
        "hallucination_rate": avg("hallucination_rate"),
        "summary_grounding": avg("summary_grounding"),
        "qa_keyword_recall": avg("qa_keyword_recall"),
        "qa_speaker_hit": avg("qa_speaker_hit"),
        "retrieval_hit_at_3": avg("retrieval_hit_at_3"),
    }
    return {"summary": summary, "cases": results}


def _print_report(report: dict[str, Any]) -> None:
    s = report["summary"]
    print(f"\n=== Motivecho ai-service Eval ({s['mode']}, {s['cases']} meetings) ===")
    print(f"Schema validity:      {s['schema_valid_rate'] * 100:6.1f}%")
    print(f"Action-item P/R/F1:   {s['action_precision']:.2f} / {s['action_recall']:.2f} / {s['action_f1']:.2f}")
    print(f"Owner accuracy:       {s['owner_accuracy'] * 100:6.1f}%")
    print(f"Decision coverage:    {s['decision_coverage'] * 100:6.1f}%")
    print(f"Grounding rate:       {s['grounding_rate'] * 100:6.1f}%  (hallucination: {s['hallucination_rate'] * 100:.1f}%)")
    print(f"Summary grounding:    {s['summary_grounding'] * 100:6.1f}%")
    print(f"Q&A keyword recall:   {s['qa_keyword_recall'] * 100:6.1f}%  (speaker hit: {s['qa_speaker_hit'] * 100:.1f}%)")
    print(f"Retrieval Hit@3:      {s['retrieval_hit_at_3'] * 100:6.1f}%")
    print(f"Avg latency:          analyze={s['avg_analysis_ms']:.1f}ms, qa={s['avg_qa_ms']:.1f}ms\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark Motivecho ai-service")
    parser.add_argument("--mode", choices=["fallback", "live"], default="fallback")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    parser.add_argument("--json-out", type=Path, default=None)
    args = parser.parse_args()

    if args.mode == "live" and not os.getenv("GROQ_API_KEY") and analyzer.client is None:
        print("GROQ_API_KEY not set; falling back to --mode fallback", file=sys.stderr)
        args.mode = "fallback"

    report = run_benchmark(dataset_path=args.dataset, mode=args.mode)
    _print_report(report)
    if args.json_out:
        args.json_out.write_text(json.dumps(report, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
