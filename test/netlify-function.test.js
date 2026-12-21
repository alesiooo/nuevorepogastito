const assert = require("node:assert/strict");
const { test } = require("node:test");

process.env.NODE_ENV = "production";
process.env.DEMO_MODE = "true";
process.env.DB_HOST = "127.0.0.1";
process.env.DB_PORT = "1";
process.env.DB_USER = "test";
process.env.DB_PASSWORD = "";
process.env.DB_NAME = "unavailable_test_database";

const { handler } = require("../netlify/functions/api");

test("Netlify Function routes rewritten API paths to the Express application", async () => {
  const result = await handler({
    httpMethod: "GET",
    path: "/.netlify/functions/api/api/store-config",
    headers: { host: "example.netlify.app" },
    queryStringParameters: null,
    body: null,
    isBase64Encoded: false
  });

  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).demoMode, true);
  assert.equal(JSON.parse(result.body).salesEnabled, false);
});
