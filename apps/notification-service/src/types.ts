export interface DigestPayload {
  meetingId: string;
  title?: string;
  recipientEmail?: string;
  summary?: string;
  actionItems?: Array<{ owner?: string; task?: string; deadline?: string }>;
  slackWebhookUrl?: string;
}

export interface PasswordResetPayload {
  userId: string;
  email: string;
  resetToken: string;
  expiresAt: string;
}

export interface WorkspaceInvitePayload {
  workspaceId: string;
  workspaceName: string;
  email: string;
  role: string;
  inviterName: string;
  inviteToken: string;
  expiresAt: string;
}

export interface EmailVerificationPayload {
  userId: string;
  email: string;
  name: string;
  verificationToken: string;
  expiresAt: string;
}

export interface ActionItemAssignedPayload {
  actionItemId: string;
  meetingId: string;
  meetingTitle: string;
  task: string;
  deadline?: string | null;
  assigneeEmail: string;
  assigneeName: string;
  assignedBy: string;
}

export type NotificationJobData =
  | DigestPayload
  | PasswordResetPayload
  | WorkspaceInvitePayload
  | EmailVerificationPayload
  | ActionItemAssignedPayload;
