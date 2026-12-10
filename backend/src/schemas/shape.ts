import { createHash } from "node:crypto";
import type { ResponseShape, ShapeType } from "@integris/event-contracts";

/**
 * The shape of a response: field names and types, never values. It is a small part of JSON
 * Schema. `required` lists the fields that every observed response had.
 */
export type Shape = {
  type: ShapeType[];
  properties?: Record<string, Shape>;
  required?: string[];
  items?: Shape;
};

export type Classification = "BREAKING" | "POTENTIALLY_BREAKING" | "NON_BREAKING";

export type ShapeChange = {
  kind: "removed" | "added" | "renamed" | "type_changed" | "became_nullable";
  /** For example `address.city` or `tags[]`. */
  path: string;
  classification: Classification;
  before?: string;
  after?: string;
};

export const maxShapeBytes = 8192;
const maxDepth = 10;
const shapeTypes: ShapeType[] = ["object", "array", "string", "number", "boolean", "null"];
const severityOrder: Classification[] = ["NON_BREAKING", "POTENTIALLY_BREAKING", "BREAKING"];

/**
 * Checks a shape sent by a client and tidies it. Returns null if it is anything else, so
 * that response values cannot be smuggled in.
 */
export function parseShape(value: unknown, depth = 0): Shape | null {
  if (depth > maxDepth || !isRecord(value)) return null;
  if (
    Object.keys(value).some((key) => !["type", "properties", "required", "items"].includes(key))
  ) {
    return null;
  }
  const types = Array.isArray(value.type) ? value.type : [value.type];
  if (types.length === 0 || !types.every((type) => shapeTypes.includes(type as ShapeType))) {
    return null;
  }
  const shape: Shape = { type: sortedUnique(types as ShapeType[]) };
  if (value.properties !== undefined) {
    if (!isRecord(value.properties)) return null;
    const properties: [string, Shape][] = [];
    for (const [name, child] of Object.entries(value.properties)) {
      const parsed = parseShape(child, depth + 1);
      if (!parsed || name.length > 128) return null;
      properties.push([name, parsed]);
    }
    // fromEntries creates own properties, even for a field called `__proto__`.
    shape.properties = Object.fromEntries(properties);
    const required = value.required ?? [];
    if (!Array.isArray(required)) return null;
    if (!required.every((name) => typeof name === "string" && has(shape.properties, name))) {
      return null;
    }
    shape.required = sortedUnique(required as string[]);
  }
  if (value.items !== undefined) {
    const items = parseShape(value.items, depth + 1);
    if (!items) return null;
    shape.items = items;
  }
  return shape;
}

export function isResponseShape(value: unknown): value is ResponseShape {
  return parseShape(value) !== null && JSON.stringify(value).length <= maxShapeBytes;
}

/**
 * The shape of an example response a person wrote. Throws, saying why, when the example
 * cannot be used.
 */
export function shapeFromExample(value: unknown): Shape {
  const shape = describe(value, "response", 0);
  if (JSON.stringify(shape).length > maxShapeBytes) {
    throw new Error("The example has too many fields.");
  }
  return shape;
}

function describe(value: unknown, path: string, depth: number): Shape {
  if (depth > maxDepth) throw new Error("The example is nested too deeply.");
  // null says nothing about what the field holds when it has a value.
  if (value === null) {
    throw new Error(`Give \`${path}\` an example value instead of null.`);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => describe(item, `${path}[]`, depth + 1));
    return items.length
      ? { type: ["array"], items: items.reduce(mergeShapes) }
      : { type: ["array"] };
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).map(([name, child]): [string, Shape] => {
      if (name.length > 128) throw new Error("A field name is longer than 128 characters.");
      return [name, describe(child, path === "response" ? name : `${path}.${name}`, depth + 1)];
    });
    return {
      type: ["object"],
      properties: Object.fromEntries(entries),
      required: sortedUnique(entries.map(([name]) => name)),
    };
  }
  const type = typeof value;
  if (type !== "string" && type !== "number" && type !== "boolean") {
    throw new Error("The example must be JSON.");
  }
  return { type: [type] };
}

/** A shape that accepts everything either of two shapes accepts. */
export function mergeShapes(a: Shape, b: Shape): Shape {
  const merged: Shape = { type: sortedUnique([...a.type, ...b.type]) };
  if (a.properties && b.properties) {
    merged.properties = mergeProperties(a.properties, b.properties);
    merged.required = (a.required ?? []).filter((name) => b.required?.includes(name));
  } else if (a.properties || b.properties) {
    const only = a.properties ? a : b;
    merged.properties = only.properties!;
    merged.required = only.required ?? [];
  }
  if (a.items && b.items) merged.items = mergeShapes(a.items, b.items);
  else if (a.items || b.items) merged.items = (a.items ?? b.items)!;
  return merged;
}

function mergeProperties(
  a: Record<string, Shape>,
  b: Record<string, Shape>,
): Record<string, Shape> {
  const names = sortedUnique([...Object.keys(a), ...Object.keys(b)]);
  return Object.fromEntries(
    names.map((name) => {
      const left = has(a, name) ? a[name] : undefined;
      const right = has(b, name) ? b[name] : undefined;
      return [name, left && right ? mergeShapes(left, right) : (left ?? right)!];
    }),
  );
}

