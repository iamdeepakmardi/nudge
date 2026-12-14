import { pushToAsana } from "../providers/asana.js";
import { pushToHubSpot } from "../providers/hubspot.js";
import { pushToJira } from "../providers/jira.js";
import { pushToLinear } from "../providers/linear.js";
import { pushToNotion } from "../providers/notion.js";
import { pushToPipedrive } from "../providers/pipedrive.js";
import { pushToSalesforce } from "../providers/salesforce.js";
import { pushToSlack } from "../providers/slack.js";
import { pushToWebhook } from "../providers/webhook.js";
import { getWorkspaceIntegrations } from "../repositories/integration.repository.js";
import type { AiCompletePayload, WorkspaceIntegrationConfig } from "../types.js";

export interface AiCompleteDispatchResult {
  slack: boolean;
  notion: boolean;
  hubspot: boolean;
  linear: boolean;
  jira: boolean;
  asana: boolean;
  salesforce: boolean;
  pipedrive: boolean;
  webhook: boolean;
}

function settledBool(r: PromiseSettledResult<boolean>): boolean {
  return r.status === "fulfilled" ? r.value : false;
}

export async function handleAiComplete(
  payload: AiCompletePayload,
  lookupIntegrations: (meetingId: string) => Promise<WorkspaceIntegrationConfig | null> = getWorkspaceIntegrations
): Promise<AiCompleteDispatchResult> {
  const workspaceConfig = await lookupIntegrations(payload.meetingId);
  const resolvedTitle = payload.title ?? workspaceConfig?.title;
  const base: AiCompletePayload = {
    ...payload,
    ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
  };

  const shouldPushSlack = workspaceConfig?.slack
    ? workspaceConfig.slack.enabled
    : Boolean(base.slackWebhookUrl?.startsWith("https://"));
  const shouldPushNotion = workspaceConfig?.notion
    ? workspaceConfig.notion.enabled
    : Boolean(base.notionApiKey && base.notionDatabaseId);
  const shouldPushHubspot = Boolean(workspaceConfig?.hubspot?.enabled);
  const shouldPushLinear = Boolean(workspaceConfig?.linear?.enabled);
  const shouldPushJira = Boolean(workspaceConfig?.jira?.enabled);
  const shouldPushAsana = Boolean(workspaceConfig?.asana?.enabled);
  const shouldPushSalesforce = Boolean(workspaceConfig?.salesforce?.enabled);
  const shouldPushPipedrive = Boolean(workspaceConfig?.pipedrive?.enabled);
  const shouldPushWebhook = Boolean(workspaceConfig?.webhook?.enabled);

  const slackPayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.slack?.webhookUrl ?? base.slackWebhookUrl
      ? { slackWebhookUrl: workspaceConfig?.slack?.webhookUrl ?? base.slackWebhookUrl }
      : {}),
  };

  const notionDbId =
    workspaceConfig?.notion?.config?.notionDatabaseId ??
    workspaceConfig?.notion?.webhookUrl ??
    base.notionDatabaseId;
  const notionKey = workspaceConfig?.notion?.config?.notionApiKey ?? base.notionApiKey;
  const notionPayload: AiCompletePayload = {
    ...base,
    ...(notionDbId !== undefined ? { notionDatabaseId: notionDbId } : {}),
    ...(notionKey !== undefined ? { notionApiKey: notionKey } : {}),
  };

  const hubspotToken = workspaceConfig?.hubspot?.config?.hubspotAccessToken ?? base.hubspotAccessToken;
  const hubspotDealId = workspaceConfig?.hubspot?.config?.hubspotDealId ?? base.hubspotDealId;
  const hubspotPayload: AiCompletePayload = {
    ...base,
    ...(hubspotToken !== undefined ? { hubspotAccessToken: hubspotToken } : {}),
    ...(hubspotDealId ? { hubspotDealId } : {}),
  };

  const linearPayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.linear?.config?.linearApiKey ? { linearApiKey: workspaceConfig.linear.config.linearApiKey } : {}),
    ...(workspaceConfig?.linear?.config?.linearTeamId ? { linearTeamId: workspaceConfig.linear.config.linearTeamId } : {}),
  };

  const jiraPayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.jira?.config?.jiraBaseUrl ? { jiraBaseUrl: workspaceConfig.jira.config.jiraBaseUrl } : {}),
    ...(workspaceConfig?.jira?.config?.jiraEmail ? { jiraEmail: workspaceConfig.jira.config.jiraEmail } : {}),
    ...(workspaceConfig?.jira?.config?.jiraApiToken ? { jiraApiToken: workspaceConfig.jira.config.jiraApiToken } : {}),
    ...(workspaceConfig?.jira?.config?.jiraProjectKey ? { jiraProjectKey: workspaceConfig.jira.config.jiraProjectKey } : {}),
  };

  const asanaPayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.asana?.config?.asanaAccessToken ? { asanaAccessToken: workspaceConfig.asana.config.asanaAccessToken } : {}),
    ...(workspaceConfig?.asana?.config?.asanaProjectGid ? { asanaProjectGid: workspaceConfig.asana.config.asanaProjectGid } : {}),
  };

  const salesforcePayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.salesforce?.config?.salesforceInstanceUrl ? { salesforceInstanceUrl: workspaceConfig.salesforce.config.salesforceInstanceUrl } : {}),
    ...(workspaceConfig?.salesforce?.config?.salesforceAccessToken ? { salesforceAccessToken: workspaceConfig.salesforce.config.salesforceAccessToken } : {}),
  };

  const pipedrivePayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.pipedrive?.config?.pipedriveApiToken ? { pipedriveApiToken: workspaceConfig.pipedrive.config.pipedriveApiToken } : {}),
    ...(workspaceConfig?.pipedrive?.config?.pipedriveDealId ? { pipedriveDealId: workspaceConfig.pipedrive.config.pipedriveDealId } : {}),
  };

  const webhookPayload: AiCompletePayload = {
    ...base,
    ...(workspaceConfig?.webhook?.webhookUrl ? { webhookUrl: workspaceConfig.webhook.webhookUrl } : {}),
    ...(workspaceConfig?.webhook?.config?.webhookSecret ? { webhookSecret: workspaceConfig.webhook.config.webhookSecret } : {}),
  };

  const results = await Promise.allSettled([
    shouldPushSlack ? pushToSlack(slackPayload) : Promise.resolve(false),
    shouldPushNotion ? pushToNotion(notionPayload) : Promise.resolve(false),
    shouldPushHubspot ? pushToHubSpot(hubspotPayload) : Promise.resolve(false),
    shouldPushLinear ? pushToLinear(linearPayload) : Promise.resolve(false),
    shouldPushJira ? pushToJira(jiraPayload) : Promise.resolve(false),
    shouldPushAsana ? pushToAsana(asanaPayload) : Promise.resolve(false),
    shouldPushSalesforce ? pushToSalesforce(salesforcePayload) : Promise.resolve(false),
    shouldPushPipedrive ? pushToPipedrive(pipedrivePayload) : Promise.resolve(false),
    shouldPushWebhook ? pushToWebhook(webhookPayload) : Promise.resolve(false),
  ]);

  return {
    slack: settledBool(results[0]!),
    notion: settledBool(results[1]!),
    hubspot: settledBool(results[2]!),
    linear: settledBool(results[3]!),
    jira: settledBool(results[4]!),
    asana: settledBool(results[5]!),
    salesforce: settledBool(results[6]!),
    pipedrive: settledBool(results[7]!),
    webhook: settledBool(results[8]!),
  };
}
