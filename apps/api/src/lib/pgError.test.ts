import { describe, expect, it } from "vitest";
import {
  PG_FOREIGN_KEY_VIOLATION_CODE,
  PG_UNIQUE_VIOLATION_CODE,
  getPgError,
  getPgErrorCode,
  isPgForeignKeyViolation,
  isPgUniqueViolation,
} from "./pgError.js";

describe("pgError", () => {
  it("extracts code and constraint from direct pg errors", () => {
    const err = Object.assign(new Error("duplicate key"), {
      code: PG_UNIQUE_VIOLATION_CODE,
      constraint: "ux_table_sessions_store_code",
    });

    expect(getPgError(err)).toEqual({
      code: "23505",
      constraint: "ux_table_sessions_store_code",
    });
    expect(getPgErrorCode(err)).toBe("23505");
  });

  it("extracts code and constraint from wrapped Drizzle error.cause", () => {
    const pgCause = {
      code: "23505",
      constraint: "tables_qr_token_unique",
    };
    const wrapped = new Error("Failed query", { cause: pgCause });

    expect(getPgError(wrapped)).toEqual({
      code: "23505",
      constraint: "tables_qr_token_unique",
    });
    expect(getPgErrorCode(wrapped)).toBe("23505");
  });

  it("returns null/undefined for non-pg errors and invalid inputs", () => {
    expect(getPgError(null)).toBeNull();
    expect(getPgError(undefined)).toBeNull();
    expect(getPgError("23505")).toBeNull();
    expect(getPgError(new Error("generic failure"))).toBeNull();
    expect(getPgError({ code: "" })).toBeNull();
    expect(getPgError({ cause: { code: 23505 } })).toBeNull();
    expect(getPgErrorCode(new Error("generic"))).toBeUndefined();
  });

  it("detects unique violations with optional exact or regex constraint match", () => {
    const uniqueErr = {
      cause: {
        code: "23505",
        constraint: "tables_qr_token_unique",
      },
    };
    const uniqueWithoutConstraint = { code: "23505" };
    const syntaxErr = { code: "22P02", constraint: "tables_qr_token_unique" };

    expect(isPgUniqueViolation(uniqueErr)).toBe(true);
    expect(isPgUniqueViolation(uniqueErr, "tables_qr_token_unique")).toBe(true);
    expect(isPgUniqueViolation(uniqueErr, "ux_other_constraint")).toBe(false);
    expect(isPgUniqueViolation(uniqueErr, /qr_token/)).toBe(true);
    expect(isPgUniqueViolation(uniqueErr, /store_code/)).toBe(false);

    expect(isPgUniqueViolation(uniqueWithoutConstraint)).toBe(true);
    expect(isPgUniqueViolation(uniqueWithoutConstraint, "tables_qr_token_unique")).toBe(false);

    expect(isPgUniqueViolation(syntaxErr)).toBe(false);
    expect(isPgUniqueViolation(syntaxErr, "tables_qr_token_unique")).toBe(false);
  });

  it("detects foreign-key violations (23503) with optional exact or regex constraint match", () => {
    const fkErr = {
      cause: {
        code: PG_FOREIGN_KEY_VIOLATION_CODE,
        constraint: "table_sessions_table_id_tables_id_fk",
      },
    };
    const fkWithoutConstraint = { code: PG_FOREIGN_KEY_VIOLATION_CODE };
    const uniqueErr = {
      code: PG_UNIQUE_VIOLATION_CODE,
      constraint: "table_sessions_table_id_tables_id_fk",
    };

    expect(isPgForeignKeyViolation(fkErr)).toBe(true);
    expect(isPgForeignKeyViolation(fkErr, "table_sessions_table_id_tables_id_fk")).toBe(true);
    expect(isPgForeignKeyViolation(fkErr, "menu_items_category_id_categories_id_fk")).toBe(false);
    expect(isPgForeignKeyViolation(fkErr, /table_sessions_table_id/)).toBe(true);
    expect(isPgForeignKeyViolation(fkErr, /category_id/)).toBe(false);

    expect(isPgForeignKeyViolation(fkWithoutConstraint)).toBe(true);
    expect(isPgForeignKeyViolation(fkWithoutConstraint, /table_sessions/)).toBe(false);

    expect(isPgForeignKeyViolation(uniqueErr)).toBe(false);
    expect(isPgForeignKeyViolation(uniqueErr, "table_sessions_table_id_tables_id_fk")).toBe(false);
  });
});
