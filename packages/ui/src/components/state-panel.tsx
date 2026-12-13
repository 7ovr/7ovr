import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/empty";

export function StatePanel({
  title,
  description,
  media = <InfoIcon aria-hidden="true" className="size-4" />,
  children,
  role = "status",
}: {
  title: ReactNode;
  media?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  role?: "status" | "alert";
}) {
  return (
    <Empty role={role}>
      <EmptyHeader>
        <EmptyMedia>{media}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}
