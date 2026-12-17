-- 0045 — aviso "amigo leu algo" (sininho e Web Push)
--
-- Pré-requisito: 0044 aplicada. O app antigo continua funcionando com este banco: `notificacoes_listar` mantém a
-- assinatura e as colunas (o tipo novo cai no texto genérico dele) e `push_preferencias_definir` aceita a chamada de
-- três parâmetros. O contrário não vale: o app novo precisa desta migration.
--
-- Pedido do Julian (17/12/2026): avisar quando um amigo lê algo que aparece no feed.
--  * UM aviso por pessoa + amigo + dia (fuso de São Paulo). A linha é só um ponteiro (quem, qual dia): a quantidade de
--    volumes e o volume mostrado são calculados na hora de listar, com o que AINDA está visível no feed. Por isso
--    `item_id` é nulo (apagar um dos volumes não leva o aviso do dia junto).
--  * Quem recebe: os amigos que enxergam o post pela regra única do feed (`privado.feed_item_visivel`): feed ligado,
--    item lido, não variante, não oculto, dentro de 90 dias. A própria pessoa nunca.
--  * Nasce por TRIGGER em `itens` (virou lido, ou voltou ao feed) e em `leituras` (releitura, que é post próprio),
--    então vale para qualquer caminho: marcar, "Li hoje", série, formulário, CSV, "Reli".
--  * Mais leituras no mesmo dia: o aviso não lido sobe para o topo; o já lido continua lido (não reapita).
--  * Desmarcar, tirar do feed, virar variante ou apagar: se não sobrar leitura visível naquele dia, o aviso NÃO lido é
--    apagado (padrão da 0033).
--  * Push: interruptor próprio `notif_push_leituras`, DESLIGADO por padrão. O sininho é sempre ativo.

begin;

-- ---------------------------------------------------------------------------------------------
-- Tipo novo
-- ---------------------------------------------------------------------------------------------
alter table notificacoes add column dia date;

alter table notificacoes drop constraint notificacoes_tipo_check;
alter table notificacoes add constraint notificacoes_tipo_check
  check (tipo in ('curtida', 'comentario', 'amizade_pedido', 'amizade_aceita', 'leitura'));
-- O `check` da 0033 que exige item só em curtida/comentário já cobre `leitura` (item nulo).
alter table notificacoes add constraint notificacoes_dia_check check ((tipo = 'leitura') = (dia is not null));

create unique index uq_notificacoes_leitura on notificacoes (user_id, autor_id, dia) where tipo = 'leitura';
create index idx_notificacoes_leitura_autor on notificacoes (autor_id) where tipo = 'leitura' and lida_em is null;

-- ---------------------------------------------------------------------------------------------
-- As leituras de uma pessoa num dia que viram post: a primeira (item marcado como lido) e as releituras.
-- Só os critérios do item; QUEM pode ver é decidido por `privado.feed_item_visivel`.
-- ---------------------------------------------------------------------------------------------
create or replace function privado.leituras_do_dia(p_autor uuid, p_dia date)
returns table (item_id uuid, quando timestamptz)
language sql
stable
security definer
set search_path = public, privado
as $$
  select i.id, i.lido_marcado_em
    from itens i
   where i.user_id = p_autor
     and i.estado = 'lido'
     and i.variante_de is null
     and not i.feed_oculto
     and i.lido_marcado_em >= (p_dia::timestamp at time zone 'America/Sao_Paulo')
     and i.lido_marcado_em < ((p_dia + 1)::timestamp at time zone 'America/Sao_Paulo')
     and i.lido_marcado_em > now() - interval '90 days'
  union all
  select i.id, l.criado_em
    from leituras l
    join itens i on i.id = l.item_id and i.user_id = l.user_id
   where l.user_id = p_autor
     and l.releitura
     and l.criado_em >= (p_dia::timestamp at time zone 'America/Sao_Paulo')
     and l.criado_em < ((p_dia + 1)::timestamp at time zone 'America/Sao_Paulo')
     and l.criado_em > now() - interval '90 days'
     and i.estado = 'lido'
     and i.variante_de is null
     and not i.feed_oculto
$$;

