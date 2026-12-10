export interface IntegrationRecord {
  provider: string;
  enabled: boolean;
  webhookUrl: string | null;
  config?: {
    notionApiKey?: string;
    notionDatabaseId?: string;
    hubspotAccessToken?: string;
    hubspotDealId?: string;
  } | null;
  lastTestStatus?: string | null;
}

export interface InvoiceItem {
  id: string;
  amountCents: number;
  currency: string;
  status: string;
  description?: string | null;
  invoiceUrl?: string | null;
  createdAt: string;
}

export interface UsageInfo {
  plan: "free" | "pro" | "team";
  meetingsUsed: number;
  meetingsLimit: number;
  minutesUsed: number;
  minutesLimit: number;
}

export type SettingsTab = "profile" | "workspace" | "integrations" | "billing";

export const SETTINGS_INPUT_CLASS =
  "px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500 focus:ring-2 focus:ring-orange-500/15";
