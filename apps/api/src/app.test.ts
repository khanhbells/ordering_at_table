import { afterAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";

describe("GET /health", () => {
  const app = buildApp();

  afterAll(async () => {
    await app.close();
  });

  it("returns 200 with service health payload", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/health",
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      status: string;
      service: string;
      defaultGeofenceRadiusM: number;
      timestamp: string;
    }>();

    expect(body.status).toBe("ok");
    expect(body.service).toBe("ordering-at-table-api");
    expect(body.defaultGeofenceRadiusM).toBe(100);
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });
});
