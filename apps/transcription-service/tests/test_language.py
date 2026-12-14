import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from providers import transcribe_audio_bytes, transcribe_with_groq


class TestTranscriptionLanguage(unittest.IsolatedAsyncioTestCase):
    async def test_deepgram_explicit_language(self):
        dg_client = MagicMock()
        dg_client.listen.v1.media.transcribe_file.return_value = SimpleNamespace(
            results=SimpleNamespace(utterances=[])
        )
        with (
            patch("providers.s3_storage.upload_audio_sync", return_value=None),
            patch("providers.save_and_publish_segments", new=AsyncMock()),
        ):
            await transcribe_audio_bytes(
                "m-lang-1",
                b"audio-bytes",
                "audio/webm",
                "webm",
                language="es",
                dg_client=dg_client,
                has_real_groq=False,
            )

        kwargs = dg_client.listen.v1.media.transcribe_file.call_args.kwargs
        self.assertEqual(kwargs.get("language"), "es")
        self.assertNotIn("detect_language", kwargs)

    async def test_deepgram_auto_detect_language(self):
        dg_client = MagicMock()
        dg_client.listen.v1.media.transcribe_file.return_value = SimpleNamespace(
            results=SimpleNamespace(utterances=[])
        )
        with (
            patch("providers.s3_storage.upload_audio_sync", return_value=None),
            patch("providers.save_and_publish_segments", new=AsyncMock()),
        ):
            await transcribe_audio_bytes(
                "m-lang-2",
                b"audio-bytes",
                "audio/webm",
                "webm",
                language="auto",
                dg_client=dg_client,
                has_real_groq=False,
            )

        kwargs = dg_client.listen.v1.media.transcribe_file.call_args.kwargs
        self.assertTrue(kwargs.get("detect_language"))
        self.assertNotIn("language", kwargs)

    async def test_groq_explicit_vs_auto_language(self):
        captured = []

        class DummyResp:
            status_code = 200

            def json(self):
                return {"segments": [{"start": 0, "end": 1, "text": "Hola"}]}

        class DummyClient:
            def __init__(self, *args, **kwargs):
                pass

            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def post(self, _url, **kwargs):
                captured.append(kwargs.get("data"))
                return DummyResp()

        with patch("providers.httpx.AsyncClient", DummyClient):
            await transcribe_with_groq("m-g1", b"123", "audio/webm", "webm", language="fr")
            await transcribe_with_groq("m-g2", b"123", "audio/webm", "webm", language="auto")

        self.assertEqual(captured[0].get("language"), "fr")
        self.assertNotIn("language", captured[1])


if __name__ == "__main__":
    unittest.main()
