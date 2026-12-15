-- =============================================================================================
-- 0043 — Foto na crítica (resenha): uma foto por volume, que vai para o feed junto com a nota e a crítica.
--
-- * `itens.critica_foto`: caminho no bucket privado `capas` (`<user_id>/<item_id>-resenha-<carimbo>.<ext>`). A pasta
--   precisa ser a do dono do item (check), então ninguém aponta o item para o arquivo de outra pessoa.
-- * Visibilidade: a mesma da crítica — amigo vê com `notas_criticas` no escopo e crítica não privada.
-- * `feed_listar`: igual à 0035, com `foto_item`, `foto_versao` e `foto_spoiler` NO FIM.
-- * `feed_foto_critica(item)`: caminho da foto se o post está visível para quem pede e a foto pode ser vista; senão
--   null (a rota `/feed/foto/<item>` responde 404).
-- =============================================================================================

alter table itens add column critica_foto text;
alter table itens add constraint itens_critica_foto_do_dono check (
  critica_foto is null
  or (char_length(critica_foto) <= 200
      and split_part(critica_foto, '/', 1) = user_id::text
      and critica_foto ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-resenha-[0-9]{10,16}\.(jpg|png|webp)$')
);

-- ---------------------------------------------------------------------------------------------
-- feed_listar
-- ---------------------------------------------------------------------------------------------
drop function feed_listar(int, timestamptz);
create function feed_listar(p_limite int default 30, p_antes timestamptz default null)
returns table (
  item_id uuid,
  dono_id uuid,
  apelido text,
  nome_exibicao text,
  avatar_url text,
  proprio boolean,
  serie_nome text,
  titulo text,
  numero_volume numeric,
  tipo tipo_obra,
  capa text,
  nota numeric,
  critica text,
  critica_spoiler boolean,
  lido_em date,
  marcado_em timestamptz,
  qtd int,
  curtidas int,
  curti boolean,
  comentarios int,
  releitura boolean,
  leitura_id uuid,
  -- 0031
  nota_media numeric,
  avaliados int,
  critica_grupo text,
  critica_grupo_spoiler boolean,
  critica_grupo_volume numeric,
  serie_nota numeric,
  serie_critica text,
  -- 0032
  capa_destaque text,
  capa_destaque_item uuid,
  -- 0035
  lote_id uuid,
  lote_itens jsonb,
  -- novas (0043): foto da crítica de um volume do post (o item dela, o nome do arquivo como versão e se é spoiler)
  foto_item uuid,
  foto_versao text,
  foto_spoiler boolean
)
language sql
stable
security definer
set search_path = public, privado
as $$
  with visiveis as (
    -- Primeira leitura: o item marcado como lido (0018). Lote vira um post por pessoa + série + dia.
    select i.id, i.user_id, i.serie_id, i.titulo, i.numero_volume, i.tipo, i.capa_url, i.nota, i.critica,
           i.critica_privada, i.critica_spoiler, i.lido_em, i.lido_marcado_em as ordem, i.melhor_da_serie, i.critica_foto,
           p.apelido, p.nome_exibicao, p.avatar_url, p.escopo_amigos,
           (i.lido_marcado_em at time zone 'America/Sao_Paulo')::date as dia,
           coalesce(i.serie_id::text, i.id::text) as grupo_base,
           i.feed_lote_id,
           false as releitura, null::uuid as leitura_id
      from itens i
      join perfis p on p.user_id = i.user_id
     where auth.uid() is not null
       and p.feed_ativo
       and i.estado = 'lido'
       and i.variante_de is null
       and i.lido_marcado_em is not null
       and i.lido_marcado_em > now() - interval '90 days'
       and not i.feed_oculto
       and (i.user_id = auth.uid() or privado.sao_amigos(auth.uid(), i.user_id))
    union all
    -- Releitura: um post por leitura (a data do post é o instante em que a leitura foi registrada).
    select i.id, i.user_id, i.serie_id, i.titulo, i.numero_volume, i.tipo, i.capa_url, i.nota, i.critica,
           i.critica_privada, i.critica_spoiler, l.lido_em, l.criado_em as ordem, i.melhor_da_serie, i.critica_foto,
           p.apelido, p.nome_exibicao, p.avatar_url, p.escopo_amigos,
           (l.criado_em at time zone 'America/Sao_Paulo')::date as dia,
           'r' || l.id::text as grupo_base,
           null::uuid as feed_lote_id,
           true as releitura, l.id as leitura_id
      from leituras l
      join itens i on i.id = l.item_id
      join perfis p on p.user_id = i.user_id
     where auth.uid() is not null
       and l.releitura
       and l.user_id = i.user_id
       and l.criado_em > now() - interval '90 days'
       and p.feed_ativo
       and i.estado = 'lido'
       and i.variante_de is null
       and not i.feed_oculto
       and (i.user_id = auth.uid() or privado.sao_amigos(auth.uid(), i.user_id))
  ),
  lotes as (
    -- Lote do "Li hoje" que vira card próprio: 2 ou mais obras diferentes (série, ou volume avulso) entre os volumes
    -- visíveis. Um lote de uma obra só (ou de 1 volume) segue como leitura normal: o card da série.
    select v.user_id, v.feed_lote_id
      from visiveis v
     where v.feed_lote_id is not null
     group by v.user_id, v.feed_lote_id
    having count(distinct v.grupo_base) >= 2
  ),
  com_visao as (
    -- Nota e crítica como o amigo pode vê-las (a mesma regra de `v_itens`).
    select v.*,
           (lo.feed_lote_id is not null) as em_lote,
           case when lo.feed_lote_id is not null then 'l' || v.feed_lote_id::text else v.grupo_base end as grupo,
           case when 'notas_criticas' = any (v.escopo_amigos) then v.nota end as v_nota,
           case when 'notas_criticas' = any (v.escopo_amigos) and not v.critica_privada then v.critica end as v_critica,
           -- Foto da crítica (0043): a mesma regra da crítica (escopo `notas_criticas`, crítica privada nunca).
           case when 'notas_criticas' = any (v.escopo_amigos) and not v.critica_privada then v.critica_foto end as v_foto,
           -- Marca de melhor da série como quem pede pode vê-la (a regra da vitrine, 0030): o dono vê a sua;
           -- o amigo precisa de `notas_criticas` + `lidos` no escopo.
           (v.melhor_da_serie
              and (v.user_id = auth.uid()
                   or ('notas_criticas' = any (v.escopo_amigos) and 'lidos' = any (v.escopo_amigos)))) as v_melhor
      from visiveis v
      left join lotes lo on lo.user_id = v.user_id and lo.feed_lote_id = v.feed_lote_id
  ),
  grupos as (
    select v.*,
           count(*) over w as qtd,
           row_number() over (w order by v.ordem desc, v.id) as rn,
           max(v.ordem) over w as marcado_em,
           round(avg(v.v_nota) over w, 2) as nota_media,
           count(v.v_nota) over w as avaliados,
           -- A crítica visível mais recente do grupo (e o volume dela).
           first_value(v.v_critica) over wc as critica_grupo,
           first_value(v.critica_spoiler) over wc as critica_grupo_spoiler,
           first_value(v.numero_volume) over wc as critica_grupo_volume,
           -- O melhor volume visível entre os do grupo (se houver, é a primeira linha desta ordem).
           first_value(v.v_melhor) over wm as tem_melhor,
           first_value(v.id) over wm as melhor_id,
           first_value(v.capa_url) over wm as melhor_capa,
           -- A foto de crítica visível mais recente do grupo, o item dela e o spoiler da crítica dela (0043).
           first_value(v.v_foto) over wf as foto_grupo,
           first_value(v.id) over wf as foto_grupo_item,
           first_value(v.critica_spoiler) over wf as foto_grupo_spoiler
      from com_visao v
    window w as (partition by v.user_id, v.grupo, v.dia),
           wc as (partition by v.user_id, v.grupo, v.dia
                  order by (v.v_critica is null), v.ordem desc, v.id
                  rows between unbounded preceding and unbounded following),
           wm as (partition by v.user_id, v.grupo, v.dia
                  order by (not v.v_melhor), v.ordem desc, v.id
                  rows between unbounded preceding and unbounded following),
           wf as (partition by v.user_id, v.grupo, v.dia
                  order by (v.v_foto is null), v.ordem desc, v.id
                  rows between unbounded preceding and unbounded following)
  )
  select g.id,
         g.user_id,
         g.apelido,
         g.nome_exibicao,
         g.avatar_url,
         g.user_id = auth.uid(),
         case when g.em_lote then null else s.nome end,
         g.titulo,
         g.numero_volume,
         g.tipo,
         case when g.capa_url like 'pub/%' then g.capa_url else regexp_replace(g.capa_url, '^.*/', '') end,
         g.v_nota,
         g.v_critica,
         (g.v_critica is not null and g.critica_spoiler),
         g.lido_em,
         g.marcado_em,
         g.qtd::int,
         (select count(*)::int from feed_curtidas c
           where c.item_id = g.id and privado.feed_autor_visivel(auth.uid(), g.user_id, c.user_id)),
         exists (select 1 from feed_curtidas c where c.item_id = g.id and c.user_id = auth.uid()),
         (select count(*)::int from feed_comentarios m
           where m.item_id = g.id and privado.feed_autor_visivel(auth.uid(), g.user_id, m.user_id)),
         g.releitura,
         g.leitura_id,
         g.nota_media,
         g.avaliados::int,
         g.critica_grupo,
         (g.critica_grupo is not null and g.critica_grupo_spoiler),
         case when g.critica_grupo is not null then g.critica_grupo_volume end,
         case when not g.em_lote and 'notas_criticas' = any (g.escopo_amigos) then s.nota end,
         case when not g.em_lote and 'notas_criticas' = any (g.escopo_amigos) and not s.critica_privada then s.critica end,
         case when g.qtd > 1 and g.tem_melhor and g.melhor_capa is not null
              then case when g.melhor_capa like 'pub/%' then g.melhor_capa else regexp_replace(g.melhor_capa, '^.*/', '') end
         end,
         case when g.qtd > 1 and g.tem_melhor and g.melhor_capa is not null then g.melhor_id end,
         case when g.em_lote then g.feed_lote_id end,
         case when g.em_lote then (
           -- Os volumes do card, com nota e crítica como quem pede pode vê-las (a mesma regra do card de um volume).
           select jsonb_agg(jsonb_build_object(
                    'item_id', x.id,
                    'serie_nome', xs.nome,
                    'titulo', x.titulo,
                    'numero_volume', x.numero_volume,
                    'capa', case when x.capa_url like 'pub/%' then x.capa_url else regexp_replace(x.capa_url, '^.*/', '') end,
                    'nota', x.v_nota,
                    'critica', x.v_critica,
                    'critica_spoiler', (x.v_critica is not null and x.critica_spoiler)
                  ) order by xs.nome nulls last, x.numero_volume nulls last, x.titulo, x.id)
             from com_visao x
             left join series xs on xs.id = x.serie_id
            where x.em_lote and x.user_id = g.user_id and x.feed_lote_id = g.feed_lote_id
         ) end,
         -- Card de lote não mostra foto (fica para depois); nos demais, a foto do grupo.
         case when not g.em_lote and g.foto_grupo is not null then g.foto_grupo_item end,
         case when not g.em_lote and g.foto_grupo is not null then regexp_replace(g.foto_grupo, '^.*/', '') end,
         case when not g.em_lote and g.foto_grupo is not null then coalesce(g.foto_grupo_spoiler, false) end
    from grupos g
    left join series s on s.id = g.serie_id
   where g.rn = 1
     and (p_antes is null or g.marcado_em < p_antes)
   order by g.marcado_em desc, g.id
   limit least(greatest(coalesce(p_limite, 30), 1), 100)
$$;

revoke all on function feed_listar(int, timestamptz) from public, anon;
grant execute on function feed_listar(int, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- feed_foto_critica
-- ---------------------------------------------------------------------------------------------
create or replace function feed_foto_critica(p_item uuid)
returns text
language sql
stable
security definer
set search_path = public, privado
as $$
  select i.critica_foto
    from itens i
    join perfis p on p.user_id = i.user_id
   where i.id = p_item
     and i.critica_foto is not null
     and privado.feed_item_visivel(auth.uid(), i.id)
     and 'notas_criticas' = any (p.escopo_amigos)
     and not i.critica_privada
$$;

revoke all on function feed_foto_critica(uuid) from public, anon;
grant execute on function feed_foto_critica(uuid) to authenticated;
