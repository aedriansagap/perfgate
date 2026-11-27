import { describe, expect, it } from "vitest";
import { evaluateContract, resolveDotPath } from "../src/assertions/contract.js";

describe("resolveDotPath", () => {
  it("resolves nested object properties and array indices", () => {
    const payload = {
      status: "ok",
      meta: { region: "ap-southeast-1" },
      items: [{ id: 101, active: true }],
    };

    expect(resolveDotPath(payload, "status")).toEqual({ found: true, value: "ok" });
    expect(resolveDotPath(payload, "meta.region")).toEqual({
      found: true,
      value: "ap-southeast-1",
    });
    expect(resolveDotPath(payload, "items.0.id")).toEqual({ found: true, value: 101 });
    expect(resolveDotPath(payload, "items.5.id")).toEqual({
      found: false,
      value: undefined,
    });
    expect(resolveDotPath(payload, "meta.missing")).toEqual({
      found: false,
      value: undefined,
    });
  });
});

describe("evaluateContract", () => {
  const okJson = JSON.stringify({
    status: "ok",
    uptime: 128.4,
    items: [{ id: "p-1", tags: ["api", "ci"] }],
  });

  it("passes when status, headers, size, substring, and JSON rules match", () => {
    const errors = evaluateContract(
      {
        status: 200,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "x-request-id": "req-98412",
        },
        bodyText: okJson,
        bytes: Buffer.byteLength(okJson),
      },
      {
        status: [200, 201],
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": "/^req-\\d+$/",
        },
        bodyContains: ["\"status\":\"ok\""],
        maxBytes: 1024,
        json: {
          required: ["status", "items.0.id"],
          types: {
            status: "string",
            uptime: "number",
            items: "array",
          },
          equals: {
            status: "ok",
            "items.0.tags": ["api", "ci"],
          },
        },
      }
    );

    expect(errors).toEqual([]);
  });

  it("reports detailed violations across status, headers, maxBytes, and JSON rules", () => {
    const body = JSON.stringify({ status: 500, items: "not-an-array" });
    const errors = evaluateContract(
      {
        status: 503,
        headers: { "content-type": "text/plain" },
        bodyText: body,
        bytes: 4096,
      },
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-trace-id": "trace",
        },
        maxBytes: 512,
        json: {
          required: ["status", "missingField"],
          types: { status: "string", items: "array" },
          equals: { status: "ok" },
        },
      }
    );

    expect(errors.length).toBeGreaterThanOrEqual(6);
    expect(errors.some((e) => e.includes("status 503"))).toBe(true);
    expect(errors.some((e) => e.includes("maxBytes"))).toBe(true);
    expect(errors.some((e) => e.includes('missing required header "x-trace-id"'))).toBe(true);
    expect(errors.some((e) => e.includes('missing required JSON field "missingField"'))).toBe(true);
    expect(errors.some((e) => e.includes('expected type "array", got "string"'))).toBe(true);
  });

  it("fails cleanly when JSON rules are configured on a non-JSON body", () => {
    const errors = evaluateContract(
      {
        status: 200,
        headers: {},
        bodyText: "<html>Service Unavailable</html>",
        bytes: 32,
      },
      {
        status: 200,
        json: { required: ["status"] },
      }
    );
    expect(errors).toEqual(["response body is not valid JSON"]);
  });
});
