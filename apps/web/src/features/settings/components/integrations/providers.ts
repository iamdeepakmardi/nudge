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
  {
    id: "linear",
    name: "Linear",
    description: "Create Linear issues automatically from meeting action items.",
    accentBg: "bg-[#5E6AD2]/12 text-[#5E6AD2]",
    fields: [
      {
        key: "linearApiKey",
        label: "Personal API Key",
        placeholder: "lin_api_...",
        type: "password",
        required: true,
      },
      {
        key: "linearTeamId",
        label: "Team ID",
        placeholder: "Team UUID",
        type: "text",
        required: true,
      },
    ],
    setupSteps: [
      "Open Linear Settings → Security & Access → Personal API keys and create a key.",
      "Copy your target Team ID from Linear team settings.",
      "Paste both below and click Save & Enable.",
    ],
  },
  {
    id: "jira",
    name: "Jira",
    description: "Send meeting action items directly to a Jira project as Tasks.",
    accentBg: "bg-[#0052CC]/10 text-[#0052CC]",
    fields: [
      {
        key: "jiraBaseUrl",
        label: "Atlassian Site URL",
        placeholder: "https://your-company.atlassian.net",
        type: "url",
        required: true,
      },
      {
        key: "jiraEmail",
        label: "Atlassian Account Email",
        placeholder: "bot@company.com",
        type: "text",
        required: true,
      },
      {
        key: "jiraApiToken",
        label: "API Token",
        placeholder: "ATATT3x...",
        type: "password",
        required: true,
      },
      {
        key: "jiraProjectKey",
        label: "Project Key",
        placeholder: "ENG",
        type: "text",
        required: true,
      },
    ],
    setupSteps: [
      "Generate an API token at id.atlassian.com/manage-profile/security/api-tokens.",
      "Enter your Jira Cloud site URL, account email, token, and target Project Key.",
    ],
  },
  {
    id: "asana",
    name: "Asana",
    description: "Sync meeting action items into an Asana project as tasks.",
    accentBg: "bg-[#F06A6A]/12 text-[#D94E4E]",
    fields: [
      {
        key: "asanaAccessToken",
        label: "Personal Access Token",
        placeholder: "1/1200...",
        type: "password",
        required: true,
      },
      {
        key: "asanaProjectGid",
        label: "Project GID",
        placeholder: "e.g. 1201234567890",
        type: "text",
        required: true,
      },
    ],
    setupSteps: [
      "Create a Personal Access Token in the Asana Developer Console.",
      "Copy the Project GID from your target Asana project URL.",
    ],
  },
  {
    id: "salesforce",
    name: "Salesforce CRM",
    description: "Log AI meeting summaries and decisions as Salesforce Tasks.",
    accentBg: "bg-[#00A1E0]/12 text-[#0070D2]",
    fields: [
      {
        key: "salesforceInstanceUrl",
        label: "Instance URL",
        placeholder: "https://your-org.my.salesforce.com",
        type: "url",
        required: true,
      },
      {
        key: "salesforceAccessToken",
        label: "Access Token",
        placeholder: "00D...",
        type: "password",
        required: true,
      },
    ],
    setupSteps: [
      "Create a Connected App in Salesforce Setup with API access.",
      "Paste your Salesforce My Domain instance URL and OAuth access token.",
    ],
  },
  {
    id: "pipedrive",
    name: "Pipedrive CRM",
    description: "Attach AI meeting notes and action items to Pipedrive deals.",
    accentBg: "bg-stone-900/8 text-stone-900",
    fields: [
      {
        key: "pipedriveApiToken",
        label: "API Token",
        placeholder: "Personal API token",
        type: "password",
        required: true,
      },
      {
        key: "pipedriveDealId",
        label: "Default Deal ID (optional)",
        placeholder: "e.g. 42",
        type: "text",
        required: false,
      },
    ],
    setupSteps: [
      "Find your personal API token in Pipedrive → Settings → Personal preferences → API.",
      "Optionally specify a Deal ID to attach notes directly to a deal.",
    ],
  },
  {
    id: "webhook",
    name: "Zapier / Custom Webhook",
    description: "Trigger Zapier, Make, or custom endpoints with signed JSON payloads.",
    accentBg: "bg-orange-500/12 text-orange-600",
    fields: [
      {
        key: "webhookUrl",
        label: "HTTPS Webhook URL",
        placeholder: "https://hooks.zapier.com/hooks/catch/...",
        type: "url",
        required: true,
      },
      {
        key: "webhookSecret",
        label: "Signing Secret (optional)",
        placeholder: "whsec_...",
        type: "password",
        required: false,
        hint: "Used to compute X-Motivecho-Signature (HMAC-SHA256).",
      },
    ],
    setupSteps: [
      "Create a Catch Hook trigger in Zapier or Make and copy the HTTPS URL.",
      "Optionally set a signing secret to verify X-Motivecho-Signature headers.",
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
    linear: {
      linearApiKey: integrations.linear?.config?.linearApiKey ?? "",
      linearTeamId: integrations.linear?.config?.linearTeamId ?? "",
    },
    jira: {
      jiraBaseUrl: integrations.jira?.config?.jiraBaseUrl ?? "",
      jiraEmail: integrations.jira?.config?.jiraEmail ?? "",
      jiraApiToken: integrations.jira?.config?.jiraApiToken ?? "",
      jiraProjectKey: integrations.jira?.config?.jiraProjectKey ?? "",
    },
    asana: {
      asanaAccessToken: integrations.asana?.config?.asanaAccessToken ?? "",
      asanaProjectGid: integrations.asana?.config?.asanaProjectGid ?? "",
    },
    salesforce: {
      salesforceInstanceUrl: integrations.salesforce?.config?.salesforceInstanceUrl ?? "",
      salesforceAccessToken: integrations.salesforce?.config?.salesforceAccessToken ?? "",
    },
    pipedrive: {
      pipedriveApiToken: integrations.pipedrive?.config?.pipedriveApiToken ?? "",
      pipedriveDealId: integrations.pipedrive?.config?.pipedriveDealId ?? "",
    },
    webhook: {
      webhookUrl: integrations.webhook?.webhookUrl ?? "",
      webhookSecret: integrations.webhook?.config?.webhookSecret ?? "",
    },
  };
}

