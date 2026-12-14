import { z } from "zod";

export const PlanSchema = z.enum(["free", "pro", "team"]);
export const WorkspaceRoleSchema = z.enum(["owner", "admin", "member", "viewer"]);
export const AutoJoinRuleSchema = z.enum(["all", "external_only", "manual"]);
export const BotStatusSchema = z.enum([
  "idle",
  "joining",
  "in_call",
  "recording",
  "leaving",
  "completed",
  "failed",
]);

export const MeetingStatusSchema = z.enum([
  "scheduled",
  "recording",
  "processing",
  "completed",
  "failed",
]);

export const SentimentLabelSchema = z.enum(["positive", "neutral", "negative", "mixed"]);

export const IntegrationProviderSchema = z.enum([
  "slack",
  "notion",
  "hubspot",
  "linear",
  "jira",
  "asana",
  "salesforce",
  "pipedrive",
  "webhook",
]);

export const CalendarProviderSchema = z.enum(["google", "microsoft"]);

// Zod v4 uses top-level format validators (z.uuid, z.email, z.iso.datetime)
// instead of chained z.string().uuid() for better tree-shaking.
export const UserSchema = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string().min(1),
  plan: PlanSchema,
  emailVerified: z.boolean().optional(),
  createdAt: z.iso.datetime(),
});

export const WorkspaceMemberSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  userId: z.uuid(),
  role: WorkspaceRoleSchema,
  invitedBy: z.string().nullable().optional(),
  createdAt: z.iso.datetime(),
  user: z
    .object({
      id: z.uuid(),
      name: z.string(),
      email: z.email(),
    })
    .optional(),
});

export const MeetingSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  title: z.string().min(1),
  meetingUrl: z.url(),
  status: MeetingStatusSchema,
  aiSummary: z.string().nullable().optional(),
  decisions: z.array(z.string()).optional(),
  sentimentScore: z.number().min(-1).max(1).nullable().optional(),
  sentimentLabel: SentimentLabelSchema.nullable().optional(),
  recordingUrl: z.string().nullable().optional(),
  recordingKey: z.string().nullable().optional(),
  botId: z.string().nullable().optional(),
  botStatus: BotStatusSchema.optional(),
  language: z.string().optional(),
  outputLanguage: z.string().nullable().optional(),
  startedAt: z.iso.datetime().nullable().optional(),
  endedAt: z.iso.datetime().nullable().optional(),
});

export const TranscriptSegmentSchema = z.object({
  id: z.uuid(),
  meetingId: z.uuid(),
  speaker: z.string(),
  text: z.string(),
  startTimeMs: z.number().nonnegative(),
  endTimeMs: z.number().nonnegative(),
  confidence: z.number().min(0).max(1),
  isFinal: z.boolean(),
});

export const ActionItemSummarySchema = z.object({
  owner: z.string().optional(),
  task: z.string().optional(),
  deadline: z.string().optional(),
});

export const ParticipantSummarySchema = z.object({
  name: z.string(),
  talkPct: z.number(),
});

export const SmartChapterSchema = z.object({
  title: z.string().min(1),
  summary: z.string(),
  startTimeMs: z.number().nonnegative(),
  endTimeMs: z.number().nonnegative(),
});

export const TopicTrackerSchema = z.object({
  id: z.uuid(),
  workspaceId: z.uuid(),
  name: z.string().min(1),
  keywords: z.array(z.string().min(1)),
  color: z.string().default("#f97316"),
  enabled: z.boolean().default(true),
});

export const TopicMatchHitSchema = z.object({
  keyword: z.string(),
  segmentId: z.string().optional(),
  speaker: z.string(),
  text: z.string(),
  startTimeMs: z.number().nonnegative(),
});

export const TopicMatchSchema = z.object({
  trackerId: z.string(),
  name: z.string(),
  color: z.string(),
  count: z.number().int().nonnegative(),
  matches: z.array(TopicMatchHitSchema),
});

export const SummaryTemplateSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.uuid().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  prompt: z.string().min(1),
  isDefault: z.boolean().optional(),
  isPreset: z.boolean().optional(),
});

export const BotJoinRequestSchema = z.object({
  meetingId: z.uuid(),
  meetingUrl: z.url(),
  workspaceId: z.uuid().optional(),
  botName: z.string().min(1).optional(),
  consentMessage: z.string().max(500).optional(),
  autoRecord: z.boolean().optional(),
});

export const BotStatusPayloadSchema = z.object({
  meetingId: z.uuid(),
  botId: z.string(),
  status: BotStatusSchema,
  recordingUrl: z.string().optional(),
  recordingKey: z.string().optional(),
  error: z.string().optional(),
});

export const IntegrationConfigSchema = z.object({
  notionApiKey: z.string().optional(),
  notionDatabaseId: z.string().optional(),
  hubspotAccessToken: z.string().optional(),
  hubspotDealId: z.string().optional(),
  slackChannel: z.string().optional(),
  linearApiKey: z.string().optional(),
  linearTeamId: z.string().optional(),
  jiraBaseUrl: z.string().optional(),
  jiraEmail: z.string().optional(),
  jiraApiToken: z.string().optional(),
  jiraProjectKey: z.string().optional(),
  asanaAccessToken: z.string().optional(),
  asanaProjectGid: z.string().optional(),
  salesforceInstanceUrl: z.string().optional(),
  salesforceAccessToken: z.string().optional(),
  pipedriveApiToken: z.string().optional(),
  pipedriveDealId: z.string().optional(),
  webhookSecret: z.string().optional(),
  webhookEvents: z.array(z.string()).optional(),
});

