const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const { failureReason } = require("../../dist-test/worker/failure-reason");

describe("failureReason", () => {
  it("keeps the kind of error but not its message", () => {
    const error = Object.assign(new Error("Can't reach database server at db.internal:5432"), {
      name: "PrismaClientKnownRequestError",
      code: "P1001",
    });
    assert.equal(
      failureReason(error),
      "Processing failed with PrismaClientKnownRequestError (P1001).",
    );
  });

  it("copes with things that are not errors", () => {
    assert.equal(failureReason("boom"), "Processing failed unexpectedly.");
  });
});
