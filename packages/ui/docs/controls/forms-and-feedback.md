# Forms and Feedback

Use these controls inside the [Workspace Layout](../layout/workspace.md). The host application handles submission, validation and retries.

## Connect an Error to Its Field

Use `FieldGroup` for related controls and `Field` for each label and input. Give each field its own ID so its label and error stay associated when the component appears more than once.

```tsx
"use client";

import { useId } from "react";
import { Field, FieldError, FieldGroup, FieldLabel } from "@7ovr/ui/field";
import { Input } from "@7ovr/ui/input";

export function EmailField({ error }: { error?: string }) {
  const id = useId();
  return (
    <FieldGroup>
      <Field data-invalid={Boolean(error)}>
        <FieldLabel htmlFor={id}>Email</FieldLabel>
        <Input
          id={id}
          name="email"
          type="email"
          required
          aria-invalid={Boolean(error)}
          aria-describedby={error ? id + "-error" : undefined}
        />
        {error && <FieldError id={id + "-error"}>{error}</FieldError>}
      </Field>
    </FieldGroup>
  );
}
```

Pass a short correction such as “Enter a valid email address” when validation fails. Clear the error when the input is valid.

## Offer a Retry

`StatePanel` defaults to `role="status"` for routine updates. Use `role="alert"` for a failure that needs attention. Disable the retry action while the request is pending.

```tsx
"use client";

import { Button } from "@7ovr/ui/button";
import { Spinner } from "@7ovr/ui/spinner";
import { StatePanel } from "@7ovr/ui/state-panel";

export function RetryPanel({ busy, retry }: { busy: boolean; retry: () => void }) {
  return (
    <StatePanel role="alert" title="Could not load messages">
      <Button type="button" disabled={busy} onClick={retry}>
        {busy && <Spinner />}
        Retry
      </Button>
    </StatePanel>
  );
}
```

Set the spinner's accessible label through [Language and Theme](../preferences/language-and-theme.md).
