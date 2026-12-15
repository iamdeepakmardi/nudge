import json
import unittest
from unittest.mock import AsyncMock, patch

import db_sync
import main as ts_main
import providers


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

        class FakeTranscripts:
            delete_many = AsyncMock()
            insert_many = AsyncMock(side_effect=fake_insert_many)

        class FakeDb:
            transcripts = FakeTranscripts()

        with patch.object(db_sync, "db", FakeDb()), \
             patch.object(db_sync, "sync_segments_to_postgres_sync"), \
             patch.object(db_sync.nats, "connect", side_effect=RuntimeError("no nats")):
            await db_sync.save_and_publish_segments("m-1", segments)

        self.assertNotIn("_id", segments[0])
        serialized = json.dumps(segments)
        self.assertIn("Hello team", serialized)

    async def test_transcribe_file_requires_real_deepgram(self):
        import io

        from fastapi import HTTPException, UploadFile

        upload = UploadFile(filename="test.webm", file=io.BytesIO(b"fake-audio"))
        with patch.object(ts_main, "dg_client", None), patch.object(ts_main, "has_real_groq", False):
            with self.assertRaises(HTTPException) as ctx:
                await ts_main.transcribe_file(meeting_id="m-1", file=upload)
            self.assertEqual(ctx.exception.status_code, 503)

    async def test_transcribe_url_requires_provider(self):
        from fastapi import HTTPException

        with patch.object(ts_main, "dg_client", None), patch.object(ts_main, "has_real_groq", False):
            with self.assertRaises(HTTPException) as ctx:
                await ts_main.transcribe_url(
                    ts_main.TranscribeUrlRequest(
                        meetingId="m-1",
                        recordingUrl="https://example.com/video.mp4",
                    )
                )
            self.assertEqual(ctx.exception.status_code, 503)

    def test_extract_segments_from_groq(self):
        segs = providers.extract_segments_from_groq(
            "m-1",
            {
                "segments": [
                    {"start": 0.2, "end": 3.4, "text": " Tomorrow task is to complete the NAZ application.", "avg_logprob": -0.15}
                ]
            },
        )
        self.assertEqual(len(segs), 1)
        self.assertEqual(segs[0]["text"], "Tomorrow task is to complete the NAZ application.")
        self.assertEqual(segs[0]["startTimeMs"], 200)
        self.assertEqual(segs[0]["endTimeMs"], 3400)

    def test_sanitize_pg_dsn_strips_pgbouncer(self):
        cleaned = db_sync.sanitize_pg_dsn(
            "postgresql://u:p@host:6543/postgres?pgbouncer=true&sslmode=require&connection_limit=5"
        )
        self.assertEqual(cleaned, "postgresql://u:p@host:6543/postgres?sslmode=require")

    def test_apply_recall_speaker_names_maps_timeline_and_sole_participant(self):
        segs = [
            {"id": "1", "speaker": "Speaker 0", "startTimeMs": 0, "endTimeMs": 5000, "text": "Intro"},
            {"id": "2", "speaker": "Speaker 0", "startTimeMs": 25000, "endTimeMs": 33000, "text": "Task"},
        ]
        timeline = [
            {
                "participant": {"name": "Deepak Mardi"},
                "start_timestamp": {"relative": 24.9},
                "end_timestamp": {"relative": 34.5},
            }
        ]
        participants = [{"name": "Deepak Mardi"}]
        mapped = providers.apply_recall_speaker_names(segs, timeline, participants)
        self.assertEqual(mapped[0]["speaker"], "Deepak Mardi")
        self.assertEqual(mapped[1]["speaker"], "Deepak Mardi")

    def test_extract_segments_falls_back_to_channel_transcript(self):
        class FakeAlt:
            transcript = "Tomorrow task is to complete the NAZ application"
            confidence = 0.97
            words = []

        class FakeChannel:
            alternatives = [FakeAlt()]

        class FakeResults:
            utterances = []
            channels = [FakeChannel()]

        class FakeResponse:
            results = FakeResults()

        segs = providers.extract_segments_from_deepgram("m-1", FakeResponse())
        self.assertEqual(len(segs), 1)
        self.assertEqual(segs[0]["text"], "Tomorrow task is to complete the NAZ application")
        self.assertEqual(segs[0]["speaker"], "Speaker 0")


if __name__ == "__main__":
    unittest.main()
