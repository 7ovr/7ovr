"use client";
import { useAnalyticsConsent } from "@7ovr/analytics/react";

export function ConsentSettings({ label }) {
  const { reopen } = useAnalyticsConsent();
  return (
    <footer>
      <button type="button" onClick={reopen}>
        {label}
      </button>
    </footer>
  );
}