/** What is different about `next`, compared with what `base` allows. */
export function compareShapes(base: Shape, next: Shape, path = ""): ShapeChange[] {
  const label = path || "response";
  const newTypes = next.type.filter((type) => !base.type.includes(type));
  if (newTypes.some((type) => type !== "null")) {
    return [
      {
        kind: "type_changed",
        path: label,
        classification: "BREAKING",
        before: base.type.join(" or "),
        after: next.type.join(" or "),
      },
    ];
  }
  const changes: ShapeChange[] = [];
  if (newTypes.includes("null")) {
    changes.push({ kind: "became_nullable", path: label, classification: "POTENTIALLY_BREAKING" });
  }
  if (base.properties && next.properties) {
    changes.push(...compareProperties(base, next, path));
  }
  // An empty list says nothing about what its items look like.
  if (base.items && next.items) {
    changes.push(...compareShapes(base.items, next.items, `${path}[]`));
  }
  return changes;
}

function compareProperties(base: Shape, next: Shape, path: string): ShapeChange[] {
  const before = base.properties!;
  const after = next.properties!;
  const at = (name: string) => (path ? `${path}.${name}` : name);
  const removed = (base.required ?? []).filter((name) => !has(after, name));
  const added = Object.keys(after).filter((name) => !has(before, name));
  const changes: ShapeChange[] = [];

  for (const name of [...removed]) {
    const replacement = findRename(name, removed, added, before, after);
    if (!replacement) continue;
    removed.splice(removed.indexOf(name), 1);
    added.splice(added.indexOf(replacement), 1);
    changes.push({
      kind: "renamed",
      path: at(name),
      classification: "POTENTIALLY_BREAKING",
      before: name,
      after: replacement,
    });
  }
  for (const name of removed) {
    changes.push({ kind: "removed", path: at(name), classification: "BREAKING" });
  }
  for (const name of added) {
    changes.push({ kind: "added", path: at(name), classification: "NON_BREAKING" });
  }
  for (const name of Object.keys(before)) {
    if (has(after, name)) {
      changes.push(...compareShapes(before[name]!, after[name]!, at(name)));
    }
  }
  return changes;
}

/**
 * A guess that a removed field now has another name: a new field of the same type whose
 * name contains the old one, or the only removed and added fields of that object.
 */
function findRename(
  name: string,
  removed: string[],
  added: string[],
  before: Record<string, Shape>,
  after: Record<string, Shape>,
): string | undefined {
  const sameType = added.filter((other) => after[other]!.type.join() === before[name]!.type.join());
  const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const similar = sameType.find(
    (other) => plain(other).includes(plain(name)) || plain(name).includes(plain(other)),
  );
  if (similar) return similar;
  return removed.length === 1 && added.length === 1 ? sameType[0] : undefined;
}

/**
 * The shape to expect after a confirmed change: what is being sent now, still allowing the
 * fields that were optional before and happen to be absent.
 */
export function nextShape(previous: Shape, observed: Shape): Shape {
  const result: Shape = { ...observed };
  if (previous.properties && observed.properties) {
    const properties = Object.entries(observed.properties).map(([name, child]): [string, Shape] => [
      name,
      has(previous.properties, name) ? nextShape(previous.properties![name]!, child) : child,
    ]);
    for (const [name, child] of Object.entries(previous.properties)) {
      if (!has(observed.properties, name) && !previous.required?.includes(name)) {
        properties.push([name, child]);
      }
    }
    result.properties = Object.fromEntries(properties);
    result.required = (observed.required ?? []).filter(
      (name) => !has(previous.properties, name) || previous.required?.includes(name),
    );
  }
  if (previous.items) {
    result.items = observed.items ? nextShape(previous.items, observed.items) : previous.items;
  }
  return result;
}

export function overallClassification(changes: ShapeChange[]): Classification {
  return changes.reduce<Classification>(
    (worst, change) =>
      severityOrder.indexOf(change.classification) > severityOrder.indexOf(worst)
        ? change.classification
        : worst,
    "NON_BREAKING",
  );
}

export function describeChange(change: ShapeChange): string {
  switch (change.kind) {
    case "removed":
      return `\`${change.path}\` was removed`;
    case "added":
      return `\`${change.path}\` was added`;
    case "renamed":
      return `\`${change.path}\` appears to be renamed to \`${change.after}\``;
    case "became_nullable":
      return `\`${change.path}\` can now be empty (null)`;
    case "type_changed":
      return `\`${change.path}\` changed from ${change.before} to ${change.after}`;
  }
}

/** The same set of changes always gives the same value, whatever their order. */
export function changeFingerprint(changes: ShapeChange[]): string {
  const parts = changes.map((change) => `${change.kind}:${change.path}:${change.after ?? ""}`);
  return createHash("sha256").update(parts.sort().join("|")).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function has(record: object | undefined, name: string): boolean {
  return record !== undefined && Object.prototype.hasOwnProperty.call(record, name);
}

function sortedUnique<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort();
}
