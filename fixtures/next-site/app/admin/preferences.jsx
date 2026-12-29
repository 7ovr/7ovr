"use client";
import { useRouter } from "next/navigation";
import { AdminPreferences } from "@7ovr/ui/provider";

export function Preferences({ children }) {
  return (
    <AdminPreferences
      namespace="cms"
      defaultLanguage="en"
      documentLanguage
      fallback={<main>7Ovr</main>}
      router={useRouter()}
    >
      {children}
    </AdminPreferences>
  );
}