export const SubscriptionSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  dodoCustomerId: z.string(),
  plan: PlanSchema,
  status: z.string(),
  cancelAtPeriodEnd: z.boolean().optional(),
  currentPeriodEnd: z.iso.datetime().nullable().optional(),
  updatedAt: z.iso.datetime(),
});

export const BillingSummarySchema = z.object({
  plan: PlanSchema,
  subscription: SubscriptionSchema.nullable(),
});

export const InvoiceSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  amountCents: z.number().int().nonnegative(),
  currency: z.string(),
  status: z.string(),
  description: z.string().nullable().optional(),
  invoiceUrl: z.string().nullable().optional(),
  createdAt: z.iso.datetime(),
});

export const BillingUsageSchema = z.object({
  plan: PlanSchema,
  meetingsUsed: z.number().int().nonnegative(),
  meetingsLimit: z.number().int().nonnegative(),
  minutesUsed: z.number().nonnegative(),
  minutesLimit: z.number().nonnegative(),
});

// Discriminated union on "type": lets TypeScript narrow event.payload
// automatically when you switch/check on event.type.
export const NATSEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("meeting.started"),
    payload: z.object({
      meetingId: z.uuid(),
      meetingUrl: z.url(),
      workspaceId: z.uuid().optional(),
      botId: z.string().optional(),
      recordingMode: z.enum(["bot", "browser", "upload", "demo"]).optional(),
    }),
  }),
  z.object({
    type: z.literal("bot.status"),
    payload: BotStatusPayloadSchema,
  }),
  z.object({
    type: z.literal("transcript.chunk"),
    payload: TranscriptSegmentSchema,
  }),
  z.object({
    type: z.literal("transcript.complete"),
    payload: z.object({
      meetingId: z.uuid(),
      segments: z.array(TranscriptSegmentSchema),
      transcript: z.string().optional(),
      recordingUrl: z.string().optional(),
      recordingKey: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("ai.complete"),
    payload: z.object({
      meetingId: z.uuid(),
      workspaceId: z.uuid().optional(),
      title: z.string().optional(),
      recipientEmail: z.email().optional(),
      summary: z.string().optional(),
      decisions: z.array(z.string()).optional(),
      sentimentScore: z.number().min(-1).max(1).optional(),
      sentimentLabel: SentimentLabelSchema.optional(),
      actionItems: z.array(ActionItemSummarySchema).optional(),
      participants: z.array(ParticipantSummarySchema).optional(),
      slackWebhookUrl: z.string().optional(),
      notionDatabaseId: z.string().optional(),
      notionApiKey: z.string().optional(),
      hubspotAccessToken: z.string().optional(),
      hubspotDealId: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("ai.failed"),
    payload: z.object({
      meetingId: z.uuid(),
      error: z.string(),
    }),
  }),
  z.object({
    type: z.literal("auth.password_reset"),
    payload: z.object({
      userId: z.uuid(),
      email: z.email(),
      resetToken: z.string(),
      expiresAt: z.iso.datetime(),
    }),
  }),
  z.object({
    type: z.literal("auth.email_verification"),
    payload: z.object({
      userId: z.uuid(),
      email: z.email(),
      name: z.string().optional(),
      verificationToken: z.string(),
      expiresAt: z.iso.datetime(),
    }),
  }),
  z.object({
    type: z.literal("workspace.invite"),
    payload: z.object({
      workspaceId: z.uuid(),
      workspaceName: z.string(),
      email: z.email(),
      role: WorkspaceRoleSchema,
      inviterName: z.string(),
      inviteToken: z.string(),
      expiresAt: z.iso.datetime(),
    }),
  }),
  z.object({
    type: z.literal("action_item.assigned"),
    payload: z.object({
      actionItemId: z.uuid(),
      meetingId: z.uuid(),
      meetingTitle: z.string(),
      task: z.string(),
      assigneeEmail: z.email(),
      assigneeName: z.string(),
      assignedBy: z.string(),
      deadline: z.string().nullable().optional(),
    }),
  }),
]);

export type Plan = z.infer<typeof PlanSchema>;
export type MeetingStatus = z.infer<typeof MeetingStatusSchema>;
export type WorkspaceRole = z.infer<typeof WorkspaceRoleSchema>;
export type AutoJoinRule = z.infer<typeof AutoJoinRuleSchema>;
export type BotStatus = z.infer<typeof BotStatusSchema>;
export type SentimentLabel = z.infer<typeof SentimentLabelSchema>;
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;
export type CalendarProvider = z.infer<typeof CalendarProviderSchema>;
export type SmartChapter = z.infer<typeof SmartChapterSchema>;
export type TopicTracker = z.infer<typeof TopicTrackerSchema>;
export type TopicMatch = z.infer<typeof TopicMatchSchema>;
export type SummaryTemplate = z.infer<typeof SummaryTemplateSchema>;
export type User = z.infer<typeof UserSchema>;
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;
export type Meeting = z.infer<typeof MeetingSchema>;
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;
export type BotJoinRequest = z.infer<typeof BotJoinRequestSchema>;
export type BotStatusPayload = z.infer<typeof BotStatusPayloadSchema>;
export type IntegrationConfig = z.infer<typeof IntegrationConfigSchema>;
export type Subscription = z.infer<typeof SubscriptionSchema>;
export type BillingSummary = z.infer<typeof BillingSummarySchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;
export type BillingUsage = z.infer<typeof BillingUsageSchema>;
export type NATSEvent = z.infer<typeof NATSEventSchema>;
