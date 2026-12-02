CREATE TABLE customers (
  id BIGINT PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  name TEXT
);

CREATE TABLE products (
  id BIGINT PRIMARY KEY,
  sku VARCHAR(40) NOT NULL,
  price NUMERIC(10, 2) NOT NULL
);

CREATE TABLE orders (
  id BIGINT PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customers (id),
  referrer_id BIGINT REFERENCES customers (id),
  placed_at TIMESTAMP NOT NULL
);

CREATE TABLE order_items (
  order_id BIGINT NOT NULL REFERENCES orders (id),
  product_id BIGINT NOT NULL REFERENCES products (id),
  quantity INT NOT NULL,
  PRIMARY KEY (order_id, product_id)
);

CREATE TABLE customer_profiles (
  customer_id BIGINT PRIMARY KEY REFERENCES customers (id),
  bio TEXT
);
