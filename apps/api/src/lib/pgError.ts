export interface PgErrorLike {
  code?: string;
  constraint?: string;
}

export const PG_FOREIGN_KEY_VIOLATION_CODE = "23503";
export const PG_UNIQUE_VIOLATION_CODE = "23505";

function extractPgErrorLike(value: unknown): PgErrorLike | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const candidate = value as { code?: unknown; constraint?: unknown };
  if (typeof candidate.code !== "string" || candidate.code.length === 0) {
    return null;
  }
  return {
    code: candidate.code,
    ...(typeof candidate.constraint === "string" ? { constraint: candidate.constraint } : {}),
  };
}

/**
 * Extracts PostgreSQL error metadata (`code`, `constraint`) from either a direct
 * `pg` error or a wrapped Drizzle error (`error.cause`).
 */
export function getPgError(error: unknown): PgErrorLike | null {
  const direct = extractPgErrorLike(error);
  if (direct) {
    return direct;
  }
  if (typeof error === "object" && error !== null && "cause" in error) {
    return extractPgErrorLike((error as { cause?: unknown }).cause);
  }
  return null;
}

export function getPgErrorCode(error: unknown): string | undefined {
  return getPgError(error)?.code;
}

/**
 * Matches a PostgreSQL error against a specific SQLSTATE code and an optional
 * exact or regex constraint name.
 */
function matchesPgErrorCode(
  error: unknown,
  expectedCode: string,
  constraintName?: string | RegExp,
): boolean {
  const pgError = getPgError(error);
  if (pgError?.code !== expectedCode) {
    return false;
  }
  if (constraintName === undefined) {
    return true;
  }
  if (!pgError.constraint) {
    return false;
  }
  return typeof constraintName === "string"
    ? pgError.constraint === constraintName
    : constraintName.test(pgError.constraint);
}

/**
 * Returns true when the error represents PostgreSQL unique violation `23505`,
 * optionally narrowed to an exact constraint name or pattern.
 */
export function isPgUniqueViolation(error: unknown, constraintName?: string | RegExp): boolean {
  return matchesPgErrorCode(error, PG_UNIQUE_VIOLATION_CODE, constraintName);
}

/**
 * Returns true when the error represents PostgreSQL foreign-key violation `23503`,
 * optionally narrowed to an exact constraint name or pattern.
 * Used as defense-in-depth alongside explicit `FOR UPDATE` guards on hard deletes.
 */
export function isPgForeignKeyViolation(error: unknown, constraintName?: string | RegExp): boolean {
  return matchesPgErrorCode(error, PG_FOREIGN_KEY_VIOLATION_CODE, constraintName);
}
