function loadSavedCart() {
  try {
    const saved = JSON.parse(localStorage.getItem("gastito-cart") || "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter((item) =>
      Number.isSafeInteger(item?.productId) && item.productId > 0 &&
      Number.isSafeInteger(item?.quantity) && item.quantity > 0
    );
  } catch (_error) {
    return [];
  }
}

const state = {
  products: [],
  config: { demoMode: false, salesEnabled: false, shippingFee: 0, freeShippingThreshold: 50000 },
  cart: loadSavedCart(),
  search: ""
};

const money = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 0
});

const grid = document.querySelector("#products-grid");
const cartItems = document.querySelector("#cart-items");
const filter = document.querySelector("#category-filter");
const sort = document.querySelector("#sort-products");
const searchInput = document.querySelector("#product-search");
const dialog = document.querySelector("#checkout-dialog");

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function normalizeSearch(value) {
  return String(value).toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

async function loadProducts() {
  grid.innerHTML = '<p class="empty-cart">Cargando productos...</p>';
  try {
    const [configResponse, productsResponse] = await Promise.all([
      fetch("/api/store-config"),
      fetch("/api/products")
    ]);
    if (!configResponse.ok || !productsResponse.ok) throw new Error("No se pudo cargar el catálogo");
    state.config = await configResponse.json();
    state.products = await productsResponse.json();
    document.title = `${state.config.storeName} | Tienda`;
    document.querySelectorAll(".brand span:last-child").forEach((name) => {
      name.textContent = state.config.storeName;
    });
    const contactLink = document.querySelector("#store-contact");
    contactLink.href = `mailto:${encodeURIComponent(state.config.contactEmail)}`;
    contactLink.textContent = state.config.contactEmail || "Contacto";
    document.querySelector("#demo-banner").hidden = !state.config.demoMode;
    document.querySelector("#announcement").textContent =
      `Envío ${money.format(state.config.shippingFee)} · Gratis desde ${money.format(state.config.freeShippingThreshold)}`;
    const checkoutButton = document.querySelector("#checkout-button");
    const checkoutHelp = document.querySelector("#checkout-help");
    checkoutButton.disabled = !state.config.salesEnabled;
    checkoutHelp.textContent = state.config.salesEnabled
      ? "El pago se completa de forma segura en Mercado Pago."
      : "La tienda está en modo demostración o todavía no configuró pagos y base de datos.";
    const categories = [...new Set(state.products.map((product) => product.category))];
    categories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category;
      option.textContent = category;
      filter.append(option);
    });
    renderProducts();
    grid.setAttribute("aria-busy", "false");
    const availableIds = new Set(state.products.map((product) => product.id));
    const originalCount = state.cart.length;
    state.cart = state.cart.filter((item) => availableIds.has(item.productId));
    for (const item of state.cart) {
      const product = state.products.find((candidate) => candidate.id === item.productId);
      item.quantity = Math.min(item.quantity, Number(product.stock));
    }
    if (state.cart.length !== originalCount) showToast("Se quitó del carrito un producto que ya no está disponible");
    saveCart();
  } catch (error) {
    grid.innerHTML = `<p class="empty-cart">${error.message}</p>`;
    grid.setAttribute("aria-busy", "false");
  }
}

function renderProducts() {
  const category = filter.value;
  const search = normalizeSearch(state.search);
  let products = state.products.filter((product) => {
    const matchesCategory = category === "Todos" || product.category === category;
    const searchableText = normalizeSearch(`${product.name} ${product.description} ${product.category}`);
    return matchesCategory && searchableText.includes(search);
  });
  if (sort.value === "price-asc") products = [...products].sort((a, b) => Number(a.price) - Number(b.price));
  if (sort.value === "price-desc") products = [...products].sort((a, b) => Number(b.price) - Number(a.price));
  if (sort.value === "name") products = [...products].sort((a, b) => a.name.localeCompare(b.name, "es"));

  const count = document.querySelector("#results-count");
  count.textContent = `${products.length} ${products.length === 1 ? "producto" : "productos"}`;
  document.querySelector("#clear-filters").hidden = category === "Todos" && !search;
  if (products.length === 0) {
    grid.innerHTML = `
      <div class="catalog-empty">
        <span class="empty-icon" aria-hidden="true">⌕</span>
        <h3>No encontramos productos</h3>
        <p>Probá con otro término o quitá los filtros.</p>
        <button class="primary-button" data-clear-filters type="button">Limpiar búsqueda</button>
      </div>
    `;
    return;
  }

  grid.innerHTML = products.map((product) => `
    <article class="product-card">
      <div class="product-image">
        <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy">
        <span class="product-category">${escapeHtml(product.category)}</span>
      </div>
      <div class="product-info">
        <span class="stock-label ${Number(product.stock) <= 3 ? "stock-low" : ""}">
          ${Number(product.stock) <= 3 ? `Últimas ${Number(product.stock)} unidades` : "Disponible"}
        </span>
        <h3>${escapeHtml(product.name)}</h3>
        <p>${escapeHtml(product.description)}</p>
        <div class="product-footer">
          <strong class="price">${money.format(product.price)}</strong>
          <button class="add-button" data-add="${Number(product.id)}" aria-label="Agregar ${escapeHtml(product.name)} al carrito" ${Number(product.stock) < 1 ? "disabled" : ""}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"></path></svg>
          </button>
        </div>
      </div>
    </article>
  `).join("");
}

function saveCart() {
  localStorage.setItem("gastito-cart", JSON.stringify(state.cart));
  updateCart();
}

