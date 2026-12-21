CREATE DATABASE IF NOT EXISTS gastito_store CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE gastito_store;

CREATE TABLE IF NOT EXISTS products (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  description VARCHAR(255) NOT NULL,
  price DECIMAL(10, 2) NOT NULL,
  category VARCHAR(60) NOT NULL,
  image VARCHAR(255) NOT NULL,
  stock INT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX products_stock_idx (stock)
);

CREATE TABLE IF NOT EXISTS orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_token CHAR(64) NOT NULL UNIQUE,
  customer_name VARCHAR(120) NOT NULL,
  customer_email VARCHAR(160) NOT NULL,
  customer_phone VARCHAR(40) NOT NULL,
  shipping_address VARCHAR(255) NOT NULL,
  shipping_city VARCHAR(100) NOT NULL,
  shipping_postal_code VARCHAR(20) NOT NULL,
  subtotal DECIMAL(10, 2) NOT NULL,
  shipping_cost DECIMAL(10, 2) NOT NULL DEFAULT 0,
  total DECIMAL(10, 2) NOT NULL,
  policy_version VARCHAR(40) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  payment_status VARCHAR(30) NULL,
  payment_id VARCHAR(80) NULL,
  payment_preference_id VARCHAR(80) NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX orders_status_expiry_idx (status, expires_at),
  INDEX orders_created_at_idx (created_at)
);

CREATE TABLE IF NOT EXISTS order_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id),
  INDEX order_items_order_idx (order_id)
);

INSERT INTO products (name, description, price, category, image, stock)
SELECT 'Auriculares Pulse', 'Sonido envolvente y 30 horas de batería.', 28999.00, 'Tecnología', '/assets/auriculares.svg', 12
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Auriculares Pulse');

INSERT INTO products (name, description, price, category, image, stock)
SELECT 'Zapatillas Urban', 'Diseño liviano para todos los días.', 54999.00, 'Moda', '/assets/zapatillas.svg', 20
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Zapatillas Urban');

INSERT INTO products (name, description, price, category, image, stock)
SELECT 'Reloj Minimal', 'Un clásico moderno con correa de cuero.', 42999.00, 'Accesorios', '/assets/reloj.svg', 8
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Reloj Minimal');

INSERT INTO products (name, description, price, category, image, stock)
SELECT 'Mochila Transit', 'Resistente al agua y con compartimiento notebook.', 35999.00, 'Accesorios', '/assets/mochila.svg', 15
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Mochila Transit');

INSERT INTO products (name, description, price, category, image, stock)
SELECT 'Smartwatch One', 'Seguimiento deportivo y notificaciones.', 67999.00, 'Tecnología', '/assets/smartwatch.svg', 10
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Smartwatch One');

INSERT INTO products (name, description, price, category, image, stock)
SELECT 'Cámara Pocket', 'Capturas nítidas en un formato compacto.', 79999.00, 'Tecnología', '/assets/camara.svg', 6
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'Cámara Pocket');
