alter table public.products
  add column sale_percent smallint not null default 0
    constraint products_sale_percent_check check (sale_percent in (0, 10, 20, 30, 40, 50)),
  add column sale_price numeric generated always as
    (round(price::numeric * (100 - sale_percent) / 100, 2)) stored not null;
