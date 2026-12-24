import type { AdminCredentials } from "@7ovr/core/auth";
import type { Pool } from "@7ovr/core/postgres";
import type { Scope } from "@/postgres/index";
export { AccessError as EditorAccessError } from "@7ovr/core/security";

export interface EditorOptions extends AdminCredentials {
  databaseUrl: string;
  pool?: never;
  blobToken?: string;
  localMediaDirectory?: string;
  publicOrigin?: string;
  draftRecovery?: boolean;
  onPublished?: (scope: Scope) => void | Promise<void>;
}

export type PooledEditorOptions = Omit<EditorOptions, "databaseUrl" | "pool"> & {
  pool: Pool;
  databaseUrl?: never;
};
