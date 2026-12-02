import { IntegrationProvider } from "../../api";
import { IntegrationRecord } from "../../types";

export interface ProviderField {
  key: string;
  label: string;
  placeholder: string;
  type: "url" | "password" | "text";
  required?: boolean;
  hint?: string;
}

export interface ProviderConfig {
  id: IntegrationProvider;
  name: string;
  description: string;
  accentBg: string;
  fields: ProviderField[];
  setupSteps: string[];
}

export const PROVIDERS: ProviderConfig[] = [
  {
    id: "slack",
    name: "Slack",
    description: "Post executive summaries and action items to a Slack channel.",
    accentBg: "bg-[#4A154B]/10 text-[#4A154B]",
    fields: [
      {
        key: "webhookUrl",
        label: "Incoming Webhook URL",
        placeholder: "https://hooks.slack.com/services/T000/B000/XXXX",
        type: "url",
        required: true,
        hint: "Starts with https://hooks.slack.com/services/",
      },
    ],
    setupSteps: [
      "Open your Slack workspace App Directory and create or select an app.",
      "Enable Incoming Webhooks and add a new webhook to your target channel.",
      "Copy the generated Webhook URL and paste it below.",
    ],
  },
  {
    id: "notion",
    name: "Notion",
    description: "Sync meeting pages and action items to a Notion database.",
    accentBg: "bg-stone-900/8 text-stone-900",
    fields: [
      {
        key: "notionApiKey",
        label: "Internal Integration Token",
        placeholder: "secret_...",
        type: "password",
        required: true,
      },
      {
        key: "notionDatabaseId",
        label: "Database ID",
        placeholder: "32-character database ID",
        type: "text",
        required: true,
        hint: "Found in the Notion database URL before ?v=",
      },
    ],
    setupSteps: [
      "Create an Internal Integration at notion.so/my-integrations and copy the secret token.",
      "Open your target Notion database, click ··· → Connections, and invite your integration.",
      "Copy the 32-character Database ID from the database URL.",
    ],
  },
  {
    id: "hubspot",
    name: "HubSpot CRM",
    description: "Log AI meeting notes and decisions directly to HubSpot CRM.",
    accentBg: "bg-[#FF7A59]/12 text-[#FF5C35]",
    fields: [
      {
        key: "hubspotAccessToken",
        label: "Private App Access Token",
        placeholder: "pat-na1-...",
        type: "password",
        required: true,
      },
      {
        key: "hubspotDealId",
        label: "Default Deal ID (optional)",
        placeholder: "e.g. 123456789",
        type: "text",
        required: false,
        hint: "Leave blank to log notes without pinning to a single deal.",
      },
    ],
    setupSteps: [
      "In HubSpot Settings → Integrations → Private Apps, create a new Private App.",
      "Grant scopes for CRM notes and deals (crm.objects.deals.read, crm.objects.notes.write).",
      "Copy the Private App Access Token and paste it below.",
    ],
  },
];

export type DraftMap = Record<IntegrationProvider, Record<string, string>>;

export function buildDrafts(integrations: Record<string, IntegrationRecord>): DraftMap {
  return {
    slack: {
      webhookUrl: integrations.slack?.webhookUrl ?? "",
    },
    notion: {
      notionApiKey: integrations.notion?.config?.notionApiKey ?? "",
      notionDatabaseId:
        integrations.notion?.config?.notionDatabaseId ?? integrations.notion?.webhookUrl ?? "",
    },
    hubspot: {
      hubspotAccessToken: integrations.hubspot?.config?.hubspotAccessToken ?? "",
      hubspotDealId: integrations.hubspot?.config?.hubspotDealId ?? "",
    },
  };
}

export function isProviderConfigured(
  provider: IntegrationProvider,
  record?: IntegrationRecord
): boolean {
  if (!record) return false;
  if (provider === "slack") return Boolean(record.webhookUrl?.trim());
  if (provider === "notion") {
    return Boolean(
      record.config?.notionApiKey?.trim() &&
        (record.config?.notionDatabaseId?.trim() || record.webhookUrl?.trim())
    );
  }
  return Boolean(record.config?.hubspotAccessToken?.trim());
}

export function providerName(provider: IntegrationProvider): string {
  return PROVIDERS.find((p) => p.id === provider)?.name ?? provider;
}

export function buildProviderPayload(
  provider: IntegrationProvider,
  values: Record<string, string>,
  enabled: boolean
): { enabled: boolean; webhookUrl?: string | null; config?: Record<string, string> } {
  if (provider === "slack") {
    return {
      enabled,
      webhookUrl: values.webhookUrl?.trim() || null,
    };
  }
  if (provider === "notion") {
    const notionApiKey = values.notionApiKey?.trim() ?? "";
    const notionDatabaseId = values.notionDatabaseId?.trim() ?? "";
    return {
      enabled,
      webhookUrl: notionDatabaseId || null,
      config: { notionApiKey, notionDatabaseId },
    };
  }
  const hubspotAccessToken = values.hubspotAccessToken?.trim() ?? "";
  const hubspotDealId = values.hubspotDealId?.trim() ?? "";
  return {
    enabled,
    config: {
      hubspotAccessToken,
      ...(hubspotDealId ? { hubspotDealId } : {}),
    },
  };
}
