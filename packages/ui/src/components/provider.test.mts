import type { ComponentProps } from "react";
import {
  AdminPreferences,
  AdminProvider,
  useAdminUI,
  useAdminPreferences,
} from "@7ovr/ui/provider";
import { workspacePath } from "@7ovr/ui/workspace-path";
import { Button } from "@7ovr/ui/button";
import { Calendar } from "@7ovr/ui/calendar";
import { DialogContent } from "@7ovr/ui/dialog";

type Assert<T extends true> = T;
type Accepts<Props, Value> = Value extends Props ? true : false;
type Rejects<Props, Value> = Value extends Props ? false : true;

export type Contracts = [
  Assert<
    Accepts<
      ComponentProps<typeof AdminProvider>,
      { children: string; labels: { close: string; loading: string } }
    >
  >,
  Assert<
    Rejects<ComponentProps<typeof AdminProvider>, { children: string; labels: { close: string } }>
  >,
  Assert<Rejects<Parameters<ReturnType<typeof useAdminUI>["changeTheme"]>[0], "blue">>,
  Assert<Accepts<ComponentProps<typeof Button>, { variant: "secondary" }>>,
  Assert<Rejects<ComponentProps<typeof Button>, { variant: "invalid" }>>,
  Assert<Rejects<ComponentProps<typeof Calendar>, { mode: "invalid" }>>,
  Assert<Rejects<ComponentProps<typeof DialogContent>, { showCloseButton: string }>>,
  Assert<Accepts<Parameters<typeof useAdminPreferences>[0], "analytics">>,
  Assert<Rejects<Parameters<typeof useAdminPreferences>[0], "reports">>,
  Assert<Accepts<Parameters<typeof workspacePath>[1], "analytics">>,
  Assert<Rejects<Parameters<typeof workspacePath>[1], "stats">>,
  Assert<
    Accepts<
      ComponentProps<typeof AdminPreferences>,
      {
        children: string;
        namespace: "cms";
        defaultLanguage: "pl";
        router: { push: (href: string, options?: { scroll?: boolean }) => void };
      }
    >
  >,
];
