import type { ComponentProps } from "react";
import { AdminProvider, useAdminUI } from "@7ovr/ui/provider";
import { Button } from "@7ovr/ui/button";
import { WorkspaceRoot } from "@7ovr/ui/shell";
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
  Assert<Rejects<ComponentProps<typeof WorkspaceRoot>, { hidden: number }>>,
  Assert<Rejects<ComponentProps<typeof Calendar>, { mode: "invalid" }>>,
  Assert<Rejects<ComponentProps<typeof DialogContent>, { showCloseButton: string }>>,
];
