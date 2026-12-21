# Gastito Store

Tienda responsive con búsqueda y orden del catálogo, filtros, carrito, cálculo de envío, inventario MySQL, panel privado y checkout real mediante Mercado Pago.

## Requisitos

- Node.js 18 o superior
- MySQL 8 o superior
- Dominio público con HTTPS para pagos, retorno del checkout y notificaciones
- Cuenta de vendedor de Mercado Pago y sus credenciales

## Preparar el entorno

```bash
npm install
cp .env.example .env
mysql -u root -p < schema.sql
npm start
```

En local, la tienda muestra productos de demostración si MySQL no está disponible. Ese modo no procesa pedidos ni pagos.

Para una base ya creada con la versión anterior de la tienda, aplicá la migración **una sola vez**:

```bash
mysql -u root -p < migrations/001_checkout.sql
```

## Habilitar ventas reales

Configurá `.env` con valores propios y secretos guardados solo en el servidor:

- `NODE_ENV=production` y `DEMO_MODE=false`.
- `APP_URL` como la URL HTTPS pública exacta, sin rutas ni barra final.
- `DB_*` con un usuario MySQL dedicado y una contraseña fuerte; no uses `root` en producción.
- `MP_ACCESS_TOKEN` con el token de vendedor de Mercado Pago y `MP_WEBHOOK_SECRET` con la clave de firma de notificaciones. Configurá la URL de notificaciones `https://tu-dominio/api/payments/mercadopago/webhook` en Mercado Pago.
- `ADMIN_PASSWORD` con al menos 16 caracteres y `ADMIN_SESSION_SECRET` con al menos 32 caracteres aleatorios.
- `STORE_NAME`, `STORE_CONTACT_EMAIL`, `FREE_SHIPPING_THRESHOLD` y `SHIPPING_FEE` con los datos comerciales reales.
- Reemplazá el borrador de `/politicas.html` con información y políticas revisadas para tu negocio y jurisdicción. Después configurá `POLICY_VERSION` y `POLICIES_PUBLISHED=true`.

Si falta la base de datos, el HTTPS público, el procesador de pagos, la cuenta administrativa o la confirmación de las políticas, el checkout queda bloqueado: la app no registra pedidos ficticios ni informa pagos como aprobados. Mercado Pago confirma los pagos mediante notificaciones firmadas; el stock se reserva durante 30 minutos y se libera cuando vence el intento.

El panel privado está en `/admin.html`: permite actualizar el catálogo, precios y stock, revisar pedidos y marcar los pagados como enviados o entregados. Los productos incluidos y sus precios son datos de ejemplo; reemplazalos antes de habilitar ventas. El sitio no configura impuestos, transportistas, facturación ni políticas legales por cuenta propia.

## Publicar en Netlify

El proyecto incluye `netlify.toml` y una Netlify Function que adapta Express. Para publicar una vista previa, subí estos cambios a GitHub y en Netlify elegí **Add new site → Import an existing project**, seleccioná este repositorio y desplegá la rama. El sitio se publica en modo demostración: sirve el catálogo de muestra y bloquea las compras reales.

Netlify no aloja la base MySQL. Para activar ventas, conectá una base MySQL externa accesible desde funciones serverless, configurá TLS (`DB_SSL=true` y, si el proveedor lo requiere, `DB_SSL_CA`) y cargá las variables secretas de la sección anterior en **Site configuration → Environment variables**. Cambiá `DEMO_MODE=false` y `APP_URL` por el dominio HTTPS de Netlify antes de habilitar pagos. No agregues claves al repositorio ni a `netlify.toml`.

## Comprobaciones

```bash
npm test
```

`GET /api/health` informa disponibilidad de MySQL, modo demostración y configuración del checkout.
