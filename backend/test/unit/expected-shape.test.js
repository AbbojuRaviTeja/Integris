const test = require("node:test");
const assert = require("node:assert/strict");
const { shapeFromExample } = require("../../dist-test/schemas/shape");

test("keeps field names and types, never values", () => {
  const shape = shapeFromExample({ id: "ch_1", paid: true, items: [{ price: 5 }] });
  assert.deepEqual(shape, {
    type: ["object"],
    properties: {
      id: { type: ["string"] },
      paid: { type: ["boolean"] },
      items: {
        type: ["array"],
        items: {
          type: ["object"],
          properties: { price: { type: ["number"] } },
          required: ["price"],
        },
      },
    },
    required: ["id", "items", "paid"],
  });
});

test("a field only some list items have is optional", () => {
  const { items } = shapeFromExample([{ a: 1, b: 2 }, { a: 3 }]);
  assert.deepEqual(items.required, ["a"]);
});

test("says which field is null", () => {
  assert.throws(() => shapeFromExample({ user: { name: null } }), /`user\.name`/);
});

test("rejects examples that are too deep or too large", () => {
  let deep = 1;
  for (let i = 0; i < 20; i += 1) deep = { child: deep };
  assert.throws(() => shapeFromExample(deep), /deeply/);
  const wide = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`field${i}`, 1]));
  assert.throws(() => shapeFromExample(wide), /too many/);
});
