import time
from typing import Optional, Tuple

import boto3
from botocore.exceptions import ClientError

from config import capture_backend_error, settings


class S3AudioStorage:
    """Uploads meeting audio blobs to S3 / LocalStack."""

    def __init__(self) -> None:
        self._bucket_ready = False
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.AWS_ENDPOINT_URL or None,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=settings.AWS_DEFAULT_REGION,
        )

    def _ensure_bucket(self) -> None:
        if self._bucket_ready:
            return
        try:
            self._client.head_bucket(Bucket=settings.S3_RECORDINGS_BUCKET)
            self._bucket_ready = True
        except ClientError:
            self._client.create_bucket(Bucket=settings.S3_RECORDINGS_BUCKET)
            self._bucket_ready = True

    def upload_audio_sync(
        self,
        meeting_id: str,
        audio_bytes: bytes,
        content_type: str = "audio/webm",
        ext: str = "webm",
    ) -> Optional[Tuple[str, str]]:
        if not audio_bytes:
            return None
        try:
            self._ensure_bucket()
            key = f"meetings/{meeting_id}/recording-{int(time.time() * 1000)}.{ext}"
            self._client.put_object(
                Bucket=settings.S3_RECORDINGS_BUCKET,
                Key=key,
                Body=audio_bytes,
                ContentType=content_type,
            )
            return key, f"/api/meetings/{meeting_id}/recording"
        except Exception as exc:
            capture_backend_error("s3_upload", exc, meetingId=meeting_id)
            return None


s3_storage = S3AudioStorage()
