require("dotenv").config();
const crypto = require("node:crypto");
const express = require("express");
const path = require("node:path");
const mysql = require("mysql2/promise");

const app = express();
const port = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";
const demoMode = process.env.DEMO_MODE !== "false";
const freeShippingThreshold = Number(process.env.FREE_SHIPPING_THRESHOLD || 50000);
const shippingFee = Number(process.env.SHIPPING_FEE || 4500);
const orderExpiryMinutes = 30;

const demoProducts = [
  { id: 1, name: "Auriculares Pulse", description: "Sonido envolvente y 30 horas de batería.", price: 28999, category: "Tecnología", image: "/assets/auriculares.svg", stock: 12 },
  { id: 2, name: "Zapatillas Urban", description: "Diseño liviano para todos los días.", price: 54999, category: "Moda", image: "/assets/zapatillas.svg", stock: 20 },
  { id: 3, name: "Reloj Minimal", description: "Un clásico moderno con correa de cuero.", price: 42999, category: "Accesorios", image: "/assets/reloj.svg", stock: 8 },
  { id: 4, name: "Mochila Transit", description: "Resistente al agua y con compartimiento notebook.", price: 35999, category: "Accesorios", image: "/assets/mochila.svg", stock: 15 },
  { id: 5, name: "Smartwatch One", description: "Seguimiento deportivo y notificaciones.", price: 67999, category: "Tecnología", image: "/assets/smartwatch.svg", stock: 10 },
  { id: 6, name: "Cámara Pocket", description: "Capturas nítidas en un formato compacto.", price: 79999, category: "Tecnología", image: "/assets/camara.svg", stock: 6 }
];

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "gastito_store",
  waitForConnections: true,
  connectionLimit: 2,
  connectTimeout: 4000,
  ssl: process.env.DB_SSL_CA
    ? { ca: process.env.DB_SSL_CA }
    : process.env.DB_SSL === "true" || isProduction
      ? {}
      : undefined
});

const loginAttempts = new Map();
const checkoutAttempts = new Map();
const sessionDurationSeconds = 8 * 60 * 60;

app.disable("x-powered-by");
app.use((request, response, next) => {
  response.set({
    "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY"
  });
  if (isProduction) response.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
});
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public"), { etag: true, maxAge: isProduction ? "1d" : 0 }));

function apiError(response, status, message) {
  return response.status(status).json({ message });
}

function cents(value) {
  return Math.round(Number(value) * 100);
}

function normalizeText(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function salesConfigurationReady() {
  if (demoMode) return false;
  if (!process.env.MP_ACCESS_TOKEN || !process.env.MP_WEBHOOK_SECRET || !process.env.APP_URL ||
      !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 16 ||
      !process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET.length < 32 ||
      !process.env.STORE_NAME || process.env.STORE_NAME === "Nombre comercial" ||
      !process.env.POLICY_VERSION || process.env.POLICIES_PUBLISHED !== "true" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.STORE_CONTACT_EMAIL || "")) return false;
  if (!Number.isFinite(shippingFee) || shippingFee < 0 ||
      !Number.isFinite(freeShippingThreshold) || freeShippingThreshold < 0) return false;
  try {
    const appUrl = new URL(process.env.APP_URL);
    return appUrl.pathname === "/" && !appUrl.search && !appUrl.hash && appUrl.protocol === "https:";
  } catch (_error) {
    return false;
  }
}

async function databaseIsReady() {
  try {
    await Promise.all([
      pool.query("SELECT id, name, price, stock FROM products LIMIT 0"),
      pool.query("SELECT order_token, policy_version, expires_at FROM orders LIMIT 0"),
      pool.query("SELECT order_id, product_id, quantity, unit_price FROM order_items LIMIT 0")
    ]);
    return true;
  } catch (_error) {
    return false;
  }
}

async function getProducts() {
  try {
    const [rows] = await pool.query(
      "SELECT id, name, description, price, category, image, stock FROM products WHERE stock > 0 ORDER BY id"
    );
    return rows;
  } catch (error) {
    if (demoMode && !(await databaseIsReady())) {
      console.warn("Base de datos no disponible; mostrando el catálogo de demostración.");
      return demoProducts;
    }
    throw error;
  }
}

function getCookie(request, name) {
  const cookies = request.headers.cookie || "";
  const entry = cookies.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : "";
}

