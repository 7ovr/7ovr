"use client";
import type { ComponentProps } from "react";
import { Button } from "@7ovr/ui/button";

export function Switch({
  checked,
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "className"> & {
  checked: boolean;
}) {
  return (
    <Button
      {...props}
      type="button"
      className="static size-11 shrink-0 p-0 after:absolute after:inset-0"
      variant="ghost"
      role="switch"
      aria-checked={checked}
    >
      <span aria-hidden="true" className="ovr-switch" data-on={checked}>
        <span />
      </span>
    </Button>
  );
}
