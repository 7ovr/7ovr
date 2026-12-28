# Admin Design System

Use [Shared UI](../packages/ui/README.md) components and semantic HTML for headings, forms, landmarks, and the preview iframe. The admin stylesheet supplies tokens to the root and portals.

- **Hierarchy.** Lead with the document title and active language. Make Publish primary and name its language. Use secondary buttons for Save and supporting actions, default buttons for standalone actions, and ghost buttons for low-emphasis controls. Use visible text on publishing buttons and accessible names on compact preview controls.
- **Layout.** Keep Content, SEO, Preview, and History separate. Edit in one column, with publication details alongside when space allows. Let section names wrap and keep touch controls at least 44px tall. See [Field Sections](../packages/cms/docs/admin/field-sections.md).
- **Lists.** Keep one table for desktop and mobile. Give every cell a localized label so each row can become a card with the label on the left and the value on the right. Keep sorting above the cards. Put row commands in the final Actions column with `TableActions`. Keep detail-page controls visible and separate from the breadcrumbs.
- **Mobile controls.** Use `TableToolbar` for list screens. Keep list actions beside the title, then search, filters and sorting. On desktop, cap search at 18rem and filters at 17rem so they never fill the row. Use `TableFilter` for every list filter. Keep Save and Publish on one row below the editor tabs. Give icon-only commands a translated accessible name. Test at 320px in English and Polish, then compare the desktop layout.
- **States.** Use neutral surfaces, dark text, visible focus, and square corners throughout. Use secondary badges for languages and publication states. Show per-language statuses in lists as one badge of language codes and icons, with the full text in a `HoverPopover`, which a click keeps open. Pair status text with colored icons. Use warning for drafts or pending edits, info for changed publications, success for published, and destructive for errors.
- **Feedback.** Use `EmptyState` for empty results, with an icon, a title and a next step. Hide column headers in report tables that have no rows. Use `StatePanel` for full-page loading failures. Show failed actions in a dismissible destructive alert without moving the workspace. Keep validation beside the field.
- **Type and branding.** Use Geist Medium for headings and Geist for interface text, shortcuts, and technical values. Set collection and document titles on the same fluid 24–30px scale. Show the site logo with the site name as its accessible label. Default to the 7Ovr mark. Align sign-in controls and leave 4px between labels and inputs.
- **Field copy.** Use short model keys and title-case labels. Put placement or input guidance in the field's `help`.

## Acceptance Test

Switch sections with pending edits at desktop and phone widths, then return to the edited field. Check the unsaved marker and keyboard navigation. Preview the saved draft and publish one translation. Verify the other language stays live with its previous content.
