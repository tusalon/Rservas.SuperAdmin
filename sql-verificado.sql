-- Marca "Verificado" del SuperAdmin: salones que Raudael comprobo que son reales.
-- Solo anade una columna a la tabla de seguimiento; no toca ningun dato existente.
-- Hasta correrlo, la marca se guarda solo en el navegador donde se puso.
alter table public.seguimiento_comercial_negocios
  add column if not exists verificado boolean not null default false;

-- DESHACER:
-- alter table public.seguimiento_comercial_negocios drop column if exists verificado;
