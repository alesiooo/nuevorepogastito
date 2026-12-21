const token = new URLSearchParams(window.location.search).get("order");
const title = document.querySelector("#status-title");
const message = document.querySelector("#status-message");
const orderNumber = document.querySelector("#order-number");
const refreshButton = document.querySelector("#refresh-status");
let pollingTimer;

function stopPolling() {
  window.clearInterval(pollingTimer);
  refreshButton.hidden = true;
}

async function refreshStatus() {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) {
    title.textContent = "No encontramos el pedido";
    message.textContent = "Volvé a la tienda y consultá con nosotros si ya realizaste un pago.";
    stopPolling();
    return;
  }
  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(token)}`);
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "No se pudo consultar el pedido");
    orderNumber.textContent = `Pedido ${token.slice(0, 8).toUpperCase()}`;
    if (result.status === "paid" || result.status === "shipped" || result.status === "delivered") {
      title.textContent = result.status === "paid" ? "¡Pago confirmado!" : "¡Gracias por tu compra!";
      message.textContent = result.status === "shipped"
        ? "Tu pedido está en camino."
        : result.status === "delivered"
          ? "El pedido figura como entregado."
          : "Recibimos tu pedido y pronto comenzaremos a prepararlo.";
      localStorage.removeItem("gastito-cart");
      stopPolling();
      return;
    }
    if (result.status === "payment_review") {
      title.textContent = "Estamos revisando tu pago";
      message.textContent = "El pago fue recibido y nuestro equipo debe verificar la disponibilidad del pedido.";
      return;
    }
    if (result.status === "refunded") {
      title.textContent = "Pago reembolsado";
      message.textContent = "Mercado Pago informó que el pago fue reembolsado. Consultá el plazo de acreditación con tu medio de pago.";
      stopPolling();
      return;
    }
    if (result.status === "expired" || result.status === "cancelled") {
      title.textContent = "El pedido venció";
      message.textContent = "No se confirmó el pago. Volvé a la tienda para iniciar una compra nueva.";
      stopPolling();
      return;
    }
    title.textContent = "Pago pendiente de confirmación";
    message.textContent = "Mercado Pago todavía no confirmó el pago. Esta página se actualizará automáticamente.";
  } catch (error) {
    title.textContent = "No pudimos consultar el pedido";
    message.textContent = error.message;
  }
}

refreshButton.addEventListener("click", refreshStatus);
refreshStatus();
pollingTimer = window.setInterval(refreshStatus, 5000);
