"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/api";
import { CheckCircle2, Circle, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionItem, WorkspacePerson } from "./types";

interface ActionItemsPanelProps {
  meetingId: string;
  actionItems: ActionItem[];
  workspacePeople: WorkspacePerson[];
  canEdit: boolean;
  onReload: () => Promise<void>;
}

export function ActionItemsPanel({
  meetingId,
  actionItems,
  workspacePeople,
  canEdit,
  onReload,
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

  async function createActionItem(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    const selectedPerson = workspacePeople.find((p) => p.id === newAssigneeId);
    const res = await apiFetch(`/api/meetings/${meetingId}/action-items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: newTask.trim(),
        assigneeId: newAssigneeId || null,
        ownerName: selectedPerson?.name ?? (newOwner.trim() || "Unassigned"),
        deadline: newDeadline.trim() || undefined,
      }),
    });
    if (res.ok) {
      setNewTask("");
      setNewAssigneeId("");
      setNewOwner("");
      setNewDeadline("");
      await onReload();
    }
  }

  async function toggleActionItem(itemId: string, done: boolean) {
    await apiFetch(`/api/meetings/${meetingId}/action-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: !done }),
    });
    await onReload();
  }

  async function saveActionItemEdit(itemId: string) {
    if (!editItemTask.trim()) return;
    const selectedPerson = workspacePeople.find((p) => p.id === editItemAssigneeId);
    const res = await apiFetch(`/api/meetings/${meetingId}/action-items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        task: editItemTask.trim(),
        assigneeId: editItemAssigneeId || null,
        ownerName: selectedPerson?.name ?? (editItemOwner.trim() || "Unassigned"),
        deadline: editItemDeadline.trim() || null,
      }),
    });
    if (res.ok) {
      setEditingItemId(null);
      await onReload();
    }
  }

  async function deleteActionItem(itemId: string) {
    await apiFetch(`/api/meetings/${meetingId}/action-items/${itemId}`, { method: "DELETE" });
    await onReload();
  }

  return (
    <div className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs">
      <h2 className="font-semibold text-stone-900 mb-3">Action Items</h2>

      {canEdit && (
        <form onSubmit={createActionItem} className="grid sm:grid-cols-4 gap-2 mb-4">
          <input
            type="text"
            required
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="New action item..."
            className="sm:col-span-2 px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
          />
          {workspacePeople.length > 0 ? (
            <select
              value={newAssigneeId}
              onChange={(e) => {
                setNewAssigneeId(e.target.value);
                const person = workspacePeople.find((p) => p.id === e.target.value);
                if (person) setNewOwner(person.name);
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
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              placeholder="Owner"
              className="px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
          )}
          <div className="flex gap-2">
            <input
              type="text"
              value={newDeadline}
              onChange={(e) => setNewDeadline(e.target.value)}
              placeholder="Deadline"
              className="w-full px-3 py-2 bg-white border border-stone-200 rounded-lg text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-orange-500"
            />
            <button
              type="submit"
              className="px-3 py-2 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-sm shrink-0 cursor-pointer"
              title="Add action item"
            >
              <Plus className="h-4 w-4" />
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
                  className="mt-0.5 text-orange-600 cursor-pointer"
                >
                  {item.done ? (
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
                        if (person) setEditItemOwner(person.name);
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
                      className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-medium cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditingItemId(null)}
                      className="px-2.5 py-1 bg-white border border-stone-200 text-stone-600 rounded-lg text-xs cursor-pointer"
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
                    className="p-1 text-stone-400 hover:text-red-600 cursor-pointer"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
