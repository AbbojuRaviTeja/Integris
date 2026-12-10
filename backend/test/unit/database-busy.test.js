const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseBusyFilter } = require("../../dist-test/database/database-busy.filter");
const { Prisma } = require("../../dist-test/generated/prisma/client");

/** Runs the filter and returns the status code it answered with. */
function statusFor(exception) {
  let status;
  const adapter = {
    isHeadersSent: () => false,
    reply: (_response, _body, code) => (status = code),
    end: () => {},
  };
  const host = { getArgByIndex: () => ({}) };
  new DatabaseBusyFilter(adapter).catch(exception, host);
  return status;
}

const prismaError = (code) =>
  new Prisma.PrismaClientKnownRequestError("failed", { code, clientVersion: "test" });

test("answers 503 when no database connection becomes free", () => {
  assert.equal(statusFor(prismaError("P2028")), 503);
  assert.equal(statusFor(prismaError("P2024")), 503);
});

test("leaves other database errors as 500", () => {
  assert.equal(statusFor(prismaError("P2002")), 500);
});
