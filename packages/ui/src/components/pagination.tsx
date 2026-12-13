import * as React from "react";
import { cn } from "cn";

import { Button } from "@/components/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      role="navigation"
      aria-label="pagination"
      data-slot="pagination"
      className={cn("mx-auto flex w-full justify-center", className)}
      {...props}
    />
  );
}

function PaginationContent({ className, ...props }: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn("flex items-center gap-0.5", className)}
      {...props}
    />
  );
}

function PaginationItem({ ...props }: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />;
}

function PaginationPrevious({
  className,
  text = "Previous",
  ...props
}: React.ComponentProps<typeof Button> & { text?: string }) {
  return (
    <Button
      variant="secondary"
      aria-label="Go to previous page"
      className={cn("flex w-full", className)}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" />
      <span className="hidden sm:block">{text}</span>
    </Button>
  );
}

function PaginationNext({
  className,
  text = "Next",
  ...props
}: React.ComponentProps<typeof Button> & { text?: string }) {
  return (
    <Button
      variant="secondary"
      aria-label="Go to next page"
      className={cn("flex w-full", className)}
      {...props}
    >
      <span className="hidden sm:block">{text}</span>
      <ChevronRightIcon data-icon="inline-end" />
    </Button>
  );
}

export { Pagination, PaginationContent, PaginationItem, PaginationPrevious, PaginationNext };
