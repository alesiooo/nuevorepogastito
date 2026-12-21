const loginPanel = document.querySelector("#admin-login");
const dashboard = document.querySelector("#admin-dashboard");
const loginMessage = document.querySelector("#login-message");
const productForm = document.querySelector("#product-form");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || "No se pudo completar la solicitud");
  return result;
}

async function loadDashboard() {
  try {
    const session = await api("/api/admin/session");
    if (!session.authenticated) {
      loginPanel.hidden = false;
      dashboard.hidden = true;
      return;
    }
    loginPanel.hidden = true;
    dashboard.hidden = false;
    await Promise.all([loadProducts(), loadOrders()]);
  } catch (_error) {
    loginPanel.hidden = false;
    dashboard.hidden = true;
  }
}

async function loadProducts() {
  const products = await api("/api/admin/products");
  document.querySelector("#product-list").innerHTML = products.map((product) => `
    <article class="admin-list-item">
      <div>
        <strong>${escapeHtml(product.name)}</strong>
        <span>${new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(product.price)} · Stock ${Number(product.stock)}</span>
      </div>
      <button class="text-button" data-edit="${Number(product.id)}">Editar</button>
    </article>
  `).join("") || '<p class="admin-note">Todavía no hay productos.</p>';
  document.querySelector("#product-list").dataset.products = JSON.stringify(products);
}

async function loadOrders() {
  const orders = await api("/api/admin/orders");
  document.querySelector("#order-list").innerHTML = orders.map((order) => {
    const date = new Date(order.created_at).toLocaleString("es-AR");
    const canShip = order.status === "paid";
    const canDeliver = order.status === "shipped";
    return `
      <article class="admin-order">
        <div class="admin-order-heading">
          <strong>Pedido #${Number(order.id)}</strong>
          <span class="order-status">${escapeHtml(order.status)}</span>
        </div>
        <p>${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_email)} · ${escapeHtml(order.customer_phone)}</p>
        <p>${escapeHtml(order.shipping_address)}, ${escapeHtml(order.shipping_city)} (${escapeHtml(order.shipping_postal_code)})</p>
        <p>${date} · Total <strong>${new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(order.total)}</strong></p>
        ${order.payment_status ? `<p>Mercado Pago: ${escapeHtml(order.payment_status)}</p>` : ""}
        ${canShip ? `<button class="text-button" data-order-status="shipped" data-order-id="${Number(order.id)}">Marcar enviado</button>` : ""}
        ${canDeliver ? `<button class="text-button" data-order-status="delivered" data-order-id="${Number(order.id)}">Marcar entregado</button>` : ""}
      </article>
    `;
  }).join("") || '<p class="admin-note">Todavía no hay pedidos.</p>';
}

function resetProductForm() {
  productForm.reset();
  productForm.elements.id.value = "";
  document.querySelector("#product-form-title").textContent = "Agregar producto";
  document.querySelector("#cancel-edit").hidden = true;
}

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = new FormData(event.currentTarget).get("password");
  try {
    await api("/api/admin/login", { method: "POST", body: JSON.stringify({ password }) });
    event.currentTarget.reset();
    loginMessage.textContent = "";
    await loadDashboard();
  } catch (error) {
    loginMessage.textContent = error.message;
  }
});

productForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(productForm));
  const id = data.id;
  delete data.id;
  data.price = Number(data.price);
  data.stock = Number(data.stock);
  try {
    await api(id ? `/api/admin/products/${id}` : "/api/admin/products", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(data)
    });
    resetProductForm();
    document.querySelector("#product-message").textContent = "Producto guardado.";
    await loadProducts();
  } catch (error) {
    document.querySelector("#product-message").textContent = error.message;
  }
});

document.querySelector("#product-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-edit]");
  if (!button) return;
  const product = JSON.parse(document.querySelector("#product-list").dataset.products)
    .find((item) => item.id === Number(button.dataset.edit));
  if (!product) return;
  for (const [key, value] of Object.entries(product)) {
    if (productForm.elements[key]) productForm.elements[key].value = value;
  }
  document.querySelector("#product-form-title").textContent = "Editar producto";
  document.querySelector("#cancel-edit").hidden = false;
  productForm.scrollIntoView({ behavior: "smooth", block: "start" });
});

document.querySelector("#cancel-edit").addEventListener("click", resetProductForm);
document.querySelector("#order-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-order-status]");
  if (!button) return;
  try {
    await api(`/api/admin/orders/${button.dataset.orderId}`, {
      method: "PATCH",
      body: JSON.stringify({ status: button.dataset.orderStatus })
    });
    await loadOrders();
  } catch (error) {
    document.querySelector("#toast").textContent = error.message;
    document.querySelector("#toast").classList.add("visible");
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await api("/api/admin/logout", { method: "POST" });
    dashboard.hidden = true;
    loginPanel.hidden = false;
  } catch (error) {
    document.querySelector("#toast").textContent = error.message;
  }
});

loadDashboard();
