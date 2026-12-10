"use client";

import Link from "next/link";
import { useState } from "react";
import {
  useCreateActionItem,
  useDeleteActionItem,
  useMarkCarriedOverDone,
  useUpdateActionItem,
} from "../hooks/use-meetings";
import { ApiError } from "@/lib/api/client";
import { CheckCircle2, Circle, History, Pencil, Plus, Trash2 } from "lucide-react";
import { Spinner } from "@/components/ui/ui";
import { ActionItem, CarriedOverActionItem, WorkspacePerson } from "../types";

interface ActionItemsPanelProps {
  meetingId: string;
  actionItems: ActionItem[];
  carriedOverActionItems?: CarriedOverActionItem[];
  workspacePeople: WorkspacePerson[];
  canEdit: boolean;
}

export function ActionItemsPanel({
  meetingId,
  actionItems,
  carriedOverActionItems = [],
  workspacePeople,
  canEdit,
}: ActionItemsPanelProps) {
  const [newTask, setNewTask] = useState("");
  const [newAssigneeId, setNewAssigneeId] = useState("");
  const [newOwner, setNewOwner] = useState("");
  const [newDeadline, setNewDeadline] = useState("");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemTask, setEditItemTask] = useState("");
  const [editItemAssigneeId, setEditItemAssigneeId] = useState("");
  const [editItemOwner, setEditItemOwner] = useState("");
  const [editItemDeadline, setEditItemDeadline] = useState("");
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  const createActionItemMutation = useCreateActionItem(meetingId);
  const updateActionItemMutation = useUpdateActionItem(meetingId);
  const deleteActionItemMutation = useDeleteActionItem(meetingId);
  const markCarriedOverDoneMutation = useMarkCarriedOverDone(meetingId);
  const [markingCarriedId, setMarkingCarriedId] = useState<string | null>(null);
  const creating = createActionItemMutation.isPending;

  async function markCarriedOverDone(item: CarriedOverActionItem) {
    setPanelError(null);
    setMarkingCarriedId(item.id);
    try {
      await markCarriedOverDoneMutation.mutateAsync({
        sourceMeetingId: item.meetingId,
        itemId: item.id,
      });
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to mark item done.");
    } finally {
      setMarkingCarriedId(null);
    }
  }

  async function createActionItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    setPanelError(null);
    const selectedPerson = workspacePeople.find((p) => p.id === newAssigneeId);
    try {
      await createActionItemMutation.mutateAsync({
        task: newTask.trim(),
        assigneeId: newAssigneeId || null,
        ownerName: selectedPerson?.name ?? (newOwner.trim() || "Unassigned"),
        deadline: newDeadline.trim() || undefined,
      });
      setNewTask("");
      setNewAssigneeId("");
      setNewOwner("");
      setNewDeadline("");
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to create action item.");
    }
  }

  async function toggleActionItem(itemId: string, done: boolean) {
    setPanelError(null);
    setTogglingId(itemId);
    try {
      await updateActionItemMutation.mutateAsync({ itemId, done: !done });
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to update action item.");
    } finally {
      setTogglingId(null);
    }
  }

  async function saveActionItemEdit(itemId: string) {
    if (!editItemTask.trim()) return;
    setPanelError(null);
    const selectedPerson = workspacePeople.find((p) => p.id === editItemAssigneeId);
    setSavingId(itemId);
    try {
      await updateActionItemMutation.mutateAsync({
        itemId,
        task: editItemTask.trim(),
        assigneeId: editItemAssigneeId || null,
        ownerName: selectedPerson?.name ?? (editItemOwner.trim() || "Unassigned"),
        deadline: editItemDeadline.trim() || null,
      });
      setEditingItemId(null);
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to save action item.");
    } finally {
      setSavingId(null);
    }
  }

  async function deleteActionItem(itemId: string) {
    setPanelError(null);
    setDeletingId(itemId);
    try {
      await deleteActionItemMutation.mutateAsync(itemId);
    } catch (err) {
      setPanelError(err instanceof ApiError ? err.message : "Failed to delete action item.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <h2 className="font-semibold text-stone-900 mb-3">Action Items</h2>

      {panelError && (
        <p role="alert" className="mb-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {panelError}
        </p>
      )}

      {canEdit && (
        <form onSubmit={createActionItem} className="grid sm:grid-cols-4 gap-2 mb-4">
          <input
            type="text"
            required
            aria-label="New action item task"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="New action item..."
            className="sm:col-span-2 px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
          />
          {workspacePeople.length > 0 ? (
            <select
              aria-label="Assignee"
              value={newAssigneeId}
              onChange={(e) => {
                setNewAssigneeId(e.target.value);
                const person = workspacePeople.find((p) => p.id === e.target.value);
                setNewOwner(person ? person.name : "Unassigned");
              }}
              className="px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 focus:outline-none focus:border-orange-500"
            >
              <option value="">Unassigned</option>
              {workspacePeople.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              aria-label="Owner"
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              placeholder="Owner"
              className="px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
          )}
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="Deadline"
              value={newDeadline}
              onChange={(e) => setNewDeadline(e.target.value)}
              placeholder="Deadline"
              className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
            <button
              type="submit"
              disabled={creating}
              className="px-3 py-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-lg text-sm shrink-0 cursor-pointer"
              title="Add action item"
            >
              {creating ? <Spinner className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            </button>
          </div>
        </form>
      )}

      {actionItems.length === 0 ? (
        <p className="text-sm text-stone-500">No action items extracted yet.</p>
      ) : (
        <div className="space-y-2">
          {actionItems.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-3 p-3 rounded-xl bg-stone-50/80 border border-stone-200/80"
            >
              {canEdit ? (
                <button
                  onClick={() => void toggleActionItem(item.id, item.done)}
                  disabled={togglingId === item.id}
                  className="mt-0.5 text-orange-600 disabled:opacity-50 cursor-pointer"
                >
                  {togglingId === item.id ? (
                    <Spinner className="h-4 w-4 text-orange-600" />
                  ) : item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Circle className="h-4 w-4" />
                  )}
                </button>
              ) : (
                <span className="mt-0.5 text-orange-600">
                  {item.done ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Circle className="h-4 w-4" />
                  )}
                </span>
              )}

              {editingItemId === item.id ? (
                <div className="flex-1 grid sm:grid-cols-3 gap-2">
                  <input
                    value={editItemTask}
                    onChange={(e) => setEditItemTask(e.target.value)}
                    className="sm:col-span-3 px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-sm text-stone-900"
                  />
                  {workspacePeople.length > 0 ? (
                    <select
                      value={editItemAssigneeId}
                      onChange={(e) => {
                        setEditItemAssigneeId(e.target.value);
                        const person = workspacePeople.find((p) => p.id === e.target.value);
                        setEditItemOwner(person ? person.name : "Unassigned");
                      }}
                      className="px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs text-stone-900"
                    >
                      <option value="">Unassigned</option>
                      {workspacePeople.map((person) => (
                        <option key={person.id} value={person.id}>
                          {person.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={editItemOwner}
                      onChange={(e) => setEditItemOwner(e.target.value)}
                      placeholder="Owner"
                      className="px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs text-stone-900"
                    />
                  )}
                  <input
                    value={editItemDeadline}
                    onChange={(e) => setEditItemDeadline(e.target.value)}
                    placeholder="Deadline"
                    className="px-2.5 py-1.5 bg-white border border-stone-300 rounded-lg text-xs text-stone-900"
                  />
                  <div className="flex gap-1">
                    <button
                      onClick={() => void saveActionItemEdit(item.id)}
                      disabled={savingId === item.id}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-medium cursor-pointer"
                    >
                      {savingId === item.id && <Spinner className="h-3 w-3" />}
                      {savingId === item.id ? "Saving..." : "Save"}
                    </button>
                    <button
                      onClick={() => setEditingItemId(null)}
                      disabled={savingId === item.id}
                      className="px-2.5 py-1 bg-white border border-stone-200 text-stone-600 disabled:opacity-50 rounded-lg text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 text-sm">
                  <p className={item.done ? "line-through text-stone-400" : "text-stone-900"}>
                    {item.task}
                  </p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {item.assignee?.name ?? item.ownerName}{" "}
                    {item.deadline ? `· Due ${item.deadline}` : ""}
                  </p>
                </div>
              )}

              {canEdit && editingItemId !== item.id && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      setEditingItemId(item.id);
                      setEditItemTask(item.task);
                      setEditItemAssigneeId(item.assigneeId ?? "");
                      setEditItemOwner(item.ownerName);
                      setEditItemDeadline(item.deadline ?? "");
                    }}
                    className="p-1 text-stone-400 hover:text-stone-900 cursor-pointer"
                    title="Edit"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => void deleteActionItem(item.id)}
                    disabled={deletingId === item.id}
                    className="p-1 text-stone-400 hover:text-red-600 disabled:opacity-50 cursor-pointer"
                    title="Delete"
                  >
                    {deletingId === item.id ? (
                      <Spinner className="h-3.5 w-3.5 text-red-600" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {carriedOverActionItems.length > 0 && (
        <div className="mt-6 pt-5 border-t border-stone-200">
          <div className="flex items-center gap-2 mb-3">
            <History className="h-4 w-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-stone-900">
              Carried Over from Previous Standups
            </h3>
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200">
              {carriedOverActionItems.length}
            </span>
          </div>
          <div className="space-y-2">
            {carriedOverActionItems.map((item) => {
              const sourceDateRaw =
                item.meeting.occurrenceDate ?? item.meeting.startedAt ?? item.meeting.createdAt;
              const sourceDateLabel = new Date(sourceDateRaw).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              });
              const isMarking = markingCarriedId === item.id;

              return (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-xl bg-amber-50/40 border border-amber-200/70"
                >
                  <div className="flex-1 text-sm min-w-0">
                    <p className="text-stone-900">{item.task}</p>
                    <p className="text-xs text-stone-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{item.assignee?.name ?? item.ownerName}</span>
                      {item.deadline && <span>· Due {item.deadline}</span>}
                      <span>·</span>
                      <Link
                        href={`/meeting/${item.meetingId}`}
                        className="text-amber-700 hover:underline font-medium"
                      >
                        From {sourceDateLabel}
                      </Link>
                    </p>
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void markCarriedOverDone(item)}
                      disabled={isMarking}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-emerald-50 text-stone-700 hover:text-emerald-700 border border-stone-200 hover:border-emerald-200 disabled:opacity-50 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer"
                    >
                      {isMarking ? (
                        <Spinner className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      )}
                      {isMarking ? "Saving..." : "Mark Done"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
