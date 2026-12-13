# Admin Design System

Use [Shared UI](../packages/ui/README.md) components and semantic HTML for headings, forms, landmarks, and the preview iframe. The admin stylesheet supplies tokens to the root and portals.

- **Hierarchy.** Lead with the document title and active language. Make Publish primary and name its language. Use secondary buttons for Save and supporting actions, default buttons for standalone actions, and ghost buttons for low-emphasis controls. Use visible text on publishing buttons and accessible names on compact preview controls.
- **Layout.** Keep Content, SEO, Preview, and History separate. Edit in one column, with publication details alongside when space allows. Let section names wrap and keep touch controls at least 44px tall. See [Field Sections](../packages/cms/docs/admin/field-sections.md).
- **States.** Use neutral surfaces, dark text, visible focus, and square corners throughout. Use secondary badges for languages and publication states. Pair status text with colored icons. Use warning for drafts or pending edits, info for changed publications, success for published, and destructive for errors.
- **Feedback.** Use shadcn Empty for empty results and recoverable failures. Put recovery beside the message and validation beside the field.
- **Type and branding.** Use Geist Medium for headings, Geist for interface text, and Geist Mono for shortcuts and technical values. Set collection and document titles on the same fluid 24–30px scale. Show the site logo with the site name as its accessible label. Default to the 7Ovr mark. Align sign-in controls and leave 4px between labels and inputs.
- **Field copy.** Use short model keys and title-case labels. Put placement or input guidance in the field's `help`.

## Acceptance Test

Switch sections with pending edits at desktop and phone widths, then return to the edited field. Check the unsaved marker and keyboard navigation. Preview the saved draft and publish one translation. Verify the other language stays live with its previous content.
