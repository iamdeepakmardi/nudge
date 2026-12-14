export interface SummaryTemplatePreset {
  id: string;
  name: string;
  description: string;
  prompt: string;
  isPreset: true;
}

export const SUMMARY_TEMPLATE_PRESETS: SummaryTemplatePreset[] = [
  {
    id: "general",
    name: "General Meeting",
    description: "Balanced executive summary, key decisions, and action items.",
    prompt: "",
    isPreset: true,
  },
  {
    id: "sales_meddic",
    name: "Sales (MEDDIC)",
    description: "Highlight buyer metrics, economic buyer, decision criteria, pain points, and champion.",
    prompt:
      "Use the MEDDIC sales framework: summarize Metrics, Economic Buyer, Decision Criteria, Decision Process, Identified Pain, and Champion.",
    isPreset: true,
  },
  {
    id: "standup",
    name: "Daily Standup",
    description: "Focus on completed work, today's plan, and blockers per participant.",
    prompt:
      "Structure the summary around what each participant completed, what they are working on next, and any blockers raised.",
    isPreset: true,
  },
  {
    id: "one_on_one",
    name: "1:1 Check-in",
    description: "Capture feedback, growth goals, morale, and follow-up commitments.",
    prompt:
      "Focus on feedback shared, career or project blockers, alignment, and mutual commitments from this 1:1 check-in.",
    isPreset: true,
  },
  {
    id: "interview",
    name: "Candidate Interview",
    description: "Summarize technical/role signals, strengths, concerns, and hiring recommendation.",
    prompt:
      "Evaluate candidate strengths, technical/domain signals, potential concerns or open questions, and overall interview takeaways.",
    isPreset: true,
  },
];

export function resolveTemplatePrompt(
  templateKey: string | null | undefined,
  customTemplates: Array<{ id: string; prompt: string }>
): string | undefined {
  if (!templateKey || templateKey === "general") return undefined;
  const preset = SUMMARY_TEMPLATE_PRESETS.find((p) => p.id === templateKey);
  if (preset) return preset.prompt || undefined;
  const custom = customTemplates.find((t) => t.id === templateKey);
  return custom?.prompt || undefined;
}
