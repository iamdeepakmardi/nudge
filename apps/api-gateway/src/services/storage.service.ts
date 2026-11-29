import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../lib/env.js";

export interface ObjectStorageAdapter {
  uploadAudio(meetingId: string, body: Buffer, contentType: string, ext?: string): Promise<{ key: string; url: string }>;
  getSignedPlaybackUrl(key: string, expiresInSeconds?: number): Promise<string>;
  getObjectStream(key: string): Promise<{ body: NodeJS.ReadableStream | ReadableStream | unknown; contentType?: string }>;
  deleteObject(key: string): Promise<void>;
}

export class S3ObjectStorageAdapter implements ObjectStorageAdapter {
  private readonly client: S3Client;
  private bucketReady = false;

  constructor(
    private readonly bucket: string = env.S3_RECORDINGS_BUCKET,
    endpoint: string = env.AWS_ENDPOINT_URL
  ) {
    this.client = new S3Client({
      region: env.AWS_DEFAULT_REGION,
      endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
    });
  }

  private async ensureBucket(): Promise<void> {
    if (this.bucketReady) return;
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      this.bucketReady = true;
    } catch {
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.bucketReady = true;
    }
  }

  async uploadAudio(
    meetingId: string,
    body: Buffer,
    contentType: string,
    ext = "webm"
  ): Promise<{ key: string; url: string }> {
    await this.ensureBucket();
    const key = `meetings/${meetingId}/recording-${Date.now()}.${ext}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
      })
    );
    return {
      key,
      url: `/api/meetings/${meetingId}/recording`,
    };
  }

  async getSignedPlaybackUrl(key: string, expiresInSeconds = 3600): Promise<string> {
    await this.ensureBucket();
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      { expiresIn: expiresInSeconds }
    );
  }

  async getObjectStream(key: string) {
    await this.ensureBucket();
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key })
    );
    return {
      body: res.Body,
      contentType: res.ContentType ?? "audio/webm",
    };
  }

  async deleteObject(key: string): Promise<void> {
    await this.ensureBucket();
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key })
    );
  }
}

export const storageAdapter: ObjectStorageAdapter = new S3ObjectStorageAdapter();
