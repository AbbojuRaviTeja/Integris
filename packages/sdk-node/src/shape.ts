import type { ResponseShape, ShapeType } from "@integris/event-contracts";
import { sanitizeSegment } from "./sanitize";

const maxDepth = 8;
const maxFields = 100;
const maxListItems = 20;
const maxBytes = 8192;

/**
 * Describes a JSON value by its field names and types. No value is kept. Returns undefined
 * if the description is too large to send.
 */
export function shapeOf(value: unknown): ResponseShape | undefined {
  const shape = describe(value, 0);
  return shape && JSON.stringify(shape).length <= maxBytes ? shape : undefined;
}

function describe(value: unknown, depth: number): ResponseShape | undefined {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    if (depth >= maxDepth) return { type: "array" };
    let items: ResponseShape | undefined;
    for (const item of value.slice(0, maxListItems)) {
      const next = describe(item, depth + 1);
      if (next) items = items ? merge(items, next) : next;
    }
    return items ? { type: "array", items } : { type: "array" };
  }
  if (typeof value === "object") {
    const entries = Object.entries(value).filter(([, child]) => child !== undefined);
    // Very many keys usually means a lookup table keyed by data, not a record.
    if (depth >= maxDepth || entries.length > maxFields) return { type: "object" };
    const properties = new Map<string, ResponseShape>();
    for (const [key, child] of entries) {
      const next = describe(child, depth + 1);
      if (!next) continue;
      const name = safeName(key);
      const seen = properties.get(name);
      properties.set(name, seen ? merge(seen, next) : next);
    }
    return {
      type: "object",
      properties: Object.fromEntries(properties),
      required: [...properties.keys()],
    };
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return { type: typeof value as ShapeType };
  }
  return undefined;
}

/** Field names can be data too (an email or ID used as a key), and those are hidden. */
function safeName(key: string): string {
  const looksLikeData = key.length > 64 || /^\d/.test(key) || sanitizeSegment(key) !== key;
  return looksLikeData ? "*" : key;
}

function merge(a: ResponseShape, b: ResponseShape): ResponseShape {
  const types = [...new Set([a.type, b.type].flat())].sort();
  const merged: ResponseShape = { type: types.length === 1 ? types[0]! : types };
  if (a.properties || b.properties) {
    const left = new Map(Object.entries(a.properties ?? {}));
    const right = new Map(Object.entries(b.properties ?? {}));
    merged.properties = Object.fromEntries(
      [...new Set([...left.keys(), ...right.keys()])].map((name) => {
        const first = left.get(name);
        const second = right.get(name);
        return [name, first && second ? merge(first, second) : (first ?? second)!];
      }),
    );
    // A field is required only if every object had it.
    merged.required =
      a.properties && b.properties
        ? (a.required ?? []).filter((name) => b.required?.includes(name))
        : (a.required ?? b.required ?? []);
  }
  if (a.items || b.items) {
    merged.items = a.items && b.items ? merge(a.items, b.items) : (a.items ?? b.items)!;
  }
  return merged;
}
