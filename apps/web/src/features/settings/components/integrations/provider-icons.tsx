import { IntegrationProvider } from "../../api";

export function GoogleCalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M19 4h-1V2h-2v2H8V2H6v2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11z"
      />
      <path fill="#34A853" d="M7 11h4v4H7z" />
      <path fill="#FBBC05" d="M13 11h4v4h-4z" />
      <path fill="#EA4335" d="M7 17h10v2H7z" />
    </svg>
  );
}

export function MicrosoftCalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <rect x="2" y="2" width="9" height="9" fill="#F25022" />
      <rect x="13" y="2" width="9" height="9" fill="#7FBA00" />
      <rect x="2" y="13" width="9" height="9" fill="#00A4EF" />
      <rect x="13" y="13" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

export function ProviderIcon({ provider }: { provider: IntegrationProvider }) {
  if (provider === "slack") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
        <path
          fill="#E01E5A"
          d="M6 15a2 2 0 1 1-2-2h2v2zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5z"
        />
        <path
          fill="#36C5F0"
          d="M9 6a2 2 0 1 1 2-2v2H9zm0 1a2 2 0 1 1 0 4H4a2 2 0 1 1 0-4h5z"
        />
        <path
          fill="#2EB67D"
          d="M18 9a2 2 0 1 1 2 2h-2V9zm-1 0a2 2 0 1 1-4 0V4a2 2 0 1 1 4 0v5z"
        />
        <path
          fill="#ECB22E"
          d="M15 18a2 2 0 1 1-2 2v-2h2zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5z"
        />
      </svg>
    );
  }
  if (provider === "notion") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
        <path d="M4.5 3.8L15.4 3c1.3-.1 1.7.1 2.5.7l2.9 2c.5.4.7.6.7 1.1v12.8c0 .8-.3 1.3-1.3 1.4l-13.2.8c-.8 0-1.2-.1-1.6-.6L3 18.1c-.4-.5-.6-.9-.6-1.5V5.1c0-.7.3-1.2 1.1-1.3h1zm1.3 2.7v11.3c0 .4.2.7.7.7l11.5-.7c.5 0 .7-.3.7-.8V7.2c0-.4-.2-.6-.5-.9l-2.1-1.5c-.3-.2-.6-.3-1-.2L6.4 5.3c-.4 0-.6.3-.6.7v.5zm2.4 2.4h2l3.8 6.1V8.9h1.8v9.3h-1.8l-4-6.4v6.4H8.2V8.9z" />
      </svg>
    );
  }
  if (provider === "linear") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
        <path d="M3.2 13.7a9 9 0 0 0 7.1 7.1l-7.1-7.1zm-.4-2.8l10.3 10.3a9 9 0 0 0 1.8-.4L3.2 9.1a9 9 0 0 0-.4 1.8zm1.5-4.1l12.9 12.9a9 9 0 0 0 1.3-1.1L5.4 5.5a9 9 0 0 0-1.1 1.3zM7.4 4.1l12.5 12.5A9 9 0 0 0 7.4 4.1z" />
      </svg>
    );
  }
  if (provider === "jira") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="#0052CC" aria-hidden="true">
        <path d="M11.5 2L3 10.5l4.2 4.2L15.7 6.2 11.5 2zm1 8.5L8.3 14.7 12.5 19l8.5-8.5-4.2-4.2-4.3 4.2z" />
      </svg>
    );
  }
  if (provider === "asana") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="#F06A6A" aria-hidden="true">
        <circle cx="12" cy="7" r="3.5" />
        <circle cx="6.5" cy="16.5" r="3.5" />
        <circle cx="17.5" cy="16.5" r="3.5" />
      </svg>
    );
  }
  if (provider === "salesforce") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="#00A1E0" aria-hidden="true">
        <path d="M17.5 18H7a4.5 4.5 0 0 1-.6-8.96A5.5 5.5 0 0 1 17 7.6a4.5 4.5 0 0 1 .5 10.4z" />
      </svg>
    );
  }
  if (provider === "pipedrive") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
        <path d="M12 3a6.5 6.5 0 0 0-6.5 6.5V21h3.2v-5.6a5.4 5.4 0 0 0 3.3 1.1A6.5 6.5 0 1 0 12 3zm0 9.8a3.3 3.3 0 1 1 0-6.6 3.3 3.3 0 0 1 0 6.6z" />
      </svg>
    );
  }
  if (provider === "webhook") {
    return (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M18 16.98h-5.99c-1.1 0-1.95.94-2.48 1.9A4 4 0 0 1 2 17c.01-.7.2-1.4.57-2" />
        <path d="m6 17 3.13-5.78c.53-.97.1-2.18-.5-3.1a4 4 0 1 1 6.89-4.06" />
        <path d="m12 6 3.13 5.73C15.66 12.7 16.9 13 18 13a4 4 0 0 1 0 8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
      <path d="M17.5 8.5V6.2a1.9 1.9 0 0 0 1.1-1.7 1.9 1.9 0 1 0-3.8 0c0 .7.4 1.4 1.1 1.7v2.3a4.9 4.9 0 0 0-2.4 1.1L7.3 5a2.1 2.1 0 1 0-1.2 1.4l6 4.5a4.8 4.8 0 0 0-.6 2.3c0 .9.3 1.8.7 2.5l-2 1.9a1.7 1.7 0 1 0 1.2 1.2l2-1.9a4.8 4.8 0 1 0 4.1-8.4zm-.8 7.6a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6z" />
    </svg>
  );
}
