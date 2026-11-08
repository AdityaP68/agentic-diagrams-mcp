-- Made-up online shop schema for the product review (hard case: 18 tables, composite keys, ALTER TABLE FKs, one FK cycle).
CREATE TABLE customer (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(320) NOT NULL UNIQUE,
  full_name VARCHAR(200) NOT NULL,
  default_address_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE address (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customer(id),
  line1 VARCHAR(200) NOT NULL,
  city VARCHAR(100) NOT NULL,
  postcode VARCHAR(20) NOT NULL,
  country CHAR(2) NOT NULL
);
ALTER TABLE customer ADD CONSTRAINT fk_customer_default_address FOREIGN KEY (default_address_id) REFERENCES address(id);
CREATE TABLE category (
  id SERIAL PRIMARY KEY,
  parent_id INT REFERENCES category(id),
  name VARCHAR(100) NOT NULL
);
CREATE TABLE brand (id SERIAL PRIMARY KEY, name VARCHAR(100) NOT NULL UNIQUE);
CREATE TABLE product (
  id BIGSERIAL PRIMARY KEY,
  sku VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  brand_id INT REFERENCES brand(id),
  category_id INT NOT NULL REFERENCES category(id),
  price_cents INT NOT NULL CHECK (price_cents >= 0)
);
CREATE TABLE warehouse (id SERIAL PRIMARY KEY, code VARCHAR(10) NOT NULL UNIQUE, city VARCHAR(100));
CREATE TABLE stock (
  warehouse_id INT NOT NULL REFERENCES warehouse(id),
  product_id BIGINT NOT NULL REFERENCES product(id),
  quantity INT NOT NULL,
  PRIMARY KEY (warehouse_id, product_id)
);
CREATE TABLE cart (id BIGSERIAL PRIMARY KEY, customer_id BIGINT REFERENCES customer(id), updated_at TIMESTAMPTZ);
CREATE TABLE cart_item (
  cart_id BIGINT NOT NULL REFERENCES cart(id) ON DELETE CASCADE,
  product_id BIGINT NOT NULL REFERENCES product(id),
  quantity INT NOT NULL,
  PRIMARY KEY (cart_id, product_id)
);
CREATE TABLE promotion (id SERIAL PRIMARY KEY, code VARCHAR(30) UNIQUE, percent_off INT);
CREATE TABLE customer_order (
  id BIGSERIAL PRIMARY KEY,
  customer_id BIGINT NOT NULL REFERENCES customer(id),
  shipping_address_id BIGINT NOT NULL REFERENCES address(id),
  promotion_id INT REFERENCES promotion(id),
  status VARCHAR(20) NOT NULL,
  placed_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE order_line (
  order_id BIGINT NOT NULL REFERENCES customer_order(id),
  line_no INT NOT NULL,
  product_id BIGINT NOT NULL REFERENCES product(id),
  quantity INT NOT NULL,
  unit_price_cents INT NOT NULL,
  PRIMARY KEY (order_id, line_no)
);
CREATE TABLE payment (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES customer_order(id),
  provider_ref VARCHAR(100),
  amount_cents INT NOT NULL,
  status VARCHAR(20) NOT NULL
);
CREATE TABLE refund (
  id BIGSERIAL PRIMARY KEY,
  payment_id BIGINT NOT NULL REFERENCES payment(id),
  amount_cents INT NOT NULL
);
CREATE TABLE shipment (
  id BIGSERIAL PRIMARY KEY,
  order_id BIGINT NOT NULL REFERENCES customer_order(id),
  warehouse_id INT NOT NULL REFERENCES warehouse(id),
  carrier VARCHAR(40),
  tracking_no VARCHAR(60)
);
CREATE TABLE shipment_line (
  shipment_id BIGINT NOT NULL REFERENCES shipment(id),
  order_id BIGINT NOT NULL,
  line_no INT NOT NULL,
  quantity INT NOT NULL,
  PRIMARY KEY (shipment_id, order_id, line_no),
  FOREIGN KEY (order_id, line_no) REFERENCES order_line(order_id, line_no)
);
CREATE TABLE review (
  id BIGSERIAL PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES product(id),
  customer_id BIGINT NOT NULL REFERENCES customer(id),
  rating SMALLINT NOT NULL,
  UNIQUE (product_id, customer_id)
);
CREATE TABLE wishlist (
  customer_id BIGINT NOT NULL REFERENCES customer(id),
  product_id BIGINT NOT NULL REFERENCES product(id),
  PRIMARY KEY (customer_id, product_id)
);
CREATE INDEX idx_order_customer ON customer_order(customer_id);
CREATE INDEX idx_product_category ON product(category_id);
