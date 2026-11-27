import type { JsonValueType, TargetExpectations } from "../types.js";

export interface HttpResponseSnapshot {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  bytes: number;
}

function getJsonValueType(value: unknown): JsonValueType {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    default:
      return "object";
  }
}

/**
 * Resolves a dot-delimited JSON path (supports numeric array indices, e.g. `items.0.id`).
 */
export function resolveDotPath(
  root: unknown,
  path: string
): { found: boolean; value: unknown } {
  const segments = path.split(".");
  let current: unknown = root;

  for (const segment of segments) {
    if (current === null || current === undefined) {
      return { found: false, value: undefined };
    }
    if (Array.isArray(current)) {
      const idx = Number(segment);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[idx];
    } else if (typeof current === "object") {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return { found: false, value: undefined };
      }
      current = (current as Record<string, unknown>)[segment];
    } else {
      return { found: false, value: undefined };
    }
  }

  return { found: true, value: current };
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((val, idx) => deepEqual(val, b[idx]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const keysA = Object.keys(a as Record<string, unknown>);
    const keysB = Object.keys(b as Record<string, unknown>);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((key) =>
      deepEqual(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key]
      )
    );
  }
  return false;
}

function matchesHeaderRule(actual: string, expected: string): boolean {
  const regexMatch = expected.match(/^\/(.+)\/([gimsuy]*)$/);
  if (regexMatch && regexMatch[1] !== undefined) {
    const regex = new RegExp(regexMatch[1], regexMatch[2] ?? "");
    return regex.test(actual);
  }
  return actual.toLowerCase().includes(expected.toLowerCase());
}

/**
 * Evaluates all configured contract expectations against an HTTP response snapshot.
 * Returns an empty array when every assertion passes.
 */
export function evaluateContract(
  response: HttpResponseSnapshot,
  expect: TargetExpectations
): string[] {
  const errors: string[] = [];

  if (expect.status !== undefined) {
    const allowed = Array.isArray(expect.status) ? expect.status : [expect.status];
    if (!allowed.includes(response.status)) {
      errors.push(
        `status ${response.status} not in expected [${allowed.join(", ")}]`
      );
    }
  } else if (response.status >= 400) {
    errors.push(`unexpected HTTP error status ${response.status}`);
  }

  if (expect.maxBytes !== undefined && response.bytes > expect.maxBytes) {
    errors.push(
      `payload size ${response.bytes} bytes exceeds maxBytes (${expect.maxBytes})`
    );
  }

  if (expect.headers) {
    const normalizedHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(response.headers)) {
      normalizedHeaders[k.toLowerCase()] = v;
    }

    for (const [headerName, expectedRule] of Object.entries(expect.headers)) {
      const actual = normalizedHeaders[headerName.toLowerCase()];
      if (actual === undefined) {
        errors.push(`missing required header "${headerName}"`);
      } else if (!matchesHeaderRule(actual, expectedRule)) {
        errors.push(
          `header "${headerName}" value "${actual}" did not match "${expectedRule}"`
        );
      }
    }
  }

  if (expect.bodyContains) {
    for (const snippet of expect.bodyContains) {
      if (!response.bodyText.includes(snippet)) {
        errors.push(`response body missing expected substring "${snippet}"`);
      }
    }
  }

  if (expect.json) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(response.bodyText);
    } catch {
      errors.push("response body is not valid JSON");
      return errors;
    }

    if (expect.json.required) {
      for (const path of expect.json.required) {
        const res = resolveDotPath(parsed, path);
        if (!res.found || res.value === undefined) {
          errors.push(`missing required JSON field "${path}"`);
        }
      }
    }

    if (expect.json.types) {
      for (const [path, expectedType] of Object.entries(expect.json.types)) {
        const res = resolveDotPath(parsed, path);
        if (!res.found) {
          errors.push(`JSON field "${path}" missing for type check (${expectedType})`);
        } else {
          const actualType = getJsonValueType(res.value);
          if (actualType !== expectedType) {
            errors.push(
              `JSON field "${path}" expected type "${expectedType}", got "${actualType}"`
            );
          }
        }
      }
    }

    if (expect.json.equals) {
      for (const [path, expectedValue] of Object.entries(expect.json.equals)) {
        const res = resolveDotPath(parsed, path);
        if (!res.found) {
          errors.push(`JSON field "${path}" missing for equality check`);
        } else if (!deepEqual(res.value, expectedValue)) {
          errors.push(
            `JSON field "${path}" expected ${JSON.stringify(expectedValue)}, got ${JSON.stringify(res.value)}`
          );
        }
      }
    }
  }

  return errors;
}
