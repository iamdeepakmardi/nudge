export interface DigestPayload {
  meetingId: string;
  title?: string;
  recipientEmail?: string;
  summary?: string;
  actionItems?: Array<{ owner?: string; task?: string; deadline?: string }>;
  slackWebhookUrl?: string;
}
