export function validateNamespace(namespace: string) {
  if (typeof namespace !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(namespace))
    throw new Error("Expected a lowercase PostgreSQL namespace of up to 32 characters");
}
