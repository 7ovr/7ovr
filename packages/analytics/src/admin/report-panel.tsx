import type { ReactNode } from "react";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@7ovr/ui/card";

export function ReportPanel({
  id,
  title,
  action,
  children,
}: {
  id: string;
  title: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card
      role="region"
      aria-labelledby={id}
      size="sm"
      className="min-w-0 gap-0 border bg-muted/50 p-1"
    >
      <CardHeader className="min-h-11 content-center items-center gap-2 px-3 pt-1 pb-2">
        <CardTitle>
          <h2 id={id}>{title}</h2>
        </CardTitle>
        <CardAction className="row-span-1 self-center">{action}</CardAction>
      </CardHeader>
      <CardContent className="min-w-0 border bg-card">{children}</CardContent>
    </Card>
  );
}
