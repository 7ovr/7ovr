"use client";
import type { ReactNode } from "react";
import { EllipsisIcon } from "lucide-react";
import { useAdminUI } from "@/components/provider";
import { TableCell } from "@/components/table";
import { Button } from "@/components/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
} from "@/components/dropdown-menu";

export function TableActions({
  name,
  disabled,
  children,
}: {
  name: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const pl = useAdminUI().lang === "pl";
  return (
    <TableCell
      mobileLabel={pl ? "Akcje" : "Actions"}
      data-actions=""
      className="w-20 px-3 text-right"
      onClick={(event) => event.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              disabled={disabled}
              size="icon-sm"
              variant="ghost"
              aria-label={(pl ? "Opcje dla " : "Actions for ") + name}
            />
          }
        >
          <EllipsisIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 max-w-[calc(100vw-2rem)]">
          <DropdownMenuGroup>{children}</DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </TableCell>
  );
}
