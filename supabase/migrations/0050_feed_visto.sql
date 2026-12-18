-- 0050: última visita ao feed.
--
-- `perfis.feed_visto_em` alimenta o anel dos amigos com post novo e o contador "Feed" da barra lateral. A coluna é do
-- próprio usuário (a RLS de `perfis` já limita leitura e escrita ao dono). `feed_novos_contar` conta por cima de
-- `feed_listar`, para não repetir as regras de quem vê o quê; nenhuma função existente muda.
--
-- Pré-requisito: 0048.

begin;

alter table perfis add column if not exists feed_visto_em timestamptz;

create or replace function feed_novos_contar()
returns int
language sql
stable
security invoker
set search_path = public
as $$
  select count(*)::int
    from perfis p
    cross join lateral feed_listar(50, null) f
   where p.user_id = auth.uid()
     and not f.proprio
     and f.marcado_em > p.feed_visto_em
$$;

revoke all on function feed_novos_contar() from public, anon;
grant execute on function feed_novos_contar() to authenticated;

commit;
