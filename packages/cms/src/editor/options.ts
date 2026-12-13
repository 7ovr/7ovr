import type { Scope } from "@/postgres/index";

export interface EditorOptions {
  databaseUrl: string;
  origin: string;
  passwordHash: string;
  secret: string;
  blobToken?: string;
  localMediaDirectory?: string;
  onPublished?: (scope: Scope) => void | Promise<void>;
}

export class EditorAccessError extends Error {
  constructor(readonly status: 401 | 403 | 405) {
    super("Editor request denied");
  }
}
