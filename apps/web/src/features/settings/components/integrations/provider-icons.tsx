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
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
      <path d="M17.5 8.5V6.2a1.9 1.9 0 0 0 1.1-1.7 1.9 1.9 0 1 0-3.8 0c0 .7.4 1.4 1.1 1.7v2.3a4.9 4.9 0 0 0-2.4 1.1L7.3 5a2.1 2.1 0 1 0-1.2 1.4l6 4.5a4.8 4.8 0 0 0-.6 2.3c0 .9.3 1.8.7 2.5l-2 1.9a1.7 1.7 0 1 0 1.2 1.2l2-1.9a4.8 4.8 0 1 0 4.1-8.4zm-.8 7.6a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6z" />
    </svg>
  );
}
