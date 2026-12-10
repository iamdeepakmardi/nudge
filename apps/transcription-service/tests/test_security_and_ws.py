import os
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException  # noqa: E402
import main as transcription_main  # noqa: E402


class TranscriptionSecurityTests(unittest.TestCase):
    def test_validate_external_url_blocks_private_and_non_https(self):
        for bad in [
            "http://example.com/audio.mp4",
            "https://localhost/audio.mp4",
            "https://127.0.0.1/audio.mp4",
            "https://169.254.169.254/latest/meta-data/",
            "https://10.0.0.1/audio.mp4",
            "https://192.168.1.1/audio.mp4",
        ]:
            with self.assertRaises(HTTPException) as ctx:
                transcription_main.validate_external_url(bad)
            self.assertEqual(ctx.exception.status_code, 400)

        self.assertEqual(
            transcription_main.validate_external_url("https://cdn.recall.ai/recording.mp4"),
            "https://cdn.recall.ai/recording.mp4",
        )

    def test_verify_service_token_rejects_invalid_when_secret_set(self):
        prev = os.environ.get("INTERNAL_SERVICE_SECRET")
        os.environ["INTERNAL_SERVICE_SECRET"] = "secret-123"
        try:
            with self.assertRaises(HTTPException) as ctx:
                transcription_main.verify_service_token("wrong")
            self.assertEqual(ctx.exception.status_code, 401)
            transcription_main.verify_service_token("secret-123")
        finally:
            if prev is None:
                os.environ.pop("INTERNAL_SERVICE_SECRET", None)
            else:
                os.environ["INTERNAL_SERVICE_SECRET"] = prev


if __name__ == "__main__":
    unittest.main()
