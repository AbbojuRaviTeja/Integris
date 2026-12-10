// Unit tests for comparing response shapes.
const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const {
  compareShapes,
  isResponseShape,
  mergeShapes,
  nextShape,
  overallClassification,
  parseShape,
} = require("../../dist-test/schemas/shape");

const text = { type: "string" };
const number = { type: "number" };
const object = (properties, required = Object.keys(properties)) =>
  parseShape({ type: "object", properties, required });
const list = (items) => parseShape({ type: "array", ...(items ? { items } : {}) });
const customer = object({ id: number, name: text, email: text });

const summary = (base, next) =>
  compareShapes(base, next).map((change) => `${change.kind} ${change.path}`);
const verdict = (base, next) => overallClassification(compareShapes(base, next));

describe("parseShape", () => {
  it("rejects anything that could carry a value", () => {
    assert.equal(parseShape({ type: "string", example: "ravi@example.com" }), null);
    assert.equal(parseShape({ type: "ravi@example.com" }), null);
    assert.equal(parseShape({ type: "object", properties: { id: "101" } }), null);
    assert.equal(parseShape({ type: "object", properties: {}, required: ["ghost"] }), null);
    assert.equal(parseShape("string"), null);
  });

  it("refuses shapes that are too large or too deep", () => {
    const wide = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`field${i}`, text]));
    assert.equal(isResponseShape({ type: "object", properties: wide }), false);
    let deep = text;
    for (let level = 0; level < 20; level += 1) deep = { type: "array", items: deep };
    assert.equal(parseShape(deep), null);
  });
});

describe("compareShapes", () => {
  it("finds nothing when the response matches", () => {
    assert.deepEqual(summary(customer, customer), []);
  });

  it("calls a removed field breaking", () => {
    const next = object({ id: number, name: text });
    assert.deepEqual(summary(customer, next), ["removed email"]);
    assert.equal(verdict(customer, next), "BREAKING");
  });

  it("calls a changed type breaking", () => {
    const next = object({ id: text, name: text, email: text });
    assert.deepEqual(summary(customer, next), ["type_changed id"]);
    assert.equal(verdict(customer, next), "BREAKING");
  });

  it("recognises a likely rename", () => {
    const next = object({ id: number, full_name: text, email: text });
    assert.deepEqual(summary(customer, next), ["renamed name"]);
    assert.equal(verdict(customer, next), "POTENTIALLY_BREAKING");
  });

  it("calls a new field harmless", () => {
    const next = object({ id: number, name: text, email: text, phone: text });
    assert.deepEqual(summary(customer, next), ["added phone"]);
    assert.equal(verdict(customer, next), "NON_BREAKING");
  });

  it("flags a field that can now be null", () => {
    const next = object({ id: number, name: text, email: { type: "null" } });
    assert.deepEqual(summary(customer, next), ["became_nullable email"]);
    assert.equal(verdict(customer, next), "POTENTIALLY_BREAKING");
  });

  it("looks inside nested objects and lists", () => {
    const base = object({ address: object({ city: text }), tags: list(text) });
    const next = object({ address: object({}), tags: list(object({ label: text })) });
    assert.deepEqual(summary(base, next), ["removed address.city", "type_changed tags[]"]);
  });

  it("learns nothing from an empty list", () => {
    assert.deepEqual(summary(list(text), list()), []);
  });

  it("does not mind an optional field being absent", () => {
    const base = mergeShapes(customer, object({ id: number, name: text }));
    assert.deepEqual(base.required, ["id", "name"]);
    assert.deepEqual(summary(base, object({ id: number, name: text })), []);
  });
});

describe("nextShape", () => {
  it("drops removed fields but keeps optional ones", () => {
    const base = object({ id: number, email: text, nickname: text }, ["id", "email"]);
    const next = nextShape(base, object({ id: number }));
    assert.deepEqual(Object.keys(next.properties).sort(), ["id", "nickname"]);
    assert.deepEqual(next.required, ["id"]);
  });
});
