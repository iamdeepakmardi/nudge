"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Tag, Trash2, Sparkles } from "lucide-react";
import { workspacesApi } from "@/features/workspaces/api";
import { Badge, Button, Card } from "@/components/ui/ui";
import { SETTINGS_INPUT_CLASS } from "../types";

export function WorkspaceTrackersAndTemplates({
  workspaceId,
  canManage,
  onStatus,
}: {
  workspaceId: string;
  canManage: boolean;
  onStatus: (msg: string) => void;
}) {
  const qc = useQueryClient();
  const [trackerName, setTrackerName] = useState("");
  const [trackerKeywords, setTrackerKeywords] = useState("");
  const [trackerColor, setTrackerColor] = useState("#f97316");
  const [tplName, setTplName] = useState("");
  const [tplPrompt, setTplPrompt] = useState("");
  const [busy, setBusy] = useState(false);

  const trackersQuery = useQuery({
    queryKey: ["workspace-trackers", workspaceId],
    queryFn: () => workspacesApi.listTrackers(workspaceId),
    enabled: Boolean(workspaceId),
  });

  const templatesQuery = useQuery({
    queryKey: ["workspace-templates", workspaceId],
    queryFn: () => workspacesApi.listTemplates(workspaceId),
    enabled: Boolean(workspaceId),
  });

  async function handleAddTracker(e: React.FormEvent) {
    e.preventDefault();
    const keywords = trackerKeywords
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    if (!trackerName.trim() || keywords.length === 0) return;
    setBusy(true);
    try {
      await workspacesApi.createTracker(workspaceId, {
        name: trackerName.trim(),
        keywords,
        color: trackerColor,
      });
      setTrackerName("");
      setTrackerKeywords("");
      await qc.invalidateQueries({ queryKey: ["workspace-trackers", workspaceId] });
      onStatus("Topic tracker created.");
    } catch {
      onStatus("Failed to create topic tracker.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleTracker(trackerId: string, enabled: boolean) {
    try {
      await workspacesApi.updateTracker(workspaceId, trackerId, { enabled: !enabled });
      await qc.invalidateQueries({ queryKey: ["workspace-trackers", workspaceId] });
    } catch {
      onStatus("Failed to update topic tracker.");
    }
  }

  async function handleDeleteTracker(trackerId: string) {
    try {
      await workspacesApi.deleteTracker(workspaceId, trackerId);
      await qc.invalidateQueries({ queryKey: ["workspace-trackers", workspaceId] });
      onStatus("Topic tracker deleted.");
    } catch {
      onStatus("Failed to delete topic tracker.");
    }
  }

  async function handleAddTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!tplName.trim() || !tplPrompt.trim()) return;
    setBusy(true);
    try {
      await workspacesApi.createTemplate(workspaceId, {
        name: tplName.trim(),
        prompt: tplPrompt.trim(),
      });
      setTplName("");
      setTplPrompt("");
      await qc.invalidateQueries({ queryKey: ["workspace-templates", workspaceId] });
      onStatus("Custom summary template saved.");
    } catch {
      onStatus("Failed to save summary template.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteTemplate(templateId: string) {
    try {
      await workspacesApi.deleteTemplate(workspaceId, templateId);
      await qc.invalidateQueries({ queryKey: ["workspace-templates", workspaceId] });
      onStatus("Summary template deleted.");
    } catch {
      onStatus("Failed to delete summary template.");
    }
  }

  const trackers = trackersQuery.data?.trackers ?? [];
  const presets = templatesQuery.data?.presets ?? [];
  const customTemplates = templatesQuery.data?.templates ?? [];

  return (
    <>
      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-stone-900 flex items-center gap-2">
              <Tag className="h-4 w-4 text-orange-600" />
              Topic Trackers
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Automatically flag keywords and phrases across every meeting transcript.
            </p>
          </div>
          <Badge variant="stone">{trackers.length} trackers</Badge>
        </div>

        {canManage && (
          <form onSubmit={handleAddTracker} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <input
              type="text"
              placeholder="Tracker name (e.g. Pricing)"
              value={trackerName}
              onChange={(e) => setTrackerName(e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} sm:col-span-4`}
            />
            <input
              type="text"
              placeholder="Keywords (comma-separated: discount, budget)"
              value={trackerKeywords}
              onChange={(e) => setTrackerKeywords(e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} sm:col-span-5`}
            />
            <input
              type="color"
              aria-label="Tracker color"
              value={trackerColor}
              onChange={(e) => setTrackerColor(e.target.value)}
              className="h-9 w-full sm:col-span-1 rounded-lg border border-stone-200 bg-white p-1 cursor-pointer"
            />
            <Button type="submit" disabled={busy} className="sm:col-span-2">
              <Plus className="h-3.5 w-3.5" />
              Add
            </Button>
          </form>
        )}

        <div className="space-y-2">
          {trackers.map((t) => (
            <div
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: t.color }}
                />
                <span className="text-sm font-medium text-stone-900">{t.name}</span>
                <span className="text-xs text-stone-500 truncate">
                  {t.keywords.join(", ")}
                </span>
              </div>
              {canManage && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleTracker(t.id, t.enabled)}
                    className={`text-xs px-2 py-1 rounded-md border cursor-pointer ${
                      t.enabled
                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                        : "bg-stone-100 text-stone-500 border-stone-200"
                    }`}
                  >
                    {t.enabled ? "Enabled" : "Paused"}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete tracker"
                    onClick={() => void handleDeleteTracker(t.id)}
                    className="text-stone-400 hover:text-red-600 p-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-stone-900 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-orange-600" />
              AI Summary Templates
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Choose built-in presets or create custom prompts for your team&apos;s meeting types.
            </p>
          </div>
          <Badge variant="stone">{presets.length + customTemplates.length} templates</Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {presets.map((p) => (
            <div key={p.id} className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-stone-900">{p.name}</span>
                <Badge variant="stone">Preset</Badge>
              </div>
              <p className="text-xs text-stone-500 mt-1">{p.description}</p>
            </div>
          ))}
          {customTemplates.map((t) => (
            <div key={t.id} className="rounded-xl border border-orange-200 bg-orange-50/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-stone-900">{t.name}</span>
                {canManage && (
                  <button
                    type="button"
                    aria-label="Delete template"
                    onClick={() => void handleDeleteTemplate(t.id)}
                    className="text-stone-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <p className="text-xs text-stone-600 mt-1 line-clamp-2">{t.prompt}</p>
            </div>
          ))}
        </div>

        {canManage && (
          <form onSubmit={handleAddTemplate} className="space-y-2 pt-2 border-t border-stone-100">
            <input
              type="text"
              placeholder="Custom template name (e.g. Sprint Retrospective)"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} w-full`}
            />
            <textarea
              rows={2}
              placeholder="LLM prompt instructions (e.g. Extract what went well, what didn't, and concrete experiments.)"
              value={tplPrompt}
              onChange={(e) => setTplPrompt(e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} w-full`}
            />
            <Button type="submit" disabled={busy} size="sm">
              <Plus className="h-3.5 w-3.5" />
              Save Custom Template
            </Button>
          </form>
        )}
      </Card>
    </>
  );
}
