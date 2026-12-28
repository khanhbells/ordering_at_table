import { describe, expect, it } from "vitest";
import {
  PG_UNIQUE_VIOLATION_CODE,
  getPgError,
  getPgErrorCode,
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
});
