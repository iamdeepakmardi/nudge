"use client";

import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  HelpCircle,
  Settings2,
  Trash2,
} from "lucide-react";
import { Badge, Button, Card, Input, Spinner } from "@/components/ui/ui";
import { IntegrationRecord } from "../../types";
import { ProviderIcon } from "./provider-icons";
import { ProviderConfig, isProviderConfigured } from "./providers";

interface WorkspaceIntegrationCardProps {
  provider: ProviderConfig;
  record?: IntegrationRecord;
  draft: Record<string, string>;
  isDirty: boolean;
  isExpanded: boolean;
  pendingAction: string | null;
  feedback?: { type: "success" | "error"; text: string };
  onFieldChange: (key: string, value: string) => void;
  onExpand: () => void;
  onClose: () => void;
  onSave: (enabled: boolean, actionType: "save" | "toggle") => void;
  onTest: () => void;
  onDelete: () => void;
}

export function WorkspaceIntegrationCard({
  provider,
  record,
  draft,
  isDirty,
  isExpanded,
  pendingAction,
  feedback,
  onFieldChange,
  onExpand,
  onClose,
  onSave,
  onTest,
  onDelete,
}: WorkspaceIntegrationCardProps) {
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [guideOpen, setGuideOpen] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const configured = isProviderConfigured(provider.id, record);
  const enabled = Boolean(record?.enabled);
  const isPending = pendingAction?.startsWith(`${provider.id}:`) ?? false;
  const missingRequired = provider.fields.some(
    (field) => field.required && !draft[field.key]?.trim()
  );

  return (
    <Card
      className={`p-5 transition-all flex flex-col justify-between gap-4 ${
        isExpanded ? "md:col-span-2 ring-2 ring-orange-500/15 border-orange-300" : ""
      }`}
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${provider.accentBg}`}
          >
            <ProviderIcon provider={provider.id} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-stone-900">{provider.name}</h3>
              {configured ? (
                <Badge variant={enabled ? "emerald" : "amber"}>
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      enabled ? "bg-emerald-500" : "bg-amber-500"
                    }`}
                  />
                  {enabled ? "Active" : "Paused"}
                </Badge>
              ) : (
                <Badge variant="stone">Not connected</Badge>
              )}
              {isDirty && <Badge variant="orange">Unsaved</Badge>}
            </div>
            <p className="text-xs text-stone-500 mt-1">{provider.description}</p>
          </div>
        </div>

        {configured && (
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={`Toggle ${provider.name}`}
            disabled={isPending}
            onClick={() => onSave(!enabled, "toggle")}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:opacity-50 ${
              enabled ? "bg-orange-600" : "bg-stone-200"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                enabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        )}
      </div>

      {/* Last test status or inline feedback */}
      {(feedback || record?.lastTestStatus) && (
        <div
          className={`rounded-xl px-3 py-2 text-xs flex items-center gap-2 border ${
            feedback
              ? feedback.type === "error"
                ? "bg-red-50 border-red-200 text-red-700"
                : "bg-emerald-50 border-emerald-200 text-emerald-700"
              : "bg-stone-50 border-stone-200 text-stone-600"
          }`}
        >
          {feedback?.type === "error" ||
          (!feedback && record?.lastTestStatus?.startsWith("error:")) ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          )}
          <span className="truncate">
            {feedback ? feedback.text : `Last test: ${record?.lastTestStatus}`}
          </span>
        </div>
      )}

      {/* Expanded Configuration Form */}
      {isExpanded ? (
        <div className="pt-3 border-t border-stone-100 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {provider.fields.map((field) => {
              const fieldKey = `${provider.id}:${field.key}`;
              const isSecret = field.type === "password";
              const isRevealed = Boolean(revealedSecrets[field.key]);
              const inputType = isSecret && isRevealed ? "text" : field.type;

              return (
                <div
                  key={field.key}
                  className={provider.fields.length === 1 ? "sm:col-span-2" : ""}
                >
                  <label
                    htmlFor={fieldKey}
                    className="block text-xs font-medium text-stone-700 mb-1"
                  >
                    {field.label}
                  </label>
                  <div className="relative">
                    <Input
                      id={fieldKey}
                      type={inputType}
                      value={draft[field.key] ?? ""}
                      onChange={(e) => onFieldChange(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      className={isSecret ? "pr-9" : ""}
                    />
                    {isSecret && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSecrets((prev) => ({
                            ...prev,
                            [field.key]: !prev[field.key],
                          }))
                        }
                        aria-label={isRevealed ? "Hide secret" : "Show secret"}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
                      >
                        {isRevealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    )}
                  </div>
                  {field.hint && <p className="text-[11px] text-stone-400 mt-1">{field.hint}</p>}
                </div>
              );
            })}
          </div>

          {/* Collapsible Setup Guide */}
          <div className="rounded-xl border border-stone-200/80 bg-stone-50/70">
            <button
              type="button"
              onClick={() => setGuideOpen((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-stone-700 hover:text-stone-900 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <HelpCircle className="h-3.5 w-3.5 text-stone-400" />
                How to set up {provider.name}
              </span>
              {guideOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-stone-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-stone-400" />
              )}
            </button>
            {guideOpen && (
              <ol className="px-3.5 pb-3 space-y-1.5 text-xs text-stone-600 list-decimal list-inside border-t border-stone-200/60 pt-2.5">
                {provider.setupSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
          </div>

          {/* Config Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isPending || missingRequired}
                onClick={() => onSave(configured ? enabled : true, "save")}
              >
                {pendingAction === `${provider.id}:save` && <Spinner className="h-3.5 w-3.5" />}
                {pendingAction === `${provider.id}:save`
                  ? "Saving..."
                  : configured
                    ? "Save Changes"
                    : `Connect ${provider.name}`}
              </Button>

              {configured && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isPending || isDirty}
                  title={isDirty ? "Save changes before testing" : undefined}
                  onClick={onTest}
                >
                  {pendingAction === `${provider.id}:test` && <Spinner className="h-3.5 w-3.5" />}
                  {pendingAction === `${provider.id}:test` ? "Testing..." : "Test Connection"}
                </Button>
              )}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isPending}
                onClick={() => {
                  setConfirmDisconnect(false);
                  onClose();
                }}
              >
                Close
              </Button>
            </div>

            {configured &&
              (confirmDisconnect ? (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-stone-500">Disconnect?</span>
                  <Button
                    type="button"
                    variant="danger"
                    size="sm"
                    disabled={isPending}
                    onClick={() => {
                      setConfirmDisconnect(false);
                      onDelete();
                    }}
                  >
                    {pendingAction === `${provider.id}:delete` && (
                      <Spinner className="h-3.5 w-3.5" />
                    )}
                    Confirm
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isPending}
                    onClick={() => setConfirmDisconnect(false)}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isPending}
                  onClick={() => setConfirmDisconnect(true)}
                  className="text-red-600 hover:text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Disconnect
                </Button>
              ))}
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-stone-100">
          <Button
            type="button"
            variant={configured ? "secondary" : "primary"}
            size="sm"
            onClick={() => {
              setConfirmDisconnect(false);
              onExpand();
            }}
          >
            <Settings2 className="h-3.5 w-3.5" />
            {configured ? "Configure" : "Connect"}
          </Button>

          {configured && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isPending || isDirty}
              onClick={onTest}
            >
              {pendingAction === `${provider.id}:test` && <Spinner className="h-3.5 w-3.5" />}
              {pendingAction === `${provider.id}:test` ? "Testing..." : "Test"}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