-- ---------------------------------------------------------------------------------------------
-- Criar / desfazer
-- ---------------------------------------------------------------------------------------------
create or replace function privado.avisar_leitura(p_autor uuid, p_item uuid, p_quando timestamptz)
returns void
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  -- Feed desligado (o padrão): nem olha os amigos.
  if p_quando is null or not exists (select 1 from perfis p where p.user_id = p_autor and p.feed_ativo) then
    return;
  end if;
  insert into notificacoes (user_id, tipo, autor_id, dia, criado_em)
  select f.amigo, 'leitura', p_autor, (p_quando at time zone 'America/Sao_Paulo')::date, p_quando
    from (
      select case when a.solicitante = p_autor then a.destinatario else a.solicitante end as amigo
        from amizades a
       where a.status = 'aceita' and p_autor in (a.solicitante, a.destinatario)
    ) f
   where f.amigo <> p_autor
     and privado.feed_item_visivel(f.amigo, p_item)
  on conflict (user_id, autor_id, dia) where tipo = 'leitura'
  do update set criado_em = excluded.criado_em
   where notificacoes.lida_em is null and notificacoes.criado_em < excluded.criado_em;
end;
$$;

-- Apaga os avisos de leitura NÃO lidos deste autor cujo dia ficou sem nenhuma leitura no feed.
create or replace function privado.limpar_avisos_de_leitura(p_autor uuid)
returns void
language sql
security definer
set search_path = public, privado
as $$
  delete from notificacoes n
   where n.tipo = 'leitura'
     and n.autor_id = p_autor
     and n.lida_em is null
     and not exists (select 1 from privado.leituras_do_dia(p_autor, n.dia))
$$;

create or replace function privado.notificar_leitura_item()
returns trigger
language plpgsql
security definer
set search_path = public, privado
as $$
declare
  l record;
begin
  perform privado.avisar_leitura(new.user_id, new.id, new.lido_marcado_em);
  -- Recolocado no feed: as releituras do volume também voltam.
  if tg_op = 'UPDATE' then
    if old.feed_oculto then
      for l in select criado_em from leituras where item_id = new.id and releitura and criado_em > now() - interval '90 days' loop
        perform privado.avisar_leitura(new.user_id, new.id, l.criado_em);
      end loop;
    end if;
  end if;
  return null;
end;
$$;

create or replace function privado.notificar_releitura()
returns trigger
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  perform privado.avisar_leitura(new.user_id, new.item_id, new.criado_em);
  return null;
end;
$$;

create or replace function privado.desnotificar_leitura()
returns trigger
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  perform privado.limpar_avisos_de_leitura(old.user_id);
  return null;
end;
$$;

create trigger trg_notificar_leitura_nova after insert on itens
  for each row when (new.estado = 'lido' and new.variante_de is null and not new.feed_oculto)
  execute function privado.notificar_leitura_item();

create trigger trg_notificar_leitura_mudou after update on itens
  for each row when (
    new.estado = 'lido' and new.variante_de is null and not new.feed_oculto
    and (old.lido_marcado_em is distinct from new.lido_marcado_em or old.feed_oculto)
  )
  execute function privado.notificar_leitura_item();

create trigger trg_desnotificar_leitura after update on itens
  for each row when (
    old.estado = 'lido'
    and (new.estado <> 'lido' or (new.feed_oculto and not old.feed_oculto) or (new.variante_de is not null and old.variante_de is null))
  )
  execute function privado.desnotificar_leitura();

create trigger trg_desnotificar_leitura_apagado after delete on itens
  for each row when (old.estado = 'lido')
  execute function privado.desnotificar_leitura();

create trigger trg_notificar_releitura after insert on leituras
  for each row when (new.releitura)
  execute function privado.notificar_releitura();

create trigger trg_desnotificar_releitura after delete on leituras
  for each row when (old.releitura)
  execute function privado.desnotificar_leitura();

-- ---------------------------------------------------------------------------------------------
-- Leitura: igual à 0034 e à 0035, com o tipo `leitura`.
-- ---------------------------------------------------------------------------------------------
create or replace function privado.notificacoes_visiveis(p_user uuid)
returns setof notificacoes
language sql
stable
security definer
set search_path = public, privado
as $$
  select n.*
    from notificacoes n
   where n.user_id = p_user
     and (
       n.tipo = 'amizade_pedido'
       or (n.tipo = 'amizade_aceita' and privado.sao_amigos(p_user, n.autor_id))
       or (n.tipo in ('curtida', 'comentario') and privado.sao_amigos(p_user, n.autor_id) and privado.feed_item_visivel(p_user, n.item_id))
       -- Vale enquanto sobrar ao menos uma leitura daquele dia que a pessoa enxerga.
       or (n.tipo = 'leitura' and privado.sao_amigos(p_user, n.autor_id) and exists (
             select 1 from privado.leituras_do_dia(n.autor_id, n.dia) c where privado.feed_item_visivel(p_user, c.item_id)))
     )
