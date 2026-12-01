import json
import unittest
from unittest.mock import AsyncMock, patch
import main as ts_main


class TranscriptionServiceTests(unittest.IsolatedAsyncioTestCase):
    async def test_save_and_publish_does_not_mutate_segments_with_object_id(self):
        segments = [
            {
                "id": "seg-1",
                "meetingId": "m-1",
                "speaker": "Speaker 0",
                "text": "Hello team",
                "startTimeMs": 0,
                "endTimeMs": 1000,
                "confidence": 0.99,
                "isFinal": True,
            }
        ]

        async def fake_insert_many(docs):
            for d in docs:
                d["_id"] = object()  # simulate Motor ObjectId mutation

        with patch.object(ts_main.db.transcripts, "delete_many", new=AsyncMock()), \
             patch.object(ts_main.db.transcripts, "insert_many", side_effect=fake_insert_many), \
             patch.object(ts_main.nats, "connect", side_effect=RuntimeError("no nats")):
            await ts_main.save_and_publish_segments("m-1", segments)

        self.assertNotIn("_id", segments[0])
        serialized = json.dumps(segments)
        self.assertIn("Hello team", serialized)

    async def test_transcribe_file_requires_real_deepgram(self):
        from fastapi import HTTPException, UploadFile
        import io

        upload = UploadFile(filename="test.webm", file=io.BytesIO(b"fake-audio"))
        with patch.object(ts_main, "dg_client", None):
            with self.assertRaises(HTTPException) as ctx:
                await ts_main.transcribe_file(meeting_id="m-1", file=upload)
            self.assertEqual(ctx.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()
