import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import app.analyzer as analyzer
from fastapi.testclient import TestClient
from main import app


class TestLanguageAndTranslation(unittest.TestCase):
    def test_run_llm_analysis_includes_output_language_instruction(self):
        captured_messages = []

        def fake_create(**kwargs):
            captured_messages.append(kwargs.get("messages", []))
            if kwargs.get("response_format"):
                payload = {
                    "summary": ["Resumen en español"],
                    "decisions": ["Lanzar el viernes"],
                    "action_items": [{"owner": "Ana", "task": "Enviar notas", "deadline": "Viernes"}],
                    "sentiment_score": 0.6,
                    "sentiment_label": "positive",
                }
                return SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(payload)))],
                    usage=None,
                )
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content="Punto clave"))],
                usage=None,
            )

        fake_client = SimpleNamespace(
            chat=SimpleNamespace(completions=SimpleNamespace(create=fake_create))
        )
        with patch.object(analyzer, "client", fake_client):
            res = analyzer.run_llm_analysis("Alice: Let's ship Friday.", output_language="es")

        self.assertEqual(res.summary, ["Resumen en español"])
        final_system = captured_messages[-1][0]["content"]
        self.assertIn("es", final_system)

    def test_translate_endpoint_fallback_preserves_structure(self):
        client = TestClient(app)
        with patch.object(analyzer, "client", None):
            resp = client.post(
                "/translate",
                json={
                    "meeting_id": "m-tr-1",
                    "target_language": "fr",
                    "summary": ["Aligned on roadmap."],
                    "decisions": ["Ship v2"],
                    "action_items": [{"owner": "Bob", "task": "Deploy", "deadline": "Fri"}],
                    "segments": [{"id": "s1", "speaker": "Bob", "text": "Hello", "startTimeMs": 0}],
                },
            )
        self.assertEqual(resp.status_code, 200)
        body = resp.json()
        self.assertEqual(body["target_language"], "fr")
        self.assertEqual(len(body["summary"]), 1)
        self.assertEqual(len(body["segments"]), 1)

    def test_translate_coerces_malformed_action_items_without_crashing(self):
        payload = {
            "summary": ["Resumen"],
            "decisions": ["Decisión"],
            "action_items": [
                {"task": "Send recap"},
                {"owner": "Ana"},
                "not-a-dict",
            ],
            "segments": [{"id": "s1", "speaker": "Ana", "text": "Hola"}],
        }
        fake_client = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=lambda **_kwargs: SimpleNamespace(
                        choices=[
                            SimpleNamespace(
                                message=SimpleNamespace(content=json.dumps(payload))
                            )
                        ],
                        usage=None,
                    )
                )
            )
        )
        with patch.object(analyzer, "client", fake_client):
            res = analyzer.translate_meeting_content(
                target_language="es",
                summary=["Summary"],
                decisions=["Decision"],
                action_items=[{"owner": "Ana", "task": "Send recap", "deadline": "Fri"}],
                segments=[{"id": "s1", "speaker": "Ana", "text": "Hello", "startTimeMs": 0}],
            )
        self.assertEqual(len(res.action_items), 1)
        self.assertEqual(res.action_items[0].owner, "Unassigned")
        self.assertEqual(res.action_items[0].task, "Send recap")
        self.assertEqual(res.action_items[0].deadline, "TBD")


if __name__ == "__main__":
    unittest.main()
