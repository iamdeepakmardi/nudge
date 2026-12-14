import test from "node:test";
import assert from "node:assert/strict";
import {
  CalendarProviderSchema,
  IntegrationConfigSchema,
  IntegrationProviderSchema,
  NATSEventSchema,
  SmartChapterSchema,
  SummaryTemplateSchema,
  TopicMatchSchema,
  TopicTrackerSchema,
  TranscriptSegmentSchema,
} from "../dist/index.js";

test("TranscriptSegmentSchema validates valid segment", () => {
  const res = TranscriptSegmentSchema.safeParse({
    id: "550e8400-e29b-41d4-a716-446655440000",
    meetingId: "550e8400-e29b-41d4-a716-446655440001",
    speaker: "Speaker 0",
    text: "Hello world",
    startTimeMs: 0,
    endTimeMs: 1200,
    confidence: 0.95,
    isFinal: true,
  });
  assert.equal(res.success, true);
});

test("NATSEventSchema validates ai.complete", () => {
  const res = NATSEventSchema.safeParse({
    type: "ai.complete",
    payload: { meetingId: "550e8400-e29b-41d4-a716-446655440001" },
  });
  assert.equal(res.success, true);
});

test("NATSEventSchema validates auth.email_verification, workspace.invite, and action_item.assigned", () => {
  assert.equal(
    NATSEventSchema.safeParse({
      type: "auth.email_verification",
      payload: {
        userId: "550e8400-e29b-41d4-a716-446655440001",
        email: "user@example.com",
        verificationToken: "tok_123",
        expiresAt: "2026-12-10T19:00:00.000Z",
      },
    }).success,
    true
  );

  assert.equal(
    NATSEventSchema.safeParse({
      type: "workspace.invite",
      payload: {
        workspaceId: "550e8400-e29b-41d4-a716-446655440002",
        workspaceName: "Acme",
        email: "invitee@example.com",
        role: "member",
        inviterName: "Alice",
        inviteToken: "inv_123",
        expiresAt: "2026-12-17T19:00:00.000Z",
      },
    }).success,
    true
  );

  assert.equal(
    NATSEventSchema.safeParse({
      type: "action_item.assigned",
      payload: {
        actionItemId: "550e8400-e29b-41d4-a716-446655440003",
        meetingId: "550e8400-e29b-41d4-a716-446655440004",
        meetingTitle: "Sprint Sync",
        task: "Ship audit fixes",
        assigneeEmail: "dev@example.com",
        assigneeName: "Bob",
        assignedBy: "Alice",
      },
    }).success,
    true
  );
});

test("IntegrationProviderSchema and IntegrationConfigSchema support PM, CRM, and webhook providers", () => {
  for (const provider of [
    "slack",
    "notion",
    "hubspot",
    "linear",
    "jira",
    "asana",
    "salesforce",
    "pipedrive",
    "webhook",
  ]) {
    assert.equal(IntegrationProviderSchema.safeParse(provider).success, true, `expected ${provider} to be valid`);
  }
  assert.equal(IntegrationProviderSchema.safeParse("unknown_provider").success, false);

  const cfg = IntegrationConfigSchema.safeParse({
    linearApiKey: "lin_api_123",
    linearTeamId: "team-1",
    jiraBaseUrl: "https://acme.atlassian.net",
    jiraEmail: "bot@acme.com",
    jiraApiToken: "jira_tok",
    jiraProjectKey: "ENG",
    asanaAccessToken: "asana_tok",
    asanaProjectGid: "12001",
    salesforceInstanceUrl: "https://acme.my.salesforce.com",
    salesforceAccessToken: "sf_tok",
    pipedriveApiToken: "pd_tok",
    pipedriveDealId: "42",
    webhookSecret: "whsec_123",
    webhookEvents: ["meeting.ai_complete", "action_item.created"],
  });
  assert.equal(cfg.success, true);
});

test("CalendarProviderSchema validates google and microsoft", () => {
  assert.equal(CalendarProviderSchema.safeParse("google").success, true);
  assert.equal(CalendarProviderSchema.safeParse("microsoft").success, true);
  assert.equal(CalendarProviderSchema.safeParse("apple").success, false);
});

test("SmartChapterSchema, TopicTrackerSchema, TopicMatchSchema, and SummaryTemplateSchema validate correctly", () => {
  assert.equal(
    SmartChapterSchema.safeParse({
      title: "Pricing Discussion",
      summary: "Reviewed annual discount tiers.",
      startTimeMs: 12000,
      endTimeMs: 45000,
    }).success,
    true
  );

  assert.equal(
    TopicTrackerSchema.safeParse({
      id: "550e8400-e29b-41d4-a716-446655440010",
      workspaceId: "550e8400-e29b-41d4-a716-446655440011",
      name: "Pricing Objections",
      keywords: ["discount", "expensive", "budget"],
      color: "#f97316",
      enabled: true,
    }).success,
    true
  );

  assert.equal(
    TopicMatchSchema.safeParse({
      trackerId: "550e8400-e29b-41d4-a716-446655440010",
      name: "Pricing Objections",
      color: "#f97316",
      count: 1,
      matches: [
        {
          keyword: "discount",
          speaker: "Alice",
          text: "Can we get a 20% discount?",
          startTimeMs: 15000,
        },
      ],
    }).success,
    true
  );

  assert.equal(
    SummaryTemplateSchema.safeParse({
      id: "sales_meddic",
      name: "Sales (MEDDIC)",
      description: "Extract Metrics, Economic Buyer, Decision Criteria, Pain, and Champion.",
      prompt: "Focus on MEDDIC qualification.",
      isPreset: true,
    }).success,
    true
  );
});
