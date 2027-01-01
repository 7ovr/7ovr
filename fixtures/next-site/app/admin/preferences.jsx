"use client";
import { useRouter } from "next/navigation";
import { AdminPreferences, AdminProvider } from "@7ovr/ui/provider";
import { AdminRoot } from "@7ovr/ui/shell";

export function Preferences({ children }) {
  return (
    <AdminPreferences
      namespace="cms"
      defaultLanguage="en"
      documentLanguage
      fallback={
        <AdminProvider>
          <AdminRoot className="min-h-dvh bg-background">7Ovr</AdminRoot>
        </AdminProvider>
      }
      router={useRouter()}
    >
      {children}
    </AdminPreferences>
  );
}
