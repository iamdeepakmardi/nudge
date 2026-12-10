import { pushToHubSpot } from "../providers/hubspot.js";
import { pushToNotion } from "../providers/notion.js";
import { pushToSlack } from "../providers/slack.js";
import { getWorkspaceIntegrations } from "../repositories/integration.repository.js";
import type { AiCompletePayload, WorkspaceIntegrationConfig } from "../types.js";

export async function handleAiComplete(
  payload: AiCompletePayload,
  lookupIntegrations: (meetingId: string) => Promise<WorkspaceIntegrationConfig | null> = getWorkspaceIntegrations
): Promise<{ slack: boolean; notion: boolean; hubspot: boolean }> {
  const workspaceConfig = await lookupIntegrations(payload.meetingId);
  const resolvedTitle = payload.title ?? workspaceConfig?.title;
  const enrichedPayload: AiCompletePayload = {
    ...payload,
    ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
  };

  const shouldPushSlack = workspaceConfig?.slack
    ? workspaceConfig.slack.enabled
    : Boolean(enrichedPayload.slackWebhookUrl?.startsWith("https://"));
  const shouldPushNotion = workspaceConfig?.notion
    ? workspaceConfig.notion.enabled
    : Boolean(enrichedPayload.notionApiKey && enrichedPayload.notionDatabaseId);
  const shouldPushHubspot = workspaceConfig?.hubspot ? workspaceConfig.hubspot.enabled : false;

  const resolvedSlackUrl = workspaceConfig?.slack?.webhookUrl ?? enrichedPayload.slackWebhookUrl;
  const slackPayload: AiCompletePayload = {
    ...enrichedPayload,
    ...(resolvedSlackUrl !== undefined ? { slackWebhookUrl: resolvedSlackUrl } : {}),
  };

  const resolvedNotionDbId =
    workspaceConfig?.notion?.config?.notionDatabaseId ??
    workspaceConfig?.notion?.webhookUrl ??
    enrichedPayload.notionDatabaseId;
  const resolvedNotionKey = workspaceConfig?.notion?.config?.notionApiKey ?? enrichedPayload.notionApiKey;
  const notionPayload: AiCompletePayload = {
    ...enrichedPayload,
    ...(resolvedNotionDbId !== undefined ? { notionDatabaseId: resolvedNotionDbId } : {}),
    ...(resolvedNotionKey !== undefined ? { notionApiKey: resolvedNotionKey } : {}),
  };

  const resolvedHubspotToken =
    workspaceConfig?.hubspot?.config?.hubspotAccessToken ?? enrichedPayload.hubspotAccessToken;
  const resolvedHubspotDealId =
    workspaceConfig?.hubspot?.config?.hubspotDealId ?? enrichedPayload.hubspotDealId;
  const hubspotPayload: AiCompletePayload = {
    ...enrichedPayload,
    ...(resolvedHubspotToken !== undefined ? { hubspotAccessToken: resolvedHubspotToken } : {}),
    ...(resolvedHubspotDealId ? { hubspotDealId: resolvedHubspotDealId } : {}),
  };

  const [slackResult, notionResult, hubspotResult] = await Promise.allSettled([
    shouldPushSlack ? pushToSlack(slackPayload) : Promise.resolve(false),
    shouldPushNotion ? pushToNotion(notionPayload) : Promise.resolve(false),
    shouldPushHubspot ? pushToHubSpot(hubspotPayload) : Promise.resolve(false),
  ]);

  return {
    slack: slackResult.status === "fulfilled" ? slackResult.value : false,
    notion: notionResult.status === "fulfilled" ? notionResult.value : false,
    hubspot: hubspotResult.status === "fulfilled" ? hubspotResult.value : false,
  };
}
