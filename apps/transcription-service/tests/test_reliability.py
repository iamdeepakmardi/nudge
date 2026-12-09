import asyncio
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import db_sync
import main as transcription_main
import providers
import storage


class TranscriptionReliabilityTests(unittest.TestCase):
    def test_s3_upload_error_captures_backend_error(self):
        fake_s3 = MagicMock()
        fake_s3.head_bucket.side_effect = RuntimeError("s3 down")
        with patch.object(storage.s3_storage, "_client", fake_s3), \
             patch.object(storage.s3_storage, "_bucket_ready", False), \
             patch.object(storage, "capture_backend_error") as capture_mock:
            result = storage.s3_storage.upload_audio_sync("m-1", b"audio-bytes")
            self.assertIsNone(result)
            capture_mock.assert_called_once()
            self.assertEqual(capture_mock.call_args.args[0], "s3_upload")

    def test_update_segment_in_postgres_sync_executes_parameterized_update(self):
        fake_cursor = MagicMock()
        fake_conn = MagicMock()
        fake_conn.cursor.return_value.__enter__.return_value = fake_cursor

        with patch.object(db_sync.settings, "DATABASE_URL", "postgresql://u:p@localhost:5432/db"), \
             patch.object(db_sync.psycopg2, "connect", return_value=fake_conn):
            db_sync.update_segment_in_postgres_sync("m-1", "seg-1", text="Updated", speaker="Alice")

        fake_cursor.execute.assert_called_once()
        sql, params = fake_cursor.execute.call_args.args
        self.assertIn('UPDATE "TranscriptSegment" SET', sql)
        self.assertEqual(params, ("Updated", "Alice", "m-1", "seg-1"))
        fake_conn.close.assert_called_once()

    def test_rename_speaker_in_postgres_sync_executes_update(self):
        fake_cursor = MagicMock()
        fake_conn = MagicMock()
        fake_conn.cursor.return_value.__enter__.return_value = fake_cursor

        with patch.object(db_sync.settings, "DATABASE_URL", "postgresql://u:p@localhost:5432/db"), \
             patch.object(db_sync.psycopg2, "connect", return_value=fake_conn):
            db_sync.rename_speaker_in_postgres_sync("m-1", "Speaker 0", "Bob")

        fake_cursor.execute.assert_called_once()
        sql, params = fake_cursor.execute.call_args.args
        self.assertIn('SET "speaker" = %s', sql)
        self.assertEqual(params, ("Bob", "m-1", "Speaker 0"))

    def test_update_segment_and_rename_speaker_endpoints_sync_mongo_and_postgres(self):
        fake_transcripts = MagicMock()
        fake_transcripts.update_one = AsyncMock()
        fake_transcripts.update_many = AsyncMock()

        with patch.object(transcription_main.db, "transcripts", fake_transcripts), \
             patch.object(transcription_main, "update_segment_in_postgres_sync") as pg_update, \
             patch.object(transcription_main, "rename_speaker_in_postgres_sync") as pg_rename:
            res1 = asyncio.run(
                transcription_main.update_segment(
                    "m-1",
                    "seg-1",
                    transcription_main.UpdateSegmentRequest(text="Hello", speaker="Alice"),
                )
            )
            res2 = asyncio.run(
                transcription_main.rename_speaker(
                    "m-1",
                    transcription_main.RenameSpeakerRequest(oldSpeaker="Alice", newSpeaker="Bob"),
                )
            )

        self.assertEqual(res1, {"updated": True, "segmentId": "seg-1"})
        self.assertEqual(res2, {"updated": True, "oldSpeaker": "Alice", "newSpeaker": "Bob"})
        fake_transcripts.update_one.assert_awaited_once()
        fake_transcripts.update_many.assert_awaited_once()
        pg_update.assert_called_once_with("m-1", "seg-1", "Hello", "Alice")
        pg_rename.assert_called_once_with("m-1", "Alice", "Bob")

    def test_transcribe_with_groq_retries_on_429_then_succeeds(self):
        resp_429 = MagicMock(status_code=429, text="rate limit")
        resp_200 = MagicMock(status_code=200)
        resp_200.json.return_value = {
            "segments": [{"start": 0.0, "end": 1.5, "text": "Hello team", "avg_logprob": -0.1}]
        }

        fake_client = AsyncMock()
        fake_client.post = AsyncMock(side_effect=[resp_429, resp_200])
        fake_client.__aenter__ = AsyncMock(return_value=fake_client)
        fake_client.__aexit__ = AsyncMock(return_value=False)

        with patch.object(providers.httpx, "AsyncClient", return_value=fake_client), \
             patch.object(providers.asyncio, "sleep", AsyncMock()):
            segs = asyncio.run(
                providers.transcribe_with_groq("m-1", b"audio", "audio/webm", "webm")
            )

        self.assertEqual(len(segs), 1)
        self.assertEqual(segs[0]["text"], "Hello team")
        self.assertEqual(fake_client.post.await_count, 2)

    def test_save_and_publish_segments_retries_nats_and_succeeds(self):
        fake_transcripts = MagicMock()
        fake_transcripts.delete_many = AsyncMock()
        fake_transcripts.insert_many = AsyncMock()

        fake_nc = AsyncMock()
        with patch.object(db_sync.db, "transcripts", fake_transcripts), \
             patch.object(db_sync, "sync_segments_to_postgres_sync"), \
             patch.object(db_sync.nats, "connect", AsyncMock(side_effect=[RuntimeError("nats down"), fake_nc])), \
             patch.object(db_sync.asyncio, "sleep", AsyncMock()), \
             patch.object(db_sync, "capture_backend_error") as capture_mock:
            asyncio.run(
                db_sync.save_and_publish_segments(
                    "m-1",
                    [{"id": "s-1", "meetingId": "m-1", "speaker": "Alex", "text": "Hi"}],
                )
            )

        capture_mock.assert_not_called()
        fake_nc.flush.assert_awaited_once()
        fake_nc.close.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
