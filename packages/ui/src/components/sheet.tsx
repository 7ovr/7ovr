"use client";
import { useState, type ReactNode } from "react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { MenuIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { useAdminUI, usePortalProps } from "@/components/provider";
import { Button } from "@/components/button";
export const Sheet = SheetPrimitive.Root;
export const SheetTitle = SheetPrimitive.Title;
export const SheetTrigger = SheetPrimitive.Trigger;

export function SheetContent({ className, children, ...props }: SheetPrimitive.Popup.Props) {
  const portal = usePortalProps();
  const { labels } = useAdminUI();
  return (
    <SheetPrimitive.Portal {...portal}>
      <SheetPrimitive.Backdrop
        data-slot="dialog-overlay"
        className="fixed inset-0 isolate z-50 bg-black/10 supports-backdrop-filter:backdrop-blur-xs"
      />
      <SheetPrimitive.Popup
        data-slot="sheet-content"
        className={cn(
          "fixed z-50 overflow-y-auto overscroll-contain bg-popover text-sm text-popover-foreground outline-none",
          "inset-y-0 left-0 flex h-dvh w-[min(20rem,88vw)] flex-col gap-6 border-r px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pt-[max(1rem,env(safe-area-inset-top))] shadow-lg",
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          aria-label={labels.close}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-[max(0.5rem,env(safe-area-inset-top))] right-2"
            />
          }
        >
          <XIcon aria-hidden="true" />
        </SheetPrimitive.Close>
      </SheetPrimitive.Popup>
    </SheetPrimitive.Portal>
  );
}

export function NavigationSheet({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pl = useAdminUI().lang === "pl";
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button variant="ghost" size="icon" aria-label={pl ? "Otwórz menu" : "Open menu"} />
        }
      >
        <MenuIcon aria-hidden="true" />
      </SheetTrigger>
      <SheetContent
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
        }}
      >
        <SheetTitle className="sr-only">{pl ? "Nawigacja" : "Navigation"}</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}
