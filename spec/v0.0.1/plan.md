# CMS v0.0.1

## Scope

Ship one TypeScript ESM package for developer-owned Next.js sites. The host defines the content model, fixed pages, and routes. Clients edit fields and translations, manage posts, and publish through the packaged admin. Store drafts and published snapshots in PostgreSQL. Append numbered migrations as the schema changes.

## Release Contract

| Area             | Expected behavior                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Routes           | Each published translation has one canonical path. Prefix rules, reserved paths, and redirects protect existing URLs. Host-rendered pages, including the 404, use the site's routes. |
| Editing          | Drafts can be incomplete. Preview requires a session. Save and Publish check the expected revision. Stale writes return a conflict.                                                  |
| Publishing       | Validate required fields and route uniqueness. Commit the snapshot, live pointer, and route changes together. Failed refreshes can be retried after reload.                          |
| Languages        | Publish translations independently. Publish required shared values before serving a translation. Restore a historical version into its original draft scope.                         |
| Access and media | Check sessions and request origins on the server. Validate uploads, localize alt text, and retain images referenced by history.                                                      |
| Delivery         | Public pages, listings, sitemap, and language alternates use published data. The host renders draft previews with its site components.                                               |

[CMS Documentation](../../packages/cms/docs/README.md) / [Next.js Integration](../../packages/cms/docs/routing/next-integration.md)

## Verification

- **Package**. CI installs the packed package in a clean consumer, checks types, and exercises the Next.js fixture against PostgreSQL.
- **Tall Order kit**. The integration covers 21 public documents in English and Polish, plus the localized 404. Acceptance checks cover editing, private preview, publishing, and signed-out routes. The demo contact form is presentation-only.
- **Before a hosted launch**. Verify a fresh install with the hosting manager's credentials. Rehearse restoring the database and media together. Rotate credentials and test old sessions on each deployment alias. [Backup and Restore](../../packages/cms/docs/operations/backup-and-restore.md) / [Password Rotation](../../packages/cms/docs/auth/editor-access.md#rotate-the-password)
- **Public npm release**. Publish the tested tarball and verify installation from a clean project. [Publish to npm](../../maintainers/npm-release.md)
