"use client";
import { ToggleGroup as Group } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import { cn } from "cn";
import { buttonVariants } from "@/components/button";

export function ToggleGroup<Value extends string>({ className, ...props }: Group.Props<Value>) {
  return (
    <Group<Value>
      data-slot="toggle-group"
      className={cn("flex items-center gap-2", className)}
      {...props}
    />
  );
}
export function ToggleGroupItem<Value extends string>({
  className,
  ...props
}: Toggle.Props<Value>) {
  return (
    <Toggle<Value>
      data-slot="toggle-group-item"
      className={cn(
        buttonVariants({ size: "icon-sm", variant: "ghost" }),
        "aria-pressed:bg-muted aria-pressed:text-foreground",
        className,
      )}
      {...props}
    />
  );
}
