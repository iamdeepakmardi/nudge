import { env } from "../config/env.js";
import type {
  ActionItemAssignedPayload,
  DigestPayload,
  EmailVerificationPayload,
  PasswordResetPayload,
  WorkspaceInvitePayload,
} from "../types.js";

async function sendResendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY ?? env.RESEND_API_KEY;
  if (!apiKey || !to) {
    if (!apiKey) {
      console.warn("[notification-service] RESEND_API_KEY unset; skipping email:", subject);
    }
    return false;
  }

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject,
      text,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(`Resend API error (${resp.status})`);
  }
  return true;
}

export async function sendDigestEmail(data: DigestPayload): Promise<boolean> {
  if (!data.recipientEmail) return false;
  const subjectTitle = data.title ? `${data.title} (${data.meetingId})` : data.meetingId;
  const itemsText = (data.actionItems ?? [])
    .map((i) => `- ${i.task ?? ""} (${i.owner ?? "Team"}${i.deadline ? ` — ${i.deadline}` : ""})`)
    .join("\n");
  return sendResendEmail(
    data.recipientEmail,
    `Meeting Digest (${subjectTitle})`,
    `${data.summary ?? "Your meeting summary is ready."}${
      itemsText ? `\n\nAction Items:\n${itemsText}` : ""
    }`
  );
}

export async function sendPasswordResetEmail(data: PasswordResetPayload): Promise<boolean> {
  return sendResendEmail(
    data.email,
    "Reset your Motivecho password",
    `Use this token to reset your password: ${data.resetToken}\n\nThis token expires at ${data.expiresAt}.`
  );
}

export async function sendEmailVerificationEmail(data: EmailVerificationPayload): Promise<boolean> {
  const verifyUrl = `${env.APP_URL}/verify-email?token=${encodeURIComponent(data.verificationToken)}`;
  return sendResendEmail(
    data.email,
    "Verify your Motivecho email address",
    `Hi ${data.name},\n\nPlease verify your email address by opening:\n${verifyUrl}\n\nThis link expires at ${data.expiresAt}.`
  );
}

export async function sendWorkspaceInviteEmail(data: WorkspaceInvitePayload): Promise<boolean> {
  const inviteUrl = `${env.APP_URL}/invite?token=${encodeURIComponent(data.inviteToken)}&email=${encodeURIComponent(data.email)}`;
  return sendResendEmail(
    data.email,
    `${data.inviterName} invited you to ${data.workspaceName} on Motivecho`,
    `Hi,\n\n${data.inviterName} invited you to join "${data.workspaceName}" as a ${data.role}.\n\nAccept your invitation here:\n${inviteUrl}\n\nThis invitation expires at ${data.expiresAt}.`
  );
}

export async function sendActionItemAssignedEmail(data: ActionItemAssignedPayload): Promise<boolean> {
  const meetingUrl = `${env.APP_URL}/meeting/${encodeURIComponent(data.meetingId)}`;
  const deadlineLine = data.deadline ? `\nDeadline: ${data.deadline}` : "";
  return sendResendEmail(
    data.assigneeEmail,
    `New action item assigned in "${data.meetingTitle}"`,
    `Hi ${data.assigneeName},\n\n${data.assignedBy} assigned you an action item from "${data.meetingTitle}":\n\n• ${data.task}${deadlineLine}\n\nView meeting: ${meetingUrl}`
  );
}
