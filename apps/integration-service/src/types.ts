export interface AiCompletePayload {
  meetingId: string;
  workspaceId?: string;
  title?: string;
  summary?: string;
  decisions?: string[];
  actionItems?: Array<{ owner?: string; task?: string; deadline?: string }>;
  slackWebhookUrl?: string;
  notionDatabaseId?: string;
  notionApiKey?: string;
  hubspotAccessToken?: string;
  hubspotDealId?: string;
}

export interface ProviderSetting {
  enabled: boolean;
  webhookUrl: string | null;
  config?: Record<string, string> | null;
}

export interface WorkspaceIntegrationConfig {
  title?: string;
  slack?: ProviderSetting;
  notion?: ProviderSetting;
  hubspot?: ProviderSetting;
}
