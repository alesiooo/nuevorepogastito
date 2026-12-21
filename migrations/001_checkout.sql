USE gastito_store;

ALTER TABLE orders
  ADD COLUMN order_token CHAR(64) NULL,
  ADD COLUMN shipping_city VARCHAR(100) NOT NULL DEFAULT '',
  ADD COLUMN shipping_postal_code VARCHAR(20) NOT NULL DEFAULT '',
  ADD COLUMN subtotal DECIMAL(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN shipping_cost DECIMAL(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN policy_version VARCHAR(40) NOT NULL DEFAULT 'legacy',
  ADD COLUMN payment_status VARCHAR(30) NULL,
  ADD COLUMN payment_id VARCHAR(80) NULL,
  ADD COLUMN payment_preference_id VARCHAR(80) NULL,
  ADD COLUMN expires_at DATETIME NULL;

UPDATE orders
SET order_token = SHA2(CONCAT(id, '-', UUID(), '-', RAND()), 256),
    subtotal = total,
    expires_at = DATE_ADD(created_at, INTERVAL 30 MINUTE)
WHERE order_token IS NULL;

ALTER TABLE orders
  MODIFY order_token CHAR(64) NOT NULL,
  MODIFY expires_at DATETIME NOT NULL,
  ADD UNIQUE INDEX orders_order_token_idx (order_token),
  ADD INDEX orders_status_expiry_idx (status, expires_at),
  ADD INDEX orders_created_at_idx (created_at);

UPDATE products SET image = '/assets/auriculares.svg' WHERE name = 'Auriculares Pulse';
UPDATE products SET image = '/assets/zapatillas.svg' WHERE name = 'Zapatillas Urban';
UPDATE products SET image = '/assets/reloj.svg' WHERE name = 'Reloj Minimal';
UPDATE products SET image = '/assets/mochila.svg' WHERE name = 'Mochila Transit';
UPDATE products SET image = '/assets/smartwatch.svg' WHERE name = 'Smartwatch One';
UPDATE products SET image = '/assets/camara.svg' WHERE name = 'Cámara Pocket';