function addToCart(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) return;
  const existing = state.cart.find((item) => item.productId === productId);
  if (existing && existing.quantity >= Number(product.stock)) {
    showToast("No hay más unidades disponibles");
    return;
  }
  if (existing) existing.quantity += 1;
  else state.cart.push({ productId, quantity: 1 });
  saveCart();
  showToast(`${product.name} agregado al carrito`);
}

function updateCart() {
  document.querySelectorAll(".cart-count").forEach((element) => {
    element.textContent = state.cart.reduce((sum, item) => sum + item.quantity, 0);
  });

  if (state.cart.length === 0) {
    cartItems.innerHTML = '<p class="empty-cart">Tu carrito está vacío.</p>';
  } else {
    cartItems.innerHTML = state.cart.map((item) => {
      const product = state.products.find((candidate) => candidate.id === item.productId);
      if (!product) return "";
      return `
        <article class="cart-item">
          <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}">
          <div>
            <h3>${escapeHtml(product.name)}</h3>
            <span class="cart-item-price">${money.format(product.price)}</span>
            <div class="quantity-control">
              <button data-minus="${item.productId}" aria-label="Quitar una unidad">−</button>
              <strong>${item.quantity}</strong>
              <button data-plus="${item.productId}" aria-label="Agregar una unidad" ${item.quantity >= Number(product.stock) ? "disabled" : ""}>+</button>
            </div>
          </div>
          <button class="remove-button" data-remove="${item.productId}">Eliminar</button>
        </article>
      `;
    }).join("");
  }

  const subtotal = state.cart.reduce((sum, item) => {
    const product = state.products.find((candidate) => candidate.id === item.productId);
    return sum + (product ? Number(product.price) * item.quantity : 0);
  }, 0);
  const shipping = subtotal === 0 || subtotal >= Number(state.config.freeShippingThreshold)
    ? 0
    : Number(state.config.shippingFee);
  const total = subtotal + shipping;
  document.querySelector("#subtotal").textContent = money.format(subtotal);
  document.querySelector("#shipping").textContent = subtotal === 0
    ? "A calcular"
    : shipping === 0 ? "Gratis" : money.format(shipping);
  document.querySelector("#total").textContent = money.format(total);
  document.querySelector("#checkout-total").textContent = money.format(total);
  document.querySelector("#checkout-button").disabled = subtotal === 0 || !state.config.salesEnabled;
}

function showSection(section) {
  document.querySelector("#shop").hidden = section !== "shop";
  document.querySelector("#cart").hidden = section !== "cart";
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.section === section);
  });
  if (section === "cart") window.scrollTo({ top: 0, behavior: "smooth" });
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(showToast.timeout);
  showToast.timeout = setTimeout(() => toast.classList.remove("visible"), 2200);
}

grid.addEventListener("click", (event) => {
  if (event.target.closest("[data-clear-filters]")) {
    searchInput.value = "";
    state.search = "";
    filter.value = "Todos";
    sort.value = "featured";
    renderProducts();
    return;
  }
  const button = event.target.closest("[data-add]");
  if (button) addToCart(Number(button.dataset.add));
});

cartItems.addEventListener("click", (event) => {
  const plus = event.target.closest("[data-plus]");
  const minus = event.target.closest("[data-minus]");
  const remove = event.target.closest("[data-remove]");
  let item;
  if (plus) item = state.cart.find((candidate) => candidate.productId === Number(plus.dataset.plus));
  if (minus) item = state.cart.find((candidate) => candidate.productId === Number(minus.dataset.minus));
  if (remove) item = state.cart.find((candidate) => candidate.productId === Number(remove.dataset.remove));
  if (!item) return;

  if (plus) {
    const product = state.products.find((candidate) => candidate.id === item.productId);
    if (!product || item.quantity >= Number(product.stock)) return;
    item.quantity += 1;
  }
  if (minus) item.quantity -= 1;
  if (remove || item.quantity < 1) {
    state.cart = state.cart.filter((candidate) => candidate.productId !== item.productId);
  }
  saveCart();
});

filter.addEventListener("change", renderProducts);
sort.addEventListener("change", renderProducts);
searchInput.addEventListener("input", () => {
  state.search = searchInput.value.trim();
  renderProducts();
});
document.querySelector("#clear-filters").addEventListener("click", () => {
  searchInput.value = "";
  state.search = "";
  filter.value = "Todos";
  sort.value = "featured";
  renderProducts();
});
document.querySelector("#shop-now").addEventListener("click", () => {
  document.querySelector("#shop").scrollIntoView({ behavior: "smooth" });
});
document.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", () => showSection(link.dataset.section));
});
document.querySelector("#continue-shopping").addEventListener("click", () => showSection("shop"));
document.querySelector("#checkout-button").addEventListener("click", () => {
  if (state.cart.length && state.config.salesEnabled) dialog.showModal();
});
document.querySelector("#close-dialog").addEventListener("click", () => dialog.close());

document.querySelector("#checkout-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const formData = new FormData(form);
  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = "Conectando...";

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer: {
          name: formData.get("name"),
          email: formData.get("email"),
          phone: formData.get("phone"),
          address: formData.get("address"),
          city: formData.get("city"),
          postalCode: formData.get("postalCode"),
          acceptedPolicies: formData.get("acceptedPolicies") === "on"
        },
        items: state.cart.map((item) => ({
          productId: item.productId,
          quantity: item.quantity
        }))
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "No se pudo crear el pedido");
    dialog.close();
    window.location.assign(result.checkoutUrl);
  } catch (error) {
    showToast(error.message);
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Continuar a Mercado Pago";
  }
});

loadProducts();
updateCart();
