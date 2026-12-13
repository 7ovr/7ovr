# Newsletter Consent

Start with the `newsletter` definition in [Define the Forms](../routing/next-integration.md#define-the-forms). It requires both an email address and consent. Create `src/app/api/newsletter/route.ts` to enable the form.

```ts
import { crm } from "@/lib/crm";

export const POST = crm.submit("newsletter");
```

Render an initially unchecked checkbox with `forms.newsletter.fields.consent.label`. Send the checked state only after the visitor opts in. A URL-encoded checkbox sends `on` by default. A JSON request requires the boolean `true`. Use the typed submitter below with the values from your form.

```ts
import { createSubmitter } from "@7ovr/crm/forms";
import { forms } from "@/lib/forms";

export const subscribe = createSubmitter(forms.newsletter, "/api/newsletter");
```

The inbox stores the configured consent label and submission time. Changing a label leaves earlier entries intact. Deleting a submission also removes its consent record. The CRM does not verify address ownership or send campaigns.

[Handle Response Codes](submissions.md#response-codes) / [Spam Controls and Retention](submissions.md#spam-controls-and-retention)
