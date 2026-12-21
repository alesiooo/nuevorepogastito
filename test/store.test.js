const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const net = require("node:net");
const { once } = require("node:events");
const { after, before, test } = require("node:test");

let server;
let baseUrl;

async function unusedPort() {
  const listener = net.createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

before(async () => {
  const port = await unusedPort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["server.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
      DEMO_MODE: "true",
      DB_HOST: "127.0.0.1",
      DB_PORT: "1",
      DB_USER: "test",
      DB_PASSWORD: "",
      DB_NAME: "unavailable_test_database",
      APP_URL: baseUrl,
      MP_ACCESS_TOKEN: "",
      MP_WEBHOOK_SECRET: "",
      ADMIN_PASSWORD: "",
      ADMIN_SESSION_SECRET: ""
    },
    stdio: "ignore"
  });

  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch (_error) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  throw new Error("La aplicación no inició para las pruebas");
});

after(async () => {
  if (!server || server.exitCode !== null) return;
  server.kill("SIGTERM");
  await once(server, "exit");
});

test("expone catálogo de demostración sin habilitar ventas", async () => {
  const [configResponse, productsResponse] = await Promise.all([
    fetch(`${baseUrl}/api/store-config`),
    fetch(`${baseUrl}/api/products`)
  ]);
  const config = await configResponse.json();
  const products = await productsResponse.json();

  assert.equal(config.demoMode, true);
  assert.equal(config.salesEnabled, false);
  assert.equal(products.length, 6);
});

test("rechaza pedidos mientras pagos y base de datos no estén configurados", async () => {
  const response = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customer: {
        name: "Ana Pérez",
        email: "ana@example.com",
        phone: "123456",
        address: "Calle 1",
        city: "Buenos Aires",
        postalCode: "1000"
      },
      items: [{ productId: 1, quantity: 1 }]
    })
  });

  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /pagos/i);
});