$$;

-- Mesma assinatura e colunas da 0035. No tipo `leitura`: `item_id` e a obra são do volume mais recente do dia e
-- `lote_qtd` é quantos volumes visíveis foram lidos (nulo quando é um só).
create or replace function notificacoes_listar(p_limite int default 50, p_antes timestamptz default null)
returns table (
  id uuid,
  tipo text,
  autor_apelido text,
  autor_nome text,
  item_id uuid,
  serie_nome text,
  titulo text,
  numero_volume numeric,
  criado_em timestamptz,
  lida boolean,
  lote_qtd int
)
language sql
stable
security definer
set search_path = public, privado
as $$
  select n.id,
         n.tipo,
         p.apelido,
         p.nome_exibicao,
         i.id,
         s.nome,
         i.titulo,
         i.numero_volume,
         n.criado_em,
         n.lida_em is not null,
         case when n.tipo = 'leitura' then case when lei.qtd > 1 then lei.qtd end else lt.qtd end
    from privado.notificacoes_visiveis(auth.uid()) n
    left join perfis p on p.user_id = n.autor_id
    left join lateral (
      select count(distinct c.item_id)::int as qtd,
             (array_agg(c.item_id order by c.quando desc, c.item_id))[1] as item_id
        from privado.leituras_do_dia(n.autor_id, n.dia) c
       where n.tipo = 'leitura' and privado.feed_item_visivel(auth.uid(), c.item_id)
    ) lei on true
    left join itens i on i.id = coalesce(n.item_id, lei.item_id)
    left join series s on s.id = i.serie_id
    left join lateral (
      -- Volumes visíveis do lote do item, se o lote tem 2+ obras (o mesmo critério do card no feed).
      select count(*)::int as qtd
        from itens x
       where n.tipo <> 'leitura'
         and i.feed_lote_id is not null
         and x.user_id = i.user_id
         and x.feed_lote_id = i.feed_lote_id
         and x.estado = 'lido'
         and x.variante_de is null
         and not x.feed_oculto
         and x.lido_marcado_em is not null
         and x.lido_marcado_em > now() - interval '90 days'
      having count(distinct coalesce(x.serie_id::text, x.id::text)) >= 2
    ) lt on true
   where auth.uid() is not null
     and (p_antes is null or n.criado_em < p_antes)
   order by n.criado_em desc, n.id
   limit least(greatest(coalesce(p_limite, 50), 1), 100)
$$;

-- ---------------------------------------------------------------------------------------------
-- Preferência do push (desligada por padrão)
-- ---------------------------------------------------------------------------------------------
alter table push_preferencias add column notif_push_leituras boolean not null default false;

-- Um quarto parâmetro opcional: o app antigo (três) continua chamando e não mexe na escolha de leituras.
drop function push_preferencias_definir(boolean, boolean, boolean);
create function push_preferencias_definir(p_curtidas boolean, p_comentarios boolean, p_amizades boolean, p_leituras boolean default null)
returns void
language plpgsql
security definer
set search_path = public, privado
as $$
begin
  if auth.uid() is null then
    raise exception 'nao_autenticado';
  end if;
  if p_curtidas is null or p_comentarios is null or p_amizades is null then
    raise exception 'valor_invalido';
  end if;
  insert into push_preferencias (user_id, notif_push_curtidas, notif_push_comentarios, notif_push_amizades, notif_push_leituras)
  values (auth.uid(), p_curtidas, p_comentarios, p_amizades, coalesce(p_leituras, false))
  on conflict (user_id) do update
    set notif_push_curtidas = excluded.notif_push_curtidas,
        notif_push_comentarios = excluded.notif_push_comentarios,
        notif_push_amizades = excluded.notif_push_amizades,
        notif_push_leituras = coalesce(p_leituras, push_preferencias.notif_push_leituras);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Permissões: nada vira público; tudo exige login.
-- ---------------------------------------------------------------------------------------------
revoke all on all functions in schema privado from public, anon, authenticated;

revoke all on function notificacoes_listar(int, timestamptz) from public, anon;
revoke all on function push_preferencias_definir(boolean, boolean, boolean, boolean) from public, anon;

grant execute on function notificacoes_listar(int, timestamptz) to authenticated;
grant execute on function push_preferencias_definir(boolean, boolean, boolean, boolean) to authenticated;

commit;
