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

    def test_verify_service_token_fails_closed_in_production(self):
        prev_secret = os.environ.pop("INTERNAL_SERVICE_SECRET", None)
        prev_env = os.environ.get("NODE_ENV")
        os.environ["NODE_ENV"] = "production"
        try:
            with self.assertRaises(HTTPException) as ctx:
                transcription_main.verify_service_token(None)
            self.assertEqual(ctx.exception.status_code, 503)
        finally:
            if prev_env is None:
                os.environ.pop("NODE_ENV", None)
            else:
                os.environ["NODE_ENV"] = prev_env
            if prev_secret is not None:
                os.environ["INTERNAL_SERVICE_SECRET"] = prev_secret

    def test_validate_external_url_blocks_dns_to_private_ip(self):
        from unittest.mock import patch

        with patch.object(
            transcription_main.socket,
            "getaddrinfo",
            return_value=[(2, 1, 6, "", ("127.0.0.1", 0))],
        ):
            with self.assertRaises(HTTPException) as ctx:
                transcription_main.validate_external_url("https://rebind.example.com/audio.mp4")
            self.assertEqual(ctx.exception.status_code, 400)

    def test_seed_segments_request_validates_fields(self):
        with self.assertRaises(Exception):
            transcription_main.SeedSegmentsRequest(segments=[{"text": "missing id and speaker"}])


if __name__ == "__main__":
    unittest.main()
