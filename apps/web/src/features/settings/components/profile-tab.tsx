"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  useChangePassword,
  useDeleteAccount,
  useUpdateProfile,
} from "@/features/auth/hooks/use-auth";
import { ApiError, clearAuthTokens } from "@/lib/api/client";
import { Spinner } from "@/components/ui/ui";
import { SETTINGS_INPUT_CLASS } from "../types";

interface ProfileTabProps {
  initialName: string;
  initialEmail: string;
  onStatus: (msg: string) => void;
}

export function ProfileSettingsTab({ initialName, initialEmail, onStatus }: ProfileTabProps) {
  const router = useRouter();
  const [profileName, setProfileName] = useState(initialName);
  const [profileEmail, setProfileEmail] = useState(initialEmail);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

  const updateProfileMutation = useUpdateProfile();
  const changePasswordMutation = useChangePassword();
  const deleteAccountMutation = useDeleteAccount();

  const savingProfile = updateProfileMutation.isPending;
  const passwordBusy = changePasswordMutation.isPending;
  const deletingAccount = deleteAccountMutation.isPending;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await updateProfileMutation.mutateAsync({ name: profileName, email: profileEmail });
      onStatus("Profile updated.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to update profile.");
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      onStatus("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      onStatus("New passwords do not match.");
      return;
    }
    try {
      await changePasswordMutation.mutateAsync({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      onStatus("Password updated.");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to update password.");
    }
  }

  async function deleteAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!deletePassword) return;
    try {
      await deleteAccountMutation.mutateAsync({ password: deletePassword });
      clearAuthTokens();
      router.replace("/");
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : "Failed to delete account.");
    }
  }

  return (
    <div className="space-y-6">
      <form
        onSubmit={saveProfile}
        className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-3"
      >
        <h2 className="font-semibold text-stone-900">Profile</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            placeholder="Name"
            className={SETTINGS_INPUT_CLASS}
          />
          <input
            type="email"
            value={profileEmail}
            onChange={(e) => setProfileEmail(e.target.value)}
            placeholder="Email"
            className={SETTINGS_INPUT_CLASS}
          />
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
        >
          {savingProfile && <Spinner />}
          {savingProfile ? "Saving..." : "Save Profile"}
        </button>
      </form>

      <form
        onSubmit={changePassword}
        className="border border-stone-200 bg-white rounded-2xl p-5 shadow-xs space-y-3"
      >
        <h2 className="font-semibold text-stone-900">Change Password</h2>
        <div className="grid sm:grid-cols-3 gap-3">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className={SETTINGS_INPUT_CLASS}
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            className={SETTINGS_INPUT_CLASS}
          />
          <input
            type="password"
            required
            minLength={8}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm new password"
            className={SETTINGS_INPUT_CLASS}
          />
        </div>
        <button
          type="submit"
          disabled={passwordBusy}
          className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg shadow-xs transition-colors cursor-pointer"
        >
          {passwordBusy && <Spinner />}
          {passwordBusy ? "Updating..." : "Update Password"}
        </button>
      </form>

      <div className="border border-red-200 bg-red-50/70 rounded-2xl p-5 space-y-3">
        <div>
          <h2 className="font-semibold text-red-900">Danger Zone</h2>
          <p className="text-xs text-red-700/80 mt-1">
            Permanently delete your account, owned workspaces, meetings, and recordings. This action
            cannot be undone.
          </p>
        </div>
        {confirmDeleteAccount ? (
          <form onSubmit={deleteAccount} className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              required
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Enter your password to confirm"
              className="flex-1 min-w-50 px-3 py-2 bg-white border border-red-300 rounded-lg text-sm text-stone-900"
            />
            <button
              type="submit"
              disabled={deletingAccount}
              className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-medium text-sm px-4 py-2 rounded-lg cursor-pointer"
            >
              {deletingAccount && <Spinner />}
              {deletingAccount ? "Deleting..." : "Confirm Account Deletion"}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDeleteAccount(false);
                setDeletePassword("");
              }}
              className="bg-white border border-stone-200 hover:bg-stone-50 text-stone-700 text-sm px-3 py-2 rounded-lg cursor-pointer"
            >
              Cancel
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDeleteAccount(true)}
            className="bg-white hover:bg-red-100 border border-red-300 text-red-700 font-medium text-sm px-4 py-2 rounded-lg transition-colors cursor-pointer"
          >
            Delete Account
          </button>
        )}
      </div>
    </div>
  );
}
