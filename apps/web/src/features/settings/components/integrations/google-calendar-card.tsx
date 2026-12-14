"use client";

import { useState } from "react";
import { ApiError, isSafeRedirectUrl } from "@/lib/api/client";
import { Badge, Button, Card, Spinner } from "@/components/ui/ui";
import { type CalendarProvider, calendarApi } from "../../api";
import { useDisconnectCalendar } from "../../hooks/use-settings";
import { GoogleCalendarIcon, MicrosoftCalendarIcon } from "./provider-icons";

interface GoogleCalendarCardProps {
  provider?: CalendarProvider;
  connected: boolean;
  onStatus: (msg: string) => void;
}

export function GoogleCalendarCard({
  provider = "google",
  connected,
  onStatus,
}: GoogleCalendarCardProps) {
  const isMicrosoft = provider === "microsoft";
  const label = isMicrosoft ? "Microsoft Outlook Calendar" : "Google Calendar";
  const [connecting, setConnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const disconnectMutation = useDisconnectCalendar();
  const disconnecting = disconnectMutation.isPending;

  async function handleConnect() {
    setConnecting(true);
    try {
      const data = await calendarApi.authUrl(provider);
      if (data.codeVerifier) sessionStorage.setItem("motivecho_pkce_verifier", data.codeVerifier);
      if (data.state) sessionStorage.setItem("motivecho_oauth_state", data.state);
      if (data.url) {
        if (!isSafeRedirectUrl(data.url)) {
          onStatus(`Invalid ${label} authorization URL.`);
          return;
        }
        window.location.assign(data.url);
      }
    } catch (err) {
      onStatus(err instanceof ApiError ? err.message : `Failed to start ${label} auth.`);
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    try {
      await disconnectMutation.mutateAsync(provider);
      setConfirmDisconnect(false);
      onStatus(`${label} disconnected.`);
    } catch {
      onStatus(`Failed to disconnect ${label}.`);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
            {isMicrosoft ? <MicrosoftCalendarIcon /> : <GoogleCalendarIcon />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-stone-900">{label}</h3>
              <Badge variant={connected ? "emerald" : "stone"}>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    connected ? "bg-emerald-500" : "bg-stone-400"
                  }`}
                />
                {connected ? "Connected" : "Not connected"}
              </Badge>
            </div>
            <p className="text-xs text-stone-500 mt-1">
              {connected
                ? "Upcoming meetings are synced and visible on your dashboard."
                : "Auto-detect upcoming Google Meet and Zoom calls on your schedule."}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant={connected ? "secondary" : "primary"}
            size="sm"
            onClick={() => void handleConnect()}
            disabled={connecting || disconnecting}
          >
            {connecting && <Spinner className="h-3.5 w-3.5" />}
            {connecting ? "Connecting..." : connected ? "Reconnect" : "Connect Calendar"}
          </Button>

          {connected &&
            (confirmDisconnect ? (
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => void handleDisconnect()}
                  disabled={disconnecting}
                >
                  {disconnecting && <Spinner className="h-3.5 w-3.5" />}
                  Confirm
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmDisconnect(false)}
                  disabled={disconnecting}
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setConfirmDisconnect(true)}
                disabled={connecting || disconnecting}
                className="text-red-600 hover:text-red-700 hover:bg-red-50"
              >
                Disconnect
              </Button>
            ))}
        </div>
      </div>
    </Card>
  );
}
