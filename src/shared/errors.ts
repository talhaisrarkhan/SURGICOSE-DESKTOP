/** A business-rule error whose message is safe and useful to show to the owner. */
export class UserError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
    this.name = "UserError";
  }
}

/** better-sqlite3 unique-constraint failure, optionally on a named index/column. */
export function isUniqueViolation(e: unknown, name?: string): boolean {
  const x = e as { code?: string; message?: string };
  return (x?.code === "SQLITE_CONSTRAINT_UNIQUE" || x?.code === "SQLITE_CONSTRAINT_PRIMARYKEY") && (!name || (x.message ?? "").includes(name));
}