export function isProviderConfigured(
  provider: IntegrationProvider,
  record?: IntegrationRecord
): boolean {
  if (!record) return false;
  if (provider === "slack" || provider === "webhook") return Boolean(record.webhookUrl?.trim());
  if (provider === "notion") {
    return Boolean(
      record.config?.notionApiKey?.trim() &&
        (record.config?.notionDatabaseId?.trim() || record.webhookUrl?.trim())
    );
  }
  if (provider === "linear") {
    return Boolean(record.config?.linearApiKey?.trim() && record.config?.linearTeamId?.trim());
  }
  if (provider === "jira") {
    return Boolean(
      record.config?.jiraBaseUrl?.trim() &&
        record.config?.jiraEmail?.trim() &&
        record.config?.jiraApiToken?.trim() &&
        record.config?.jiraProjectKey?.trim()
    );
  }
  if (provider === "asana") {
    return Boolean(record.config?.asanaAccessToken?.trim() && record.config?.asanaProjectGid?.trim());
  }
  if (provider === "salesforce") {
    return Boolean(
      record.config?.salesforceInstanceUrl?.trim() && record.config?.salesforceAccessToken?.trim()
    );
  }
  if (provider === "pipedrive") {
    return Boolean(record.config?.pipedriveApiToken?.trim());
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
  if (provider === "webhook") {
    const webhookSecret = values.webhookSecret?.trim() ?? "";
    return {
      enabled,
      webhookUrl: values.webhookUrl?.trim() || null,
      config: webhookSecret ? { webhookSecret } : {},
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
  if (provider === "hubspot") {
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
  const trimmedConfig: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    const t = v?.trim();
    if (t) trimmedConfig[k] = t;
  }
  return {
    enabled,
    config: trimmedConfig,
  };
}