function createAdminSession(expiresAt) {
  const payload = Buffer.from(String(expiresAt)).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.ADMIN_SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function hasValidAdminSession(request) {
  if (!process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET.length < 32) return false;
  const [payload, signature] = getCookie(request, "gastito_admin").split(".");
  if (!payload || !signature) return false;
  const expected = crypto.createHmac("sha256", process.env.ADMIN_SESSION_SECRET).update(payload).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch (_error) {
    return false;
  }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return false;
  const expiresAt = Number(Buffer.from(payload, "base64url").toString());
  return Number.isFinite(expiresAt) && expiresAt > Math.floor(Date.now() / 1000);
}

function requireAdmin(request, response, next) {
  if (!hasValidAdminSession(request)) return apiError(response, 401, "Iniciá sesión como administrador");
  if (request.method !== "GET" && process.env.APP_URL) {
    const origin = request.get("origin");
    if (!origin || new URL(origin).origin !== new URL(process.env.APP_URL).origin) {
      return apiError(response, 403, "Origen no permitido");
    }
  }
  next();
}

function validImagePath(image) {
  return typeof image === "string" && /^\/assets\/[a-z0-9-]+\.svg$/i.test(image);
}

function validProduct(product) {
  return normalizeText(product?.name, 120) &&
    normalizeText(product?.description, 255) &&
    normalizeText(product?.category, 60) &&
    validImagePath(product?.image) &&
    Number.isFinite(Number(product?.price)) &&
    Number(product.price) > 0 &&
    Number.isInteger(Number(product?.stock)) &&
    Number(product.stock) >= 0;
}

async function releaseExpiredOrders() {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [orders] = await connection.query(
      "SELECT id FROM orders WHERE status = 'pending' AND expires_at <= UTC_TIMESTAMP() FOR UPDATE"
    );
    for (const order of orders) {
      const [items] = await connection.execute(
        "SELECT product_id, quantity FROM order_items WHERE order_id = ?",
        [order.id]
      );
      for (const item of items) {
        await connection.execute(
          "UPDATE products SET stock = stock + ? WHERE id = ?",
          [item.quantity, item.product_id]
        );
      }
      await connection.execute("UPDATE orders SET status = 'expired' WHERE id = ?", [order.id]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function requestMercadoPago(pathname, options = {}) {
  const response = await fetch(`https://api.mercadopago.com${pathname}`, {
    ...options,
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...options.headers
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || "El proveedor de pagos no aceptó la solicitud");
    error.status = response.status;
    throw error;
  }
  return data;
}

function validMercadoPagoSignature(request, paymentId) {
  const signature = request.get("x-signature") || "";
  const requestId = request.get("x-request-id") || "";
  const parts = Object.fromEntries(signature.split(",").map((part) => {
    const [key, value] = part.trim().split("=");
    return [key, value];
  }));
  if (!parts.ts || !parts.v1 || !requestId) return false;
  const manifest = `id:${String(paymentId).toLowerCase()};request-id:${requestId};ts:${parts.ts};`;
  const expected = crypto.createHmac("sha256", process.env.MP_WEBHOOK_SECRET).update(manifest).digest();
  const actual = Buffer.from(parts.v1, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

app.get("/api/health", async (_request, response) => {
  const database = await databaseIsReady();
  response.json({
    status: "ok",
    database: database ? "connected" : "disconnected",
    paymentsConfigured: salesConfigurationReady(),
    demoMode
  });
});

app.get("/api/store-config", async (_request, response) => {
  const database = await databaseIsReady();
  response.json({
    demoMode,
    salesEnabled: database && salesConfigurationReady(),
    shippingFee,
    freeShippingThreshold,
    storeName: process.env.STORE_NAME || "Gastito",
    contactEmail: process.env.STORE_CONTACT_EMAIL || ""
  });
});

app.get("/api/products", async (_request, response) => {
  try {
    if (await databaseIsReady()) await releaseExpiredOrders();
    response.json(await getProducts());
  } catch (error) {
    console.error("No se pudo cargar el catálogo:", error.message);
    apiError(response, 503, "La tienda no está disponible en este momento");
  }
});

app.get("/api/products/:id", async (request, response) => {
  try {
    const products = await getProducts();
    const product = products.find((item) => item.id === Number(request.params.id));
    if (!product) return apiError(response, 404, "Producto no encontrado");
    response.json(product);
  } catch (error) {
    console.error("No se pudo cargar el producto:", error.message);
    apiError(response, 503, "La tienda no está disponible en este momento");
  }
});

app.post("/api/orders", async (request, response) => {
  const now = Date.now();
  const attempts = checkoutAttempts.get(request.ip) || { count: 0, resetAt: now + 60_000 };
  if (attempts.resetAt <= now) {
    attempts.count = 0;
    attempts.resetAt = now + 60_000;
  }
  if (attempts.count >= 10) return apiError(response, 429, "Demasiados intentos; esperá un minuto");
  attempts.count += 1;
  checkoutAttempts.set(request.ip, attempts);
  if (!salesConfigurationReady()) {
    return apiError(response, 503, "Los pagos todavía no están configurados para vender");
  }
  if (!(await databaseIsReady())) {
    return apiError(response, 503, "La tienda no puede registrar pedidos en este momento");
  }

  const customer = {
    name: normalizeText(request.body?.customer?.name, 120),
    email: normalizeText(request.body?.customer?.email, 160).toLowerCase(),
    phone: normalizeText(request.body?.customer?.phone, 40),
    address: normalizeText(request.body?.customer?.address, 255),
    city: normalizeText(request.body?.customer?.city, 100),
    postalCode: normalizeText(request.body?.customer?.postalCode, 20)
  };
  if (!customer.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) ||
      !customer.phone || !customer.address || !customer.city || !customer.postalCode) {
    return apiError(response, 400, "Completá correctamente todos los datos de envío");
  }
  if (request.body?.customer?.acceptedPolicies !== true) {
    return apiError(response, 400, "Tenés que aceptar las políticas de compra");
  }
  if (!Array.isArray(request.body?.items) || request.body.items.length === 0 || request.body.items.length > 50) {
    return apiError(response, 400, "El carrito está vacío o no es válido");
  }

  const quantities = new Map();
  for (const item of request.body.items) {
    const productId = Number(item?.productId);
    const quantity = Number(item?.quantity);
    if (!Number.isSafeInteger(productId) || productId < 1 ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) {
      return apiError(response, 400, "El carrito contiene una cantidad inválida");
    }
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
  }
  if ([...quantities.values()].some((quantity) => quantity > 20)) {
    return apiError(response, 400, "La cantidad máxima por producto es 20");
  }

  let orderToken;
  let subtotalCents;
  let shippingCents;
  let totalCents;
  let orderLines;
  let connection;
  try {
    await releaseExpiredOrders();
    connection = await pool.getConnection();
    await connection.beginTransaction();
    const ids = [...quantities.keys()];
    const [products] = await connection.query(
      `SELECT id, name, price, stock FROM products WHERE id IN (${ids.map(() => "?").join(",")}) FOR UPDATE`,
      ids
    );
    if (products.length !== ids.length) {
      await connection.rollback();
      return apiError(response, 400, "Uno o más productos ya no están disponibles");
    }
    orderLines = products.map((product) => {
      const quantity = quantities.get(product.id);
      if (quantity > Number(product.stock)) throw new Error(`No hay stock suficiente de ${product.name}`);
      return {
        productId: product.id,
        name: product.name,
        quantity,
        unitPrice: Number(product.price),
        lineCents: cents(product.price) * quantity
      };
    });
    subtotalCents = orderLines.reduce((sum, item) => sum + item.lineCents, 0);
    shippingCents = subtotalCents >= cents(freeShippingThreshold) ? 0 : cents(shippingFee);
    totalCents = subtotalCents + shippingCents;
    orderToken = crypto.randomBytes(32).toString("hex");
    const [result] = await connection.execute(
      `INSERT INTO orders
       (order_token, customer_name, customer_email, customer_phone, shipping_address, shipping_city, shipping_postal_code, subtotal, shipping_cost, total, policy_version, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${orderExpiryMinutes} MINUTE))`,
      [orderToken, customer.name, customer.email, customer.phone, customer.address,
        customer.city, customer.postalCode, subtotalCents / 100, shippingCents / 100,
        totalCents / 100, process.env.POLICY_VERSION]
    );
    for (const item of orderLines) {
      await connection.execute(
        "INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES (?, ?, ?, ?)",
        [result.insertId, item.productId, item.quantity, item.unitPrice]
      );
      const [updated] = await connection.execute(
        "UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?",
        [item.quantity, item.productId, item.quantity]
      );
      if (updated.affectedRows !== 1) throw new Error("El stock cambió mientras se procesaba el pedido");
    }
    await connection.commit();
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("No se pudo revertir la reserva:", rollbackError.message);
      }
    }
    console.error("No se pudo reservar el pedido:", error.message);
    return apiError(response, error.code ? 503 : 400,
      error.code ? "No se pudo reservar el pedido; intentá nuevamente" : error.message);
  } finally {
    if (connection) connection.release();
  }

  try {
    const appUrl = process.env.APP_URL.replace(/\/+$/, "");
    const returnUrl = `${appUrl}/pedido.html?order=${orderToken}`;
    const preference = await requestMercadoPago("/checkout/preferences", {
      method: "POST",
      body: JSON.stringify({
        items: [
          ...orderLines.map((item) => ({
            id: String(item.productId),
            title: item.name,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            currency_id: "ARS"
          })),
          ...(shippingCents ? [{
            id: "shipping",
            title: "Envío",
            quantity: 1,
            unit_price: shippingCents / 100,
            currency_id: "ARS"
          }] : [])
        ],
        payer: { name: customer.name, email: customer.email, phone: { number: customer.phone } },
        external_reference: orderToken,
        notification_url: `${appUrl}/api/payments/mercadopago/webhook`,
        back_urls: {
          success: returnUrl,
          pending: returnUrl,
          failure: returnUrl
        },
        auto_return: "approved",
        expires: true,
        expiration_date_from: new Date().toISOString(),
        expiration_date_to: new Date(Date.now() + orderExpiryMinutes * 60 * 1000).toISOString()
      })
    });
    const checkoutUrl = process.env.MP_ACCESS_TOKEN.startsWith("TEST-")
      ? preference.sandbox_init_point || preference.init_point
      : preference.init_point;
    if (!preference.id || !checkoutUrl) throw new Error("Mercado Pago no devolvió un enlace de pago");
    const parsedCheckoutUrl = new URL(checkoutUrl);
    if (parsedCheckoutUrl.protocol !== "https:" ||
        !["mercadopago.com", "mercadopago.com.ar"].some((domain) =>
          parsedCheckoutUrl.hostname === domain || parsedCheckoutUrl.hostname.endsWith(`.${domain}`))) {
      throw new Error("Mercado Pago devolvió un enlace no válido");
    }
    await pool.execute(
      "UPDATE orders SET payment_preference_id = ? WHERE order_token = ?",
      [preference.id, orderToken]
    );
    response.status(201).json({
      orderToken,
      checkoutUrl,
      subtotal: subtotalCents / 100,
      shipping: shippingCents / 100,
      total: totalCents / 100
    });
  } catch (error) {
    console.error("No se pudo iniciar el pago:", error.message);
    try {
      const rollback = await pool.getConnection();
      try {
        await rollback.beginTransaction();
        const [orders] = await rollback.execute(
          "SELECT id FROM orders WHERE order_token = ? AND status = 'pending' FOR UPDATE",
          [orderToken]
        );
        if (orders[0]) {
          for (const item of orderLines) {
            await rollback.execute(
              "UPDATE products SET stock = stock + ? WHERE id = ?",
              [item.quantity, item.productId]
            );
          }
          await rollback.execute("UPDATE orders SET status = 'cancelled' WHERE id = ?", [orders[0].id]);
        }
        await rollback.commit();
      } catch (rollbackError) {
        await rollback.rollback();
        console.error("No se pudo liberar la reserva:", rollbackError.message);
      } finally {
        rollback.release();
      }
    } catch (rollbackError) {
      console.error("No se pudo recuperar el stock reservado:", rollbackError.message);
    }
    apiError(response, 502, "No se pudo iniciar el pago; no se realizó ningún cobro. Intentá nuevamente.");
  }
});

app.get("/api/orders/:token", async (request, response) => {
  if (!/^[a-f0-9]{64}$/.test(request.params.token)) return apiError(response, 404, "Pedido no encontrado");
  try {
    await releaseExpiredOrders();
    const [orders] = await pool.execute(
      "SELECT order_token, status, payment_status, total, shipping_cost, created_at FROM orders WHERE order_token = ?",
      [request.params.token]
    );
    if (!orders[0]) return apiError(response, 404, "Pedido no encontrado");
    response.json(orders[0]);
  } catch (error) {
    console.error("No se pudo consultar el pedido:", error.message);
    apiError(response, 503, "No se pudo consultar el pedido");
  }
});

app.post("/api/payments/mercadopago/webhook", async (request, response) => {
  if (!process.env.MP_WEBHOOK_SECRET || !process.env.MP_ACCESS_TOKEN) {
    return apiError(response, 503, "Webhook de pagos no configurado");
  }
  const paymentId = request.body?.data?.id || request.query["data.id"] || request.query.id;
  if (!paymentId || !validMercadoPagoSignature(request, paymentId)) {
    return apiError(response, 401, "Firma de notificación inválida");
  }
  try {
    const payment = await requestMercadoPago(`/v1/payments/${encodeURIComponent(paymentId)}`, { method: "GET" });
    if (!payment.external_reference || !payment.status) return apiError(response, 400, "Pago incompleto");

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [orders] = await connection.execute(
        "SELECT id, order_token, total, status FROM orders WHERE order_token = ? FOR UPDATE",
        [payment.external_reference]
      );
      const order = orders[0];
      if (!order) {
        await connection.rollback();
        return apiError(response, 404, "Pedido asociado al pago no encontrado");
      }
      if (payment.currency_id !== "ARS" || cents(payment.transaction_amount) !== cents(order.total)) {
        await connection.rollback();
        return apiError(response, 400, "El importe o moneda del pago no coincide con el pedido");
      }
      let nextStatus = order.status;
      if (payment.status === "approved" && order.status === "pending") nextStatus = "paid";
      if (["refunded", "charged_back"].includes(payment.status) && order.status === "paid") {
        nextStatus = payment.status === "refunded" ? "refunded" : "payment_review";
      }
      if (payment.status === "approved" && order.status === "expired") {
        const [items] = await connection.execute(
          "SELECT product_id, quantity FROM order_items WHERE order_id = ?",
          [order.id]
        );
        let available = true;
        for (const item of items) {
          const [updated] = await connection.execute(
            "UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?",
            [item.quantity, item.product_id, item.quantity]
          );
          if (updated.affectedRows !== 1) available = false;
        }
        if (!available) {
          await connection.rollback();
          await pool.execute(
            "UPDATE orders SET status = 'payment_review', payment_status = ?, payment_id = ? WHERE id = ?",
            [payment.status, String(payment.id), order.id]
          );
          return response.status(200).json({ received: true, actionRequired: true });
        }
        nextStatus = "paid";
      }
      await connection.execute(
        "UPDATE orders SET status = ?, payment_status = ?, payment_id = ? WHERE id = ?",
        [nextStatus, payment.status, String(payment.id), order.id]
      );
      await connection.commit();
      response.json({ received: true });
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error("No se pudo procesar la notificación de pago:", error.message);
    apiError(response, 500, "No se pudo procesar la notificación");
  }
});

app.post("/api/admin/login", async (request, response) => {
  const ip = request.ip;
  const attempts = loginAttempts.get(ip) || { count: 0, resetAt: Date.now() + 15 * 60 * 1000 };
  if (attempts.resetAt < Date.now()) {
    attempts.count = 0;
    attempts.resetAt = Date.now() + 15 * 60 * 1000;
  }
  if (attempts.count >= 5) return apiError(response, 429, "Demasiados intentos; probá más tarde");
  const configured = process.env.ADMIN_PASSWORD;
  if (!configured || configured.length < 16 || !process.env.ADMIN_SESSION_SECRET ||
      process.env.ADMIN_SESSION_SECRET.length < 32) {
    return apiError(response, 503, "Falta configurar el acceso administrativo");
  }
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  const expected = Buffer.from(configured);
  const provided = Buffer.from(password);
  const matches = expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
  if (!matches) {
    attempts.count += 1;
    loginAttempts.set(ip, attempts);
    return apiError(response, 401, "Contraseña incorrecta");
  }
  loginAttempts.delete(ip);
  const expiry = Math.floor(Date.now() / 1000) + sessionDurationSeconds;
  response.setHeader("Set-Cookie",
    `gastito_admin=${createAdminSession(expiry)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionDurationSeconds}${isProduction ? "; Secure" : ""}`);
  response.json({ authenticated: true });
});

app.get("/api/admin/session", (request, response) => {
  response.json({ authenticated: hasValidAdminSession(request) });
});

app.post("/api/admin/logout", requireAdmin, (_request, response) => {
  response.setHeader("Set-Cookie",
    `gastito_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${isProduction ? "; Secure" : ""}`);
  response.json({ authenticated: false });
});

app.use("/api/admin", requireAdmin);

app.get("/api/admin/products", async (_request, response) => {
  try {
    const [products] = await pool.query("SELECT id, name, description, price, category, image, stock FROM products ORDER BY id DESC");
    response.json(products);
  } catch (error) {
    console.error("No se pudo consultar productos:", error.message);
    apiError(response, 503, "Base de datos no disponible");
  }
});

app.post("/api/admin/products", async (request, response) => {
  if (!validProduct(request.body)) return apiError(response, 400, "Revisá los datos del producto");
  try {
    const { name, description, price, category, image, stock } = request.body;
    const [result] = await pool.execute(
      "INSERT INTO products (name, description, price, category, image, stock) VALUES (?, ?, ?, ?, ?, ?)",
      [normalizeText(name, 120), normalizeText(description, 255), Number(price),
        normalizeText(category, 60), image, Number(stock)]
    );
    response.status(201).json({ id: result.insertId });
  } catch (error) {
    console.error("No se pudo crear el producto:", error.message);
    apiError(response, 503, "No se pudo guardar el producto");
  }
});

app.put("/api/admin/products/:id", async (request, response) => {
  if (!validProduct(request.body)) return apiError(response, 400, "Revisá los datos del producto");
  try {
    const { name, description, price, category, image, stock } = request.body;
    const [existing] = await pool.execute("SELECT id FROM products WHERE id = ?", [Number(request.params.id)]);
    if (!existing.length) return apiError(response, 404, "Producto no encontrado");
    await pool.execute(
      "UPDATE products SET name = ?, description = ?, price = ?, category = ?, image = ?, stock = ? WHERE id = ?",
      [normalizeText(name, 120), normalizeText(description, 255), Number(price),
        normalizeText(category, 60), image, Number(stock), Number(request.params.id)]
    );
    response.json({ updated: true });
  } catch (error) {
    console.error("No se pudo actualizar el producto:", error.message);
    apiError(response, 503, "No se pudo guardar el producto");
  }
});

app.get("/api/admin/orders", async (_request, response) => {
  try {
    const [orders] = await pool.query(
      `SELECT id, customer_name, customer_email, customer_phone, shipping_address,
       shipping_city, shipping_postal_code, subtotal, shipping_cost, total, status,
       payment_status, created_at FROM orders ORDER BY created_at DESC LIMIT 200`
    );
    response.json(orders);
  } catch (error) {
    console.error("No se pudieron consultar pedidos:", error.message);
    apiError(response, 503, "No se pudieron cargar los pedidos");
  }
});

app.patch("/api/admin/orders/:id", async (request, response) => {
  const status = request.body?.status;
  if (!["shipped", "delivered"].includes(status)) {
    return apiError(response, 400, "Estado de pedido no permitido");
  }
  try {
    const [result] = await pool.execute(
      "UPDATE orders SET status = ? WHERE id = ? AND status IN ('paid', 'shipped')",
      [status, Number(request.params.id)]
    );
    if (!result.affectedRows) return apiError(response, 409, "El pedido no se puede actualizar en este estado");
    response.json({ updated: true });
  } catch (error) {
    console.error("No se pudo actualizar el pedido:", error.message);
    apiError(response, 503, "No se pudo actualizar el pedido");
  }
});

app.use((error, _request, response, _next) => {
  console.error("Error en la solicitud:", error.message);
  apiError(response, error.status === 413 ? 413 : 400, "Solicitud inválida");
});

if (require.main === module) {
  const expiryTimer = setInterval(async () => {
    if (!(await databaseIsReady())) return;
    try {
      await releaseExpiredOrders();
    } catch (error) {
      console.error("No se pudieron liberar las reservas vencidas:", error.message);
    }
  }, 60_000);
  expiryTimer.unref();
  app.listen(port, () => {
    console.log(`Gastito Store disponible en http://localhost:${port}`);
    if (demoMode) console.warn("Modo de demostración activo: no se procesan cobros ni pedidos reales.");
  });
}

module.exports = { app, validMercadoPagoSignature };
