import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { chaveObra, chaveSerie } from '@/lib/texto'
import { calcularVolumesFaltantes, serieEstaCompleta, serieEstaLida } from '@/lib/volumes'
import { calcularProgressoDaSerie, progressoDeContagens } from '@/lib/progresso-serie'

/**
 * Roda as migrations num PostgreSQL em memória (PGlite) com stubs mínimos de `auth` e `storage`.
 * Valida a lógica das funções SQL — e a paridade de `series_com_resumo` com `volumes.ts`.
 * Depois de carregar tudo, os testes rodam como o papel `authenticated` (sem privilégio de superusuário),
 * então a RLS das migrations 0001/0006 vale de verdade — foi assim que se pegou o erro de item_tags no
 * mesmo comando que insere os itens. O que o PGlite não cobre: Storage e o PostgREST.
 */
const PASTA = path.resolve(__dirname, '../../../supabase/migrations')
const U = '11111111-1111-1111-1111-111111111111'
const OUTRO = '99999999-9999-9999-9999-999999999999'

let db: PGlite

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text);
    create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
    create role authenticated; create role anon;
  `)
  for (const f of ['0001_init', '0002_editora_vira_tag', '0003_busca_capa_serie', '0004_serie_tem_numeracao', '0005_remove_view_tags_efetivas', '0006_integridade_indices_e_limites', '0007_funcoes_transacionais_e_resumo', '0008_nota_meia_estrela_e_critica', '0009_nota_e_critica_da_serie', '0010_serie_lida_e_lido_em', '0011_catalogo_edicoes', '0012_capas_compartilhadas', '0013_compartilhamento', '0014_amigos_presentes_emprestimos', '0016_foto_de_perfil', '0017_capa_variante', '0018_feed_amigos', '0019_notas_entre_amigos', '0020_casar_obra_por_isbn_e_manual', '0021_escopo_amigos_notas_padrao', '0022_chave_obra_edicao_luxo', '0023_ranking_amigos', '0024_spoiler_na_critica', '0025_releitura_e_diario', '0026_favoritos_series', '0027_progresso_por_serie', '0028_listas_curadas', '0029_leituras_blindar_update', '0030_melhor_volume_da_serie', '0031_feed_desfazer_e_nota_do_grupo', '0032_feed_capa_do_melhor_volume', '0033_notificacoes', '0034_push_endpoint_e_aviso_de_ex_amigo', '0035_li_hoje_lote_no_feed', '0036_favoritos_com_volumes_avulsos', '0037_favoritos_no_link_publico', '0038_estado_a_caminho', '0039_a_caminho_por_compra', '0040_amigos_de_amigos', '0041_capa_variante_avulsa', '0042_mesma_obra_outras_edicoes', '0043_foto_na_critica', '0044_foto_no_lote_do_feed', '0045_notificacao_amigo_leu', '0046_reacoes', '0047_leitura_antiga_sem_post', '0048_foto_na_leitura_da_serie', '0049_ver_como_amigo', '0050_feed_visto']) {
    await db.exec(readFileSync(path.join(PASTA, `${f}.sql`), 'utf8'))
  }
  await db.exec(`
    insert into auth.users values ('${U}'), ('${OUTRO}');
    grant usage on schema public, auth to authenticated;
    grant all on all tables in schema public to authenticated;
    -- O grant em bloco acima devolveria o UPDATE da tabela inteira; reaplica o privilégio de coluna da 0029.
    revoke update on leituras from authenticated;
    grant update (lido_em) on leituras to authenticated;
    grant execute on all functions in schema public to authenticated;
    grant execute on function auth.uid() to authenticated;
    select set_config('app.uid','${U}',false);
    set role authenticated;
  `)
}, 60_000)

const rnd = (n: number) => Math.floor(Math.random() * n)
const ESTADOS = ['desejo', 'comprado', 'lido'] as const

describe('series_com_resumo', () => {
  it('dá o mesmo resultado que calcularVolumesFaltantes/serieEstaCompleta', async () => {
    const divergentes: unknown[] = []
    for (let k = 0; k < 150; k++) {
      const total = [null, null, 0, 1, 3, 5, 8, 12][rnd(8)]
      const numerada = Math.random() < 0.5
      const { rows } = await db.query<{ id: string }>(
        `insert into series(user_id,nome,tipo,total_volumes,tem_numeracao) values ($1,$2,'hq',$3,$4) returning id`,
        [U, `Paridade ${k}`, total, numerada]
      )
      const volumes = Array.from({ length: rnd(9) }, () => ({
        numero_volume: [null, 1, 2, 3, 4, 5, 6, 7, 9, 12, 1.5, 2.5, 20][rnd(13)],
        estado: ESTADOS[rnd(3)],
      }))
      for (const v of volumes) {
        await db.query(`insert into itens(user_id,serie_id,titulo,numero_volume,estado) values ($1,$2,'t',$3,$4)`, [U, rows[0].id, v.numero_volume, v.estado])
      }
      const { rows: r } = await db.query<{ faltantes: number[]; completa: boolean; lida: boolean }>(
        `select faltantes, completa, lida from series_com_resumo(null) where id = $1`,
        [rows[0].id]
      )
      const faltantes = calcularVolumesFaltantes(volumes, total)
      const completa = serieEstaCompleta({ totalVolumes: total, temNumeracao: numerada, volumes })
      const lida = serieEstaLida(volumes)
      if (JSON.stringify(r[0].faltantes) !== JSON.stringify(faltantes) || r[0].completa !== completa || r[0].lida !== lida) {
        divergentes.push({ total, numerada, volumes, sql: r[0], ts: { faltantes, completa, lida } })
      }
    }
    expect(divergentes).toEqual([])
  }, 60_000)

  it('filtra pelo padrão ILIKE', async () => {
    const { rows } = await db.query<{ nome: string }>(`select nome from series_com_resumo('%Paridade 14%')`)
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.every((r) => r.nome.includes('Paridade 14'))).toBe(true)
  })
})

describe('series_com_resumo: progresso (0027)', () => {
  it('tenho/lidos/maximo_conhecido batem com calcularProgressoDaSerie (variante, número repetido, sem número)', async () => {
    const divergentes: unknown[] = []
    for (let k = 0; k < 150; k++) {
      const total = [null, null, 0, 3, 8, 12][rnd(6)]
      const { rows } = await db.query<{ id: string }>(
        `insert into series(user_id,nome,tipo,total_volumes,tem_numeracao) values ($1,$2,'hq',$3,false) returning id`,
        [U, `Progresso ${k}`, total]
      )
      const volumes: { numero_volume: number | null; estado: (typeof ESTADOS)[number]; variante_de: string | null }[] = []
      for (let j = 0; j < rnd(10); j++) {
        const numero_volume = [null, 1, 2, 3, 3, 4, 5, 7, 1.5, 0, 20][rnd(11)]
        const estado = ESTADOS[rnd(3)]
        const ehVariante = volumes.length > 0 && Math.random() < 0.25
        const principal = volumes.find((x) => x.variante_de === null)
        const { rows: ins } = await db.query<{ id: string }>(
          `insert into itens(user_id,serie_id,titulo,numero_volume,estado,variante_de) values ($1,$2,'t',$3,$4,$5) returning id`,
          [U, rows[0].id, numero_volume, estado, null]
        )
        if (ehVariante && principal) {
          // variante aponta para um volume que já existe na série (o gatilho exige o mesmo dono).
          const { rows: alvo } = await db.query<{ id: string }>(`select id from itens where serie_id = $1 and variante_de is null and id <> $2 limit 1`, [rows[0].id, ins[0].id])
          if (alvo[0]) {
            await db.query(`update itens set variante_de = $1 where id = $2`, [alvo[0].id, ins[0].id])
            volumes.push({ numero_volume, estado, variante_de: alvo[0].id })
            continue
          }
        }
        volumes.push({ numero_volume, estado, variante_de: null })
      }
      const { rows: r } = await db.query<{ tenho: number; lidos_n: number; maximo_conhecido: number | null }>(
        `select tenho, lidos_n, maximo_conhecido from series_com_resumo(null) where id = $1`,
        [rows[0].id]
      )
      const p = calcularProgressoDaSerie(volumes, total)
      const sql = progressoDeContagens({ tenho: r[0].tenho, lidos: r[0].lidos_n, totalDeclarado: total, maximoConhecido: r[0].maximo_conhecido })
      if (JSON.stringify(sql) !== JSON.stringify(p)) divergentes.push({ total, volumes, sql, ts: p })
    }
    expect(divergentes).toEqual([])
  }, 120_000)

  it('série sem volumes: tenho 0, lidos 0 e nenhum total inventado', async () => {
    const { rows: [s] } = await db.query<{ id: string }>(`insert into series(user_id,nome,tipo) values ($1,'Vazia R8','hq') returning id`, [U])
    const { rows: [r] } = await db.query<Record<string, unknown>>(`select tenho, lidos_n, maximo_conhecido from series_com_resumo(null) where id = $1`, [s.id])
    expect(r).toEqual({ tenho: 0, lidos_n: 0, maximo_conhecido: null })
  })
})

describe('funções transacionais', () => {
  it('item_salvar cria, edita, troca tags e recusa item inexistente', async () => {
    const { rows: [tag] } = await db.query<{ id: string }>(`insert into tags(user_id,nome,tipo) values ($1,'T1','outro') returning id`, [U])
    const dados = { titulo: 'X', tipo: 'hq', estado: 'comprado', prioridade: 2, numero_volume: 1.5, preco: 9.9, loja: '', data_aquisicao: '2026-10-24', nota: null, critica: null, serie_id: null, isbn: '' }
    const { rows: [criado] } = await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, $2::uuid[]) as id`, [JSON.stringify(dados), [tag.id]])
    const item = (await db.query<{ titulo: string; loja: string | null; tags: number }>(`select titulo, loja, (select count(*)::int from item_tags where item_id = itens.id) tags from itens where id = $1`, [criado.id])).rows[0]
    expect(item).toEqual({ titulo: 'X', loja: null, tags: 1 })

    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [criado.id, JSON.stringify({ ...dados, titulo: 'Y' })])
    const editado = (await db.query<{ titulo: string; tags: number }>(`select titulo, (select count(*)::int from item_tags where item_id = itens.id) tags from itens where id = $1`, [criado.id])).rows[0]
    expect(editado).toEqual({ titulo: 'Y', tags: 0 })

    await expect(db.query(`select item_salvar('33333333-3333-3333-3333-333333333333', $1::jsonb, '{}')`, [JSON.stringify(dados)])).rejects.toThrow('item_nao_encontrado')
  })

  it('item_salvar com tag inexistente desfaz tudo (nada de item pela metade)', async () => {
    const dados = { titulo: 'Atômico', tipo: 'hq', estado: 'desejo', prioridade: 0 }
    await expect(
      db.query(`select item_salvar(null, $1::jsonb, $2::uuid[])`, [JSON.stringify(dados), ['22222222-2222-2222-2222-222222222222']])
    ).rejects.toThrow()
    const { rows } = await db.query(`select 1 from itens where titulo = 'Atômico'`)
    expect(rows).toHaveLength(0)
  })

  it('tags_mesclar reaponta vínculos e apaga as de origem', async () => {
    const mk = async (nome: string) => (await db.query<{ id: string }>(`insert into tags(user_id,nome,tipo) values ($1,$2,'outro') returning id`, [U, nome])).rows[0].id
    const [a, b] = [await mk('MA'), await mk('MB')]
    const { rows: [i] } = await db.query<{ id: string }>(`insert into itens(user_id,titulo) values ($1,'m') returning id`, [U])
    await db.query(`insert into item_tags values ($1,$2)`, [i.id, a])
    await db.query(`select tags_mesclar($1::uuid[], $2)`, [[a], b])
    expect((await db.query(`select 1 from tags where id = $1`, [a])).rows).toHaveLength(0)
    expect((await db.query(`select 1 from item_tags where item_id = $1 and tag_id = $2`, [i.id, b])).rows).toHaveLength(1)
  })

  it('volumes_criar_em_lote: série numerada recusa repetido sem criar nada; sem numeração pula', async () => {
    const { rows: [num] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"Num","tipo":"hq","tem_numeracao":true}', '{}') s`)
    await db.query(`select volumes_criar_em_lote($1, '{1,2,3}', '{"estado":"comprado"}', '{}')`, [num.s])
    await expect(db.query(`select volumes_criar_em_lote($1, '{3,4}', '{"estado":"comprado"}', '{}')`, [num.s])).rejects.toThrow('volumes_repetidos:3')
    expect((await db.query(`select 1 from itens where serie_id = $1 and numero_volume = 4`, [num.s])).rows).toHaveLength(0)

    const { rows: [sem] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"Sem","tipo":"hq","tem_numeracao":false}', '{}') s`)
    await db.query(`select volumes_criar_em_lote($1, '{1}', '{"estado":"comprado"}', '{}')`, [sem.s])
    const { rows: [r] } = await db.query<{ r: { criados: unknown[]; ignorados: number[] } }>(`select volumes_criar_em_lote($1, '{1,2}', '{"estado":"comprado"}', '{}') r`, [sem.s])
    expect(r.r.criados).toHaveLength(1)
    expect(r.r.ignorados).toEqual([1])
  })

  it('volumes_criar_em_lote com tags funciona sob RLS (itens e item_tags em comandos separados)', async () => {
    const { rows: [t] } = await db.query<{ id: string }>(`insert into tags(user_id,nome,tipo) values ($1,'VT','outro') returning id`, [U])
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"ComTags","tipo":"hq","tem_numeracao":true}', '{}') s`)
    await db.query(`select volumes_criar_em_lote($1, '{1,2}', '{"estado":"comprado"}', $2::uuid[])`, [s.s, [t.id]])
    const { rows } = await db.query(`select 1 from item_tags it join itens i on i.id = it.item_id where i.serie_id = $1`, [s.s])
    expect(rows).toHaveLength(2)
  })

  it('outro usuário não usa as funções com dados alheios (RLS)', async () => {
    const { rows: [serie] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"Minha","tipo":"hq"}', '{}') s`)
    const { rows: [tag] } = await db.query<{ id: string }>(`insert into tags(user_id,nome,tipo) values ($1,'Minha tag','outro') returning id`, [U])
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    try {
      await expect(db.query(`select serie_salvar($1, '{"nome":"HACK","tipo":"hq"}', '{}')`, [serie.s])).rejects.toThrow('serie_nao_encontrada')
      await expect(db.query(`select volumes_criar_em_lote($1, '{9}', '{"estado":"comprado"}', '{}')`, [serie.s])).rejects.toThrow('serie_nao_encontrada')
      await expect(db.query(`select item_salvar(null, $1::jsonb, '{}')`, [JSON.stringify({ titulo: 'x', tipo: 'hq', estado: 'desejo', serie_id: serie.s })])).rejects.toThrow()
      await expect(db.query(`select tags_mesclar($1::uuid[], $2)`, [[tag.id], tag.id])).rejects.toThrow('tag_nao_encontrada')
      expect((await db.query(`select 1 from series_com_resumo(null)`)).rows).toHaveLength(0)
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  })
})

describe('nota e crítica (migration 0008)', () => {
  const dados = (extra: object) => JSON.stringify({ titulo: 'N', tipo: 'hq', estado: 'lido', prioridade: 0, ...extra })

  it('item_salvar grava nota de meia estrela e a crítica', async () => {
    const { rows: [{ id }] } = await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados({ nota: 4.5, critica: 'Ótimo' })])
    const { rows: [i] } = await db.query<{ nota: string; critica: string }>(`select nota, critica from itens where id = $1`, [id])
    expect(Number(i.nota)).toBe(4.5)
    expect(i.critica).toBe('Ótimo')
  })

  it('recusa nota fora de 0,5–5 ou que não seja de meia em meia estrela', async () => {
    for (const nota of [4.3, 5.5, 0, -1]) {
      await expect(db.query(`select item_salvar(null, $1::jsonb, '{}')`, [dados({ nota })])).rejects.toThrow()
    }
    for (const nota of [0.5, 1, 2.5, 5]) {
      await expect(db.query(`select item_salvar(null, $1::jsonb, '{}')`, [dados({ nota })])).resolves.toBeDefined()
    }
  })

  it('avaliação da série: própria, replicada só nos lidos da série, ou média (nota nula)', async () => {
    const mk = async (nome: string) =>
      (await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true })])).rows[0].s
    const serie = await mk('Avaliada')
    const outra = await mk('Outra')
    const item = async (serie_id: string, n: number, estado: string, nota: number | null = null) =>
      (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados({ serie_id, numero_volume: n, estado, nota })])).rows[0].id
    const lido1 = await item(serie, 1, 'lido', 2)
    const lido2 = await item(serie, 2, 'lido')
    const comprado = await item(serie, 3, 'comprado')
    const deOutra = await item(outra, 1, 'lido', 1)
    const notaItem = async (id: string) => Number((await db.query<{ nota: string | null }>(`select nota from itens where id = $1`, [id])).rows[0].nota)
    const notaSerie = async (id: string) => (await db.query<{ nota: string | null; critica: string | null }>(`select nota, critica from series where id = $1`, [id])).rows[0]

    // Modo "serie": só a série muda, volumes intocados.
    await db.query(`update series set nota = 4.5, critica = 'ótima' where id = $1`, [serie])
    expect(await notaSerie(serie)).toEqual({ nota: '4.5', critica: 'ótima' })
    expect(await notaItem(lido1)).toBe(2)

    // Modo "serie_e_volumes": mesmo filtro da action — só os lidos da própria série.
    const { rows } = await db.query<{ id: string }>(`update itens set nota = 4.5, critica = 'ótima' where serie_id = $1 and estado = 'lido' returning id`, [serie])
    expect(rows.map((r) => r.id).sort()).toEqual([lido1, lido2].sort())
    expect(await notaItem(lido2)).toBe(4.5)
    expect((await db.query<{ nota: string | null }>(`select nota from itens where id = $1`, [comprado])).rows[0].nota).toBeNull()
    expect(await notaItem(deOutra)).toBe(1)

    // Modo "media": nota própria vai a null; a crítica fica.
    await db.query(`update series set nota = null where id = $1`, [serie])
    expect(await notaSerie(serie)).toEqual({ nota: null, critica: 'ótima' })

    // Nota inválida da série é rejeitada pelo banco.
    await expect(db.query(`update series set nota = 4.3 where id = $1`, [serie])).rejects.toThrow()
    await expect(db.query(`update series set nota = 6 where id = $1`, [serie])).rejects.toThrow()
  })

  it('marcar como lido só vale para itens comprados', async () => {
    const mk = async (estado: string) =>
      (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados({ estado })])).rows[0].id
    const comprado = await mk('comprado')
    const desejo = await mk('desejo')
    const { rows } = await db.query(`update itens set estado = 'lido', nota = 4, critica = 'ok' where id = any($1::uuid[]) and estado = 'comprado' returning id`, [[comprado, desejo]])
    expect(rows).toHaveLength(1)
    expect((await db.query<{ estado: string }>(`select estado from itens where id = $1`, [desejo])).rows[0].estado).toBe('desejo')
  })
})

describe('serie_marcar_lida (migration 0010)', () => {
  const dados = (extra: object) => JSON.stringify({ titulo: 'V', tipo: 'hq', prioridade: 0, ...extra })
  const mkSerie = async (nome: string) =>
    (await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true })])).rows[0].s
  const mkItem = async (serie_id: string, n: number, estado: string, nota: number | null = null, critica: string | null = null) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados({ serie_id, numero_volume: n, estado, nota, critica })])).rows[0].id
  const estadoDe = async (id: string) =>
    (await db.query<{ estado: string; nota: string | null; critica: string | null; lido_em: string | null }>(`select estado, nota, critica, lido_em::text from itens where id = $1`, [id])).rows[0]
  const marcar = async (serie: string, nota: number | null, critica: string | null, modo: string, marcar = true) =>
    (await db.query<{ r: { marcados: number; avaliados: number; criticas: number; desejos_ignorados: number; snapshot: unknown } }>(
      `select serie_marcar_lida($1, $2, $3, $4, $5) r`, [serie, nota, critica, modo, marcar])).rows[0].r

  it('só comprado vira lido; desejo fica de fora e é contado', async () => {
    const s = await mkSerie('Lida 1')
    const c1 = await mkItem(s, 1, 'comprado')
    const c2 = await mkItem(s, 2, 'comprado')
    const l3 = await mkItem(s, 3, 'lido')
    const d4 = await mkItem(s, 4, 'desejo')
    const r = await marcar(s, null, null, 'serie')
    expect(r.marcados).toBe(2)
    expect(r.desejos_ignorados).toBe(1)
    expect((await estadoDe(c1)).estado).toBe('lido')
    expect((await estadoDe(c2)).lido_em).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect((await estadoDe(l3)).estado).toBe('lido')
    expect((await estadoDe(d4)).estado).toBe('desejo')
  })

  it("modo 'serie': nota só na série, volumes sem nota nova; crítica só nos volumes sem crítica", async () => {
    const s = await mkSerie('Lida 2')
    const a = await mkItem(s, 1, 'comprado')
    const b = await mkItem(s, 2, 'lido', 2, 'minha crítica')
    const r = await marcar(s, 4.5, 'da série', 'serie')
    expect(r.avaliados).toBe(0)
    expect(r.criticas).toBe(1)
    expect(Number((await estadoDe(b)).nota)).toBe(2)
    expect((await estadoDe(b)).critica).toBe('minha crítica')
    expect((await estadoDe(a)).nota).toBeNull()
    expect((await estadoDe(a)).critica).toBe('da série')
    const { rows: [ser] } = await db.query<{ nota: string; critica: string }>(`select nota, critica from series where id = $1`, [s])
    expect(ser).toEqual({ nota: '4.5', critica: 'da série' })
  })

  it("modo 'serie_e_sem_nota' não toca volume já avaliado", async () => {
    const s = await mkSerie('Lida 3')
    const sem = await mkItem(s, 1, 'comprado')
    const com = await mkItem(s, 2, 'lido', 1.5)
    const r = await marcar(s, 5, null, 'serie_e_sem_nota')
    expect(r.avaliados).toBe(1)
    expect(Number((await estadoDe(sem)).nota)).toBe(5)
    expect(Number((await estadoDe(com)).nota)).toBe(1.5)
  })

  it("modo 'serie_e_todos' substitui as notas, mas nunca a crítica do volume", async () => {
    const s = await mkSerie('Lida 4')
    const a = await mkItem(s, 1, 'lido', 1, 'crítica antiga')
    const b = await mkItem(s, 2, 'comprado')
    const r = await marcar(s, 3.5, 'nova', 'serie_e_todos')
    expect(r.avaliados).toBe(2)
    expect(Number((await estadoDe(a)).nota)).toBe(3.5)
    expect((await estadoDe(a)).critica).toBe('crítica antiga')
    expect((await estadoDe(b)).critica).toBe('nova')
  })

  it('desfazer restaura estado, nota, crítica, lido_em e a avaliação da série', async () => {
    const s = await mkSerie('Lida 5')
    await db.query(`update series set nota = 2, critica = 'antes' where id = $1`, [s])
    const a = await mkItem(s, 1, 'comprado')
    const b = await mkItem(s, 2, 'lido', 4, null)
    const antesB = await estadoDe(b)
    const r = await marcar(s, 5, 'depois', 'serie_e_todos')
    expect((await estadoDe(a)).estado).toBe('lido')
    const { rows: [{ n }] } = await db.query<{ n: number }>(`select serie_desfazer_marcacao($1, $2::jsonb) n`, [s, JSON.stringify(r.snapshot)])
    expect(n).toBe(2)
    expect(await estadoDe(a)).toEqual({ estado: 'comprado', nota: null, critica: null, lido_em: null })
    expect(await estadoDe(b)).toEqual(antesB)
    const { rows: [ser] } = await db.query<{ nota: string; critica: string }>(`select nota, critica from series where id = $1`, [s])
    expect(ser).toEqual({ nota: '2.0', critica: 'antes' })
  })

  it('sem nada a marcar, recusa; só avaliar (p_marcar_lidos=false) não mexe em comprado', async () => {
    const s = await mkSerie('Lida 6')
    const c = await mkItem(s, 1, 'comprado')
    const l = await mkItem(s, 2, 'lido')
    await expect(marcar(await mkSerie('Vazia'), null, null, 'serie')).rejects.toThrow('nada_a_marcar')
    await marcar(s, 3, null, 'serie_e_sem_nota', false)
    expect((await estadoDe(c)).estado).toBe('comprado')
    expect((await estadoDe(c)).nota).toBeNull()
    expect(Number((await estadoDe(l)).nota)).toBe(3)
  })

  it('modo inválido e série alheia são recusados; falha desfaz tudo', async () => {
    const s = await mkSerie('Lida 7')
    const c = await mkItem(s, 1, 'comprado')
    await expect(marcar(s, null, null, 'xyz')).rejects.toThrow('modo_invalido')
    await expect(marcar(s, 4.3, null, 'serie')).rejects.toThrow()
    expect((await estadoDe(c)).estado).toBe('comprado')
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    try {
      await expect(marcar(s, null, null, 'serie')).rejects.toThrow('serie_nao_encontrada')
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  })
})

describe('lido_em (migration 0010)', () => {
  const dados = (extra: object) => JSON.stringify({ titulo: 'L', tipo: 'hq', prioridade: 0, ...extra })
  const lidoEm = async (id: string) => (await db.query<{ l: string | null }>(`select lido_em::text l from itens where id = $1`, [id])).rows[0].l

  it('grava a data de hoje ao virar lido, preserva a editada e limpa ao voltar para comprado', async () => {
    const { rows: [{ id }] } = await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [dados({ estado: 'comprado' })])
    expect(await lidoEm(id)).toBeNull()

    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [id, dados({ estado: 'lido' })])
    expect(await lidoEm(id)).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [id, dados({ estado: 'lido', lido_em: '2026-01-15' })])
    expect(await lidoEm(id)).toBe('2026-01-15')

    await db.query(`update itens set estado = 'lido' where id = $1`, [id])
    expect(await lidoEm(id)).toBe('2026-01-15')

    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [id, dados({ estado: 'comprado', lido_em: '2026-01-15' })])
    expect(await lidoEm(id)).toBeNull()
  })

  it('update em lote (marcarLidoEmLote) preenche lido_em', async () => {
    const { rows: [{ id }] } = await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [dados({ estado: 'comprado' })])
    await db.query(`update itens set estado = 'lido' where id = $1 and estado = 'comprado'`, [id])
    expect(await lidoEm(id)).not.toBeNull()
  })
})

describe('catálogo de edições (migration 0011)', () => {
  const ed = (extra: object = {}) => JSON.stringify({ isbn13: '9788545702870', chave_normalizada: 'hellboy|1|hq|mythos', titulo: 'Hellboy', origem: 'google_books', autores: ['Mike Mignola'], ...extra })
  const registrar = async (dados: string) => (await db.query<{ id: string }>(`select edicao_registrar($1::jsonb) id`, [dados])).rows[0].id
  const linha = async (id: string) => (await db.query<Record<string, unknown>>(`select * from edicoes where id = $1`, [id])).rows[0]

  it('isbn13_valido confere prefixo e dígito verificador', async () => {
    const r = async (v: string) => (await db.query<{ ok: boolean }>(`select isbn13_valido($1) ok`, [v])).rows[0].ok
    expect(await r('9788545702870')).toBe(true)
    expect(await r('9788545702871')).toBe(false)
    expect(await r('1234567890123')).toBe(false)
    expect(await r('978854570287')).toBe(false)
  })

  it('usuário lê o catálogo mas não escreve direto', async () => {
    const id = await registrar(ed())
    expect((await db.query(`select 1 from edicoes where id = $1`, [id])).rows).toHaveLength(1)
    await expect(db.query(`insert into edicoes(chave_normalizada,titulo,origem) values ('x','x','usuario')`)).rejects.toThrow()
    await db.query(`update edicoes set titulo = 'HACK' where id = $1`, [id])
    expect((await linha(id)).titulo).toBe('Hellboy')
    await db.query(`delete from edicoes where id = $1`, [id])
    expect((await db.query(`select 1 from edicoes where id = $1`, [id])).rows).toHaveLength(1)
  })

  it('isbn13 é único: registrar de novo devolve a mesma edição', async () => {
    const a = await registrar(ed({ isbn13: '9788545702863', chave_normalizada: 'unico' }))
    const b = await registrar(ed({ isbn13: '9788545702863', chave_normalizada: 'unico' }))
    expect(b).toBe(a)
  })

  it('dado de usuário não sobrescreve edição de API, mas preenche campos vazios', async () => {
    const id = await registrar(ed({ isbn13: '9788545701231', chave_normalizada: 'api1', titulo: 'Original', paginas: null }))
    await registrar(ed({ isbn13: '9788545701231', chave_normalizada: 'api1', titulo: 'Do usuário', origem: 'usuario', paginas: 96 }))
    const l = await linha(id)
    expect(l.titulo).toBe('Original')
    expect(l.origem).toBe('google_books')
    expect(l.paginas).toBe(96)
  })

  it('dado de API substitui uma edição que veio de usuário', async () => {
    const id = await registrar(ed({ isbn13: '9788545709336', chave_normalizada: 'u1', titulo: 'Rascunho', origem: 'usuario' }))
    await registrar(ed({ isbn13: '9788545709336', chave_normalizada: 'u1', titulo: 'Oficial', origem: 'brasilapi' }))
    const l = await linha(id)
    expect(l.titulo).toBe('Oficial')
    expect(l.origem).toBe('brasilapi')
  })

  it('edição sem ISBN é única por chave', async () => {
    const a = await registrar(ed({ isbn13: null, chave_normalizada: 'sem-isbn|1', origem: 'usuario' }))
    const b = await registrar(ed({ isbn13: null, chave_normalizada: 'sem-isbn|1', origem: 'usuario' }))
    expect(b).toBe(a)
  })

  it('recusa ISBN inválido, origem inválida e título vazio', async () => {
    await expect(registrar(ed({ isbn13: '9788545702871' }))).rejects.toThrow('isbn_invalido')
    await expect(registrar(ed({ origem: 'hacker' }))).rejects.toThrow('edicao_invalida')
    await expect(registrar(ed({ titulo: '  ' }))).rejects.toThrow('edicao_invalida')
    await expect(registrar(ed({ isbn13: '9788545709336', capa_url_externa: 'http://x.com/a.jpg' }))).rejects.toThrow()
  })

  it('apelidos de editora estão semeados e são só de leitura', async () => {
    const { rows } = await db.query<{ editora: string }>(`select editora from editora_apelidos where apelido = 'panini comics'`)
    expect(rows[0].editora).toBe('Panini')
    const { rows: todas } = await db.query<{ editora: string }>(`select distinct editora from editora_apelidos order by 1`)
    expect(todas.map((r) => r.editora)).toEqual(['Conrad', 'Devir', 'JBC', 'Mythos', 'NewPOP', 'Panini', 'Pipoca & Nanquim'])
    await expect(db.query(`insert into editora_apelidos values ('x','X')`)).rejects.toThrow()
  })

  it('itens_por_isbn acha o item ignorando hífens e só do próprio usuário', async () => {
    await db.query(`insert into itens(user_id,titulo,isbn) values ($1,'Com hífen','978-85-457-0287-0')`, [U])
    const { rows } = await db.query<{ titulo: string }>(`select titulo from itens_por_isbn('{9788545702870}')`)
    expect(rows.map((r) => r.titulo)).toContain('Com hífen')
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    try {
      expect((await db.query(`select 1 from itens_por_isbn('{9788545702870}')`)).rows).toHaveLength(0)
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  })

  it('item aceita edicao_id e limite de consultas bloqueia depois do teto', async () => {
    const id = await registrar(ed({ isbn13: '9788545702870', chave_normalizada: 'lim' }))
    const { rows: [item] } = await db.query<{ ok: boolean }>(`select item_salvar(null, $1::jsonb, '{}') is not null as ok`, [JSON.stringify({ titulo: 'Com edição', tipo: 'hq', estado: 'desejo', edicao_id: id })])
    expect(item.ok).toBe(true)
    const { rows: [salvo] } = await db.query<{ id: string }>(`select id from itens where edicao_id = $1`, [id])
    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [salvo.id, JSON.stringify({ titulo: 'Editado', tipo: 'hq', estado: 'desejo' })])
    expect((await db.query(`select 1 from itens where id = $1 and edicao_id = $2`, [salvo.id, id])).rows).toHaveLength(1)
    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [salvo.id, JSON.stringify({ titulo: 'Editado', tipo: 'hq', estado: 'desejo', edicao_id: null })])
    expect((await db.query(`select 1 from itens where id = $1 and edicao_id is null`, [salvo.id])).rows).toHaveLength(1)
    await db.query(`delete from isbn_consultas`)
    for (let i = 0; i < 3; i++) {
      expect((await db.query<{ ok: boolean }>(`select isbn_consulta_registrar(3) ok`)).rows[0].ok).toBe(true)
    }
    expect((await db.query<{ ok: boolean }>(`select isbn_consulta_registrar(3) ok`)).rows[0].ok).toBe(false)
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    try {
      expect((await db.query<{ ok: boolean }>(`select isbn_consulta_registrar(3) ok`)).rows[0].ok).toBe(true)
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  })
})

describe('capas compartilhadas (migration 0012)', () => {
  const h = (c: string) => c.repeat(64)
  const comoOutro = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const mkItem = async (titulo = 'Capa') =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo, tipo: 'hq', estado: 'comprado' })])).rows[0].id
  const registrar = async (hash: string, opts: { isbn?: string | null; chave?: string; serie?: string | null; origem?: string; item?: string | null } = {}) =>
    (await db.query<{ id: string }>(
      `select capa_catalogo_registrar($1, $2, $3, $4, $5, $6, $7) id`,
      [opts.isbn ?? null, opts.chave ?? 'berserk|1|manga|panini', opts.serie === undefined ? 'berserk|manga' : opts.serie, `${hash}.jpg`, hash, opts.origem ?? 'api', opts.item ?? null]
    )).rows[0].id
  const buscar = async (isbn: string | null, chave: string | null, serie: string | null) =>
    (await db.query<{ id: string; nivel: string; usos: number }>(`select id, nivel, usos from capas_comunidade_buscar($1, $2, $3)`, [isbn, chave, serie])).rows

  it('buckets: capas continua privado e capas-publicas é público e limitado a imagens', async () => {
    await db.query(`reset role`) // o schema storage do stub não é acessível ao papel do app
    const { rows } = await db.query<{ id: string; public: boolean; file_size_limit: string | null; allowed_mime_types: string[] | null }>(`select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id`)
    await db.query(`set role authenticated`)
    expect(rows.find((r) => r.id === 'capas')?.public).toBe(false)
    const pub = rows.find((r) => r.id === 'capas-publicas')!
    expect(pub.public).toBe(true)
    expect(Number(pub.file_size_limit)).toBe(5242880)
    expect(pub.allowed_mime_types).toEqual(['image/jpeg', 'image/png', 'image/webp'])
  })

  it('perfis: cada um enxerga só o próprio e contribuir_capas nasce desligado', async () => {
    await db.query(`insert into perfis(user_id) values ($1)`, [U])
    expect((await db.query<{ c: boolean }>(`select contribuir_capas c from perfis where user_id = $1`, [U])).rows[0].c).toBe(false)
    await comoOutro(async () => {
      expect((await db.query(`select 1 from perfis`)).rows).toHaveLength(0)
      await expect(db.query(`insert into perfis(user_id) values ($1)`, [U])).rejects.toThrow()
    })
  })

  it('o cliente não lê nem escreve direto no catálogo de capas', async () => {
    await registrar(h('a'))
    expect((await db.query(`select 1 from capas_catalogo`)).rows).toHaveLength(0)
    await expect(db.query(`insert into capas_catalogo(chave_normalizada,caminho,hash_sha256,origem) values ('x','${h('b')}.jpg','${h('b')}','api')`)).rejects.toThrow()
    expect((await db.query(`select 1 from capas_denuncias`)).rows).toHaveLength(0)
  })

  it('registrar aplica no item, deduplica pelo hash e conta pessoas diferentes em usos', async () => {
    const item = await mkItem()
    const id1 = await registrar(h('c'), { item })
    const { rows: [it] } = await db.query<{ capa_url: string; capa_catalogo_id: string; capa_origem: string }>(`select capa_url, capa_catalogo_id, capa_origem from itens where id = $1`, [item])
    expect(it).toEqual({ capa_url: `pub/${h('c')}.jpg`, capa_catalogo_id: id1, capa_origem: 'api' })

    const outroItemMesmoUsuario = await mkItem('Outro')
    expect(await registrar(h('c'), { item: outroItemMesmoUsuario })).toBe(id1) // mesma imagem, mesma chave: não duplica
    expect((await buscar(null, 'berserk|1|manga|panini', null))[0].usos).toBe(1) // dois itens, uma pessoa

    await comoOutro(async () => {
      const itemOutro = (await db.query<{ id: string }>(`select item_salvar(null, '{"titulo":"x","tipo":"hq","estado":"comprado"}', '{}') id`)).rows[0].id
      expect(await registrar(h('c'), { item: itemOutro })).toBe(id1)
    })
    const [c] = await buscar(null, 'berserk|1|manga|panini', null)
    expect(c).toMatchObject({ id: id1, nivel: 'chave', usos: 2 })
  })

  it('usos acompanha o uso real: apagar o item não apaga a capa do catálogo', async () => {
    const item = await mkItem()
    const id = await registrar(h('d'), { chave: 'usos|1|hq|', item })
    expect((await buscar(null, 'usos|1|hq|', null))[0].usos).toBe(1)
    await db.query(`delete from itens where id = $1`, [item])
    const [c] = await buscar(null, 'usos|1|hq|', null)
    expect(c).toMatchObject({ id, usos: 0 })
  })

  it('foto só entra com opt-in; capa de API não depende dele', async () => {
    await expect(registrar(h('e'), { origem: 'foto', chave: 'foto|1|hq|' })).rejects.toThrow('contribuicao_nao_autorizada')
    await comoOutro(async () => {
      await db.query(`insert into perfis(user_id, contribuir_capas) values ($1, true)`, [OUTRO])
      await expect(registrar(h('e'), { origem: 'foto', chave: 'foto|1|hq|' })).resolves.toBeTruthy()
    })
    await db.query(`update perfis set contribuir_capas = true where user_id = $1`, [U])
    await expect(registrar(h('f'), { origem: 'foto', chave: 'foto|2|hq|' })).resolves.toBeTruthy()
    await db.query(`update perfis set contribuir_capas = false where user_id = $1`, [U])
    await expect(registrar(h('9'), { origem: 'api', chave: 'foto|3|hq|' })).resolves.toBeTruthy()
  })

  it('busca em ordem: isbn, depois chave, depois só o nome', async () => {
    await registrar(h('1'), { isbn: '9788545702870', chave: 'ordem|1|manga|jbc', serie: 'ordem|manga' })
    await registrar(h('2'), { chave: 'ordem|1|manga|jbc', serie: 'ordem|manga' })
    await registrar(h('3'), { chave: 'ordem|2|manga|jbc', serie: 'ordem|manga' })
    const r = await buscar('9788545702870', 'ordem|1|manga|jbc', 'ordem|manga')
    expect(r.map((x) => x.nivel)).toEqual(['isbn', 'chave', 'nome'])
    expect((await buscar(null, null, null))).toHaveLength(0)
    expect((await buscar('9791032305843', 'inexistente', 'inexistente'))).toHaveLength(0)
  })

  it('3 denúncias de pessoas diferentes escondem a capa; repetir a própria denúncia não conta', async () => {
    const id = await registrar(h('4'), { chave: 'denuncia|1|hq|' })
    expect((await db.query<{ r: boolean }>(`select capa_denunciar($1) r`, [id])).rows[0].r).toBe(false)
    expect((await db.query<{ r: boolean }>(`select capa_denunciar($1) r`, [id])).rows[0].r).toBe(false)
    await comoOutro(async () => {
      expect((await db.query<{ r: boolean }>(`select capa_denunciar($1) r`, [id])).rows[0].r).toBe(false)
    })
    expect((await buscar(null, 'denuncia|1|hq|', null))).toHaveLength(1)

    const terceiro = '77777777-7777-7777-7777-777777777777'
    await db.query(`reset role`)
    await db.query(`insert into auth.users values ('${terceiro}')`)
    await db.query(`set role authenticated`)
    await db.query(`select set_config('app.uid','${terceiro}',false)`)
    expect((await db.query<{ r: boolean }>(`select capa_denunciar($1) r`, [id])).rows[0].r).toBe(true)
    await db.query(`select set_config('app.uid','${U}',false)`)
    expect((await buscar(null, 'denuncia|1|hq|', null))).toHaveLength(0)
    // aplicar uma capa oculta é recusado
    await expect(db.query(`select capa_catalogo_aplicar($1, $2)`, [await mkItem('x'), id])).rejects.toThrow('capa_indisponivel')
  })

  it('aplicar capa da comunidade: só em item do próprio usuário', async () => {
    const id = await registrar(h('5'), { chave: 'aplicar|1|hq|' })
    const item = await mkItem('Meu')
    const { rows: [{ caminho }] } = await db.query<{ caminho: string }>(`select capa_catalogo_aplicar($1, $2) caminho`, [item, id])
    expect(caminho).toBe(`${h('5')}.jpg`)
    expect((await db.query(`select 1 from itens where id = $1 and capa_url = 'pub/${h('5')}.jpg' and capa_catalogo_id = $2`, [item, id])).rows).toHaveLength(1)
    await comoOutro(async () => {
      await expect(db.query(`select capa_catalogo_aplicar($1, $2)`, [item, id])).rejects.toThrow('item_nao_encontrado')
      await expect(registrar(h('6'), { item })).rejects.toThrow('item_nao_encontrado')
    })
  })

  it('valida entradas: origem, hash/caminho, ISBN', async () => {
    await expect(registrar(h('7'), { origem: 'hacker' })).rejects.toThrow('capa_invalida')
    await expect(db.query(`select capa_catalogo_registrar(null, 'k', null, 'nao-e-hash.jpg', 'x', 'api', null)`)).rejects.toThrow()
    await expect(registrar(h('8'), { isbn: '9788545702871' })).rejects.toThrow('isbn_invalido')
  })

  it('memória global da série: confirma, perde confirmações e só troca em zero', async () => {
    const reg = (prov: string, ref: string | null) => db.query(`select series_busca_global_registrar('berserk|manga', 'Berserk', $1, $2)`, [prov, ref])
    const estado = async () => (await db.query<{ provedor: string; ref: string | null; confirmacoes: number }>(`select provedor, ref, confirmacoes from series_busca_global where serie_chave = 'berserk|manga'`)).rows[0]
    await reg('mangadex', 'abc-123')
    await reg('mangadex', 'abc-123')
    expect(await estado()).toEqual({ provedor: 'mangadex', ref: 'abc-123', confirmacoes: 2 })
    await reg('anilist', '99')
    expect(await estado()).toEqual({ provedor: 'mangadex', ref: 'abc-123', confirmacoes: 1 })
    await reg('anilist', '99')
    expect(await estado()).toEqual({ provedor: 'anilist', ref: '99', confirmacoes: 1 })
    await expect(reg('mangadex', 'ref inválida!')).rejects.toThrow('busca_invalida')
    await expect(reg('outro', null)).rejects.toThrow('busca_invalida')
    await expect(db.query(`insert into series_busca_global(serie_chave, provedor) values ('x','mangadex')`)).rejects.toThrow()
    expect((await db.query(`select 1 from series_busca_global`)).rows.length).toBeGreaterThan(0)
  })
})

describe('compartilhamento por link (migration 0013)', () => {
  const TODOS = ['colecao', 'series', 'lidos', 'notas_criticas', 'ranking', 'desejos']
  const comoOutro = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const gerar = async (escopo: string[]) => (await db.query<{ t: string }>(`select compartilhamento_gerar($1::text[]) t`, [escopo])).rows[0].t
  const itens = async (token: string, secao: string, serie: string | null = null) =>
    (await db.query<Record<string, unknown>>(`select * from link_itens($1, $2, $3)`, [token, secao, serie])).rows
  const mkSerie = async (nome: string) => (await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true })])).rows[0].s
  const mkItem = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'T', tipo: 'hq', ...extra })])).rows[0].id

  it('o link só nasce com escopo válido; o token tem 64 hex e o cliente não escreve direto', async () => {
    await expect(gerar([])).rejects.toThrow('escopo_invalido')
    await expect(gerar(['tudo'])).rejects.toThrow('escopo_invalido')
    const token = await gerar(['colecao'])
    expect(token).toMatch(/^[0-9a-f]{64}$/)
    await expect(db.query(`insert into compartilhamentos(user_id, token, escopo) values ($1, 'token-escolhido-pelo-cliente-123456', '{colecao}')`, [U])).rejects.toThrow()
    // atualizar direto também não vale (sem policy de update): o escopo some só pela função
    await db.query(`update compartilhamentos set escopo = '{colecao,desejos}' where user_id = $1`, [U])
    expect((await db.query<{ escopo: string[] }>(`select escopo from compartilhamentos where token = $1`, [token])).rows[0].escopo).toEqual(['colecao'])
    await comoOutro(async () => {
      expect((await db.query(`select 1 from compartilhamentos`)).rows).toHaveLength(0) // cada um vê só o seu
    })
  })

  it('token inexistente, malformado ou revogado devolve vazio; gerar de novo invalida o antigo', async () => {
    const velho = await gerar(['colecao'])
    await mkItem({ estado: 'comprado', titulo: 'Visível' })
    expect((await itens(velho, 'colecao')).length).toBeGreaterThan(0)
    const novo = await gerar(['colecao'])
    expect(novo).not.toBe(velho)
    expect(await itens(velho, 'colecao')).toHaveLength(0)
    expect((await itens(novo, 'colecao')).length).toBeGreaterThan(0)
    expect((await db.query<{ r: unknown }>(`select link_resumo($1) r`, [velho])).rows[0].r).toBeNull()
    expect((await db.query<{ r: boolean }>(`select compartilhamento_revogar() r`)).rows[0].r).toBe(true)
    expect(await itens(novo, 'colecao')).toHaveLength(0)
    for (const ruim of ['', 'curto', "' or 1=1 --", 'x'.repeat(200)]) expect(await itens(ruim, 'colecao')).toHaveLength(0)
  })

  it('preço, loja, data de aquisição, observações e prioridade nunca saem — nem existem no tipo devolvido', async () => {
    const token = await gerar(TODOS)
    await mkItem({ estado: 'lido', nota: 4.5, critica: 'boa', preco: 99.9, loja: 'Loja Secreta', data_aquisicao: '2026-01-01', prioridade: 9, titulo: 'Segredos' })
    const cols = (await db.query<{ attname: string }>(`select attname from pg_attribute where attrelid = (select typrelid from pg_type where oid = 'vitrine_item'::regtype) and attnum > 0`)).rows.map((r) => r.attname)
    for (const proibida of ['preco', 'loja', 'data_aquisicao', 'observacoes', 'prioridade', 'user_id']) expect(cols).not.toContain(proibida)
    const colsSerie = (await db.query<{ attname: string }>(`select attname from pg_attribute where attrelid = (select typrelid from pg_type where oid = 'vitrine_serie'::regtype) and attnum > 0`)).rows.map((r) => r.attname)
    for (const proibida of ['observacoes', 'user_id', 'busca_termo']) expect(colsSerie).not.toContain(proibida)
    const linhas = await itens(token, 'colecao')
    const texto = JSON.stringify(linhas)
    expect(texto).not.toContain('Loja Secreta')
    expect(texto).not.toContain('99.9')
    expect(texto).not.toContain('2026-01-01')
    const resumo = JSON.stringify((await db.query<{ r: unknown }>(`select link_resumo($1) r`, [token])).rows[0].r)
    expect(resumo).not.toContain(U)
  })

  it('o escopo manda: sem "lidos" lido aparece como comprado; sem "notas_criticas" não há nota nem crítica', async () => {
    await mkItem({ estado: 'lido', nota: 5, critica: 'obra-prima', titulo: 'Escopo' })
    const soColecao = await gerar(['colecao'])
    const [l] = (await itens(soColecao, 'colecao')).filter((r) => r.titulo === 'Escopo')
    expect(l).toMatchObject({ estado: 'comprado', nota: null, critica: null, lido_em: null })
    expect(await itens(soColecao, 'lidos')).toHaveLength(0)
    expect(await itens(soColecao, 'ranking')).toHaveLength(0)
    expect(await itens(soColecao, 'desejos')).toHaveLength(0)

    await db.query(`select compartilhamento_escopo_atualizar('{colecao,lidos,notas_criticas,ranking}')`)
    const [m] = (await itens(soColecao, 'colecao')).filter((r) => r.titulo === 'Escopo')
    expect(m).toMatchObject({ estado: 'lido', critica: 'obra-prima' })
    expect(Number(m.nota)).toBe(5)
    expect((await itens(soColecao, 'ranking')).some((r) => r.titulo === 'Escopo')).toBe(true)
    expect((await itens(soColecao, 'lidos')).some((r) => r.titulo === 'Escopo')).toBe(true)
  })

  it('ranking mostra a nota mesmo sem "notas_criticas", mas nunca a crítica', async () => {
    await mkItem({ estado: 'lido', nota: 3, critica: 'segredo de ranking', titulo: 'Ranqueado' })
    const token = await gerar(['ranking'])
    const [r] = (await itens(token, 'ranking')).filter((x) => x.titulo === 'Ranqueado')
    expect(Number(r.nota)).toBe(3)
    expect(r.critica).toBeNull()
    expect(await itens(token, 'colecao')).toHaveLength(0)
  })

  it('crítica privada nunca sai, em nenhum escopo', async () => {
    await mkItem({ estado: 'lido', nota: 2, critica: 'só para mim', critica_privada: true, titulo: 'Privada' })
    await mkItem({ estado: 'lido', nota: 2, critica: 'pode mostrar', titulo: 'Pública' })
    const token = await gerar(TODOS)
    const todas = [...(await itens(token, 'colecao')), ...(await itens(token, 'lidos')), ...(await itens(token, 'ranking'))]
    expect(JSON.stringify(todas)).not.toContain('só para mim')
    expect(JSON.stringify(todas)).toContain('pode mostrar')
    // editar o item sem mandar a chave mantém a privacidade
    const { rows: [{ id }] } = await db.query<{ id: string }>(`select id from itens where titulo = 'Privada'`)
    await db.query(`select item_salvar($1, '{"titulo":"Privada","tipo":"hq","estado":"lido","critica":"só para mim","nota":2}', '{}')`, [id])
    expect(JSON.stringify(await itens(token, 'colecao'))).not.toContain('só para mim')
  })

  it('crítica da série: some quando privada, e a cópia para os volumes herda a privacidade', async () => {
    const s = await mkSerie('Série Privada')
    await db.query(`update series set critica_privada = true where id = $1`, [s])
    await mkItem({ serie_id: s, numero_volume: 1, estado: 'comprado', titulo: 'SP 1' })
    const token = await gerar(TODOS)
    await db.query(`select serie_marcar_lida($1, 4, 'crítica secreta da série', 'serie', true)`, [s])
    const todas = [...(await itens(token, 'colecao')), ...(await itens(token, 'serie', s))]
    expect(JSON.stringify(todas)).not.toContain('crítica secreta da série')
    const series = (await db.query<Record<string, unknown>>(`select * from link_series($1)`, [token])).rows
    expect(JSON.stringify(series)).not.toContain('crítica secreta da série')
    // desfazer continua funcionando com o novo campo
    const { rows: [{ r }] } = await db.query<{ r: { snapshot: unknown } }>(`select serie_marcar_lida($1, 5, 'outra', 'serie', true) r`, [s])
    expect(r.snapshot).toBeTruthy()
  })

  it('séries e série: só com escopo "series", só o que o dono possui, com contagens', async () => {
    const s = await mkSerie('Vitrine')
    await mkItem({ serie_id: s, numero_volume: 1, estado: 'lido', titulo: 'V1' })
    await mkItem({ serie_id: s, numero_volume: 2, estado: 'comprado', titulo: 'V2' })
    await mkItem({ serie_id: s, numero_volume: 3, estado: 'desejo', titulo: 'V3' })
    const so = await gerar(['series'])
    const lista = (await db.query<{ nome: string; possuidos: number; lidos: number | null }>(`select * from link_series($1)`, [so])).rows.filter((r) => r.nome === 'Vitrine')
    expect(lista).toEqual([expect.objectContaining({ possuidos: 2, lidos: null })])
    expect((await itens(so, 'serie', s)).map((r) => r.titulo)).toEqual(['V1', 'V2']) // desejo fora, ordenado por número
    const sem = await gerar(['colecao'])
    expect((await db.query(`select * from link_series($1)`, [sem])).rows).toHaveLength(0)
    expect(await itens(sem, 'serie', s)).toHaveLength(0)
    const com = await gerar(['series', 'lidos', 'desejos'])
    expect((await itens(com, 'serie', s)).map((r) => r.titulo)).toEqual(['V1', 'V2', 'V3'])
    expect((await db.query<{ lidos: number }>(`select * from link_series($1) where nome = 'Vitrine'`, [com])).rows[0].lidos).toBe(1)
  })

  it('capa privada só é liberada para item visível no escopo; arquivo fora do padrão nunca', async () => {
    const arquivo = '22222222-2222-4222-8222-222222222222-1700000000000.jpg'
    const id = await mkItem({ estado: 'desejo', titulo: 'Com capa' })
    await db.query(`update itens set capa_url = $2 where id = $1`, [id, `${U}/${arquivo}`])
    // a pasta (id do dono) não vaza na listagem: sai só o nome do arquivo; capa pública sai como pub/…
    const lista = await itens(await gerar(['desejos']), 'desejos')
    expect(JSON.stringify(lista)).not.toContain(U)
    expect(lista.find((r) => r.titulo === 'Com capa')?.capa).toBe(arquivo)
    const semDesejos = await gerar(['colecao'])
    const capa = async (t: string, a: string) => (await db.query<{ c: string | null }>(`select link_capa($1, $2) c`, [t, a])).rows[0].c
    expect(await capa(semDesejos, arquivo)).toBeNull() // desejo fora do escopo
    const comDesejos = await gerar(['desejos'])
    expect(await capa(comDesejos, arquivo)).toBe(`${U}/${arquivo}`)
    expect(await capa(comDesejos, '../' + arquivo)).toBeNull()
    expect(await capa(comDesejos, `${OUTRO}/${arquivo}`)).toBeNull()
    expect(await capa(comDesejos, '33333333-3333-4333-8333-333333333333.jpg')).toBeNull()
  })

  it('a camada interna (schema privado) não é alcançável pelo app', async () => {
    await expect(db.query(`select * from privado.v_itens('${U}', '{colecao}', 'colecao', null, null, 10, 0)`)).rejects.toThrow()
    await expect(db.query(`select privado.resolver_token('x')`)).rejects.toThrow()
  })

  it('migration: toda função pública nova revoga anon/public e só as link_* liberam visitante', () => {
    const sql = readFileSync(path.join(PASTA, '0013_compartilhamento.sql'), 'utf8')
    for (const nome of ['compartilhamento_gerar', 'compartilhamento_revogar', 'compartilhamento_escopo_atualizar']) {
      expect(sql).toMatch(new RegExp(`revoke all on function ${nome}\\([^)]*\\) from public, anon;`))
      expect(sql).not.toMatch(new RegExp(`grant execute on function ${nome}\\([^)]*\\) to[^;]*anon`))
    }
    for (const nome of ['link_resumo', 'link_itens', 'link_series', 'link_capa']) {
      expect(sql).toMatch(new RegExp(`grant execute on function ${nome}\\([^)]*\\) to anon, authenticated;`))
    }
  })
})

describe('amigos, presentes e empréstimos (migration 0014)', () => {
  const CAIO = '88888888-8888-8888-8888-888888888888'
  let preparado = false
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  /** O papel do app não apaga amizades (só as funções); a limpeza entre testes é como administrador. */
  async function limparAmizades() {
    await db.query(`reset role`)
    await db.query(`delete from amizades`)
    await db.query(`set role authenticated`)
  }
  async function preparar() {
    if (preparado) return
    preparado = true
    await db.query(`reset role`)
    await db.query(`insert into auth.users values ('${CAIO}') on conflict do nothing`)
    await db.query(`delete from perfis`)
    await db.query(`set role authenticated`)
    await db.query(`insert into perfis(user_id, apelido, nome_exibicao) values ($1, 'ana', 'Ana')`, [U])
    await como(OUTRO, () => db.query(`insert into perfis(user_id, apelido) values ($1, 'beto')`, [OUTRO]))
    await como(CAIO, () => db.query(`insert into perfis(user_id, apelido) values ($1, 'caio')`, [CAIO]))
  }
  const mkItem = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Item', tipo: 'hq', ...extra })])).rows[0].id
  const itensDe = async (apelido: string, secao: string) =>
    (await db.query<Record<string, unknown>>(`select * from amigo_itens($1, $2)`, [apelido, secao])).rows
  const solicitar = async (apelido: string) => (await db.query<{ id: string }>(`select amizade_solicitar($1) id`, [apelido])).rows[0].id
  /** Ana e Beto viram amigos (pedido de Beto, aceite de Ana). */
  async function amigosAnaBeto() {
    await limparAmizades()
    const id = await como(OUTRO, () => solicitar('ana'))
    await db.query(`select amizade_responder($1, true)`, [id])
    return id
  }

  it('o pedido só vale com aceite: pendente não dá acesso; aceitar libera; recusar apaga', async () => {
    await preparar()
    await mkItem({ estado: 'comprado', titulo: 'Da Ana' })
    await limparAmizades()
    const id = await como(OUTRO, () => solicitar('ana'))
    // pedido pendente: nem quem pediu nem a Ana liberam nada
    await como(OUTRO, async () => expect(await itensDe('ana', 'colecao')).toHaveLength(0))
    expect((await db.query<{ direcao: string }>(`select direcao from amigos_listar()`)).rows[0].direcao).toBe('recebida')
    await como(OUTRO, async () => expect((await db.query<{ direcao: string }>(`select direcao from amigos_listar()`)).rows[0].direcao).toBe('enviada'))
    // quem pediu não pode aceitar o próprio pedido
    await como(OUTRO, () => expect(db.query(`select amizade_responder($1, true)`, [id])).rejects.toThrow('amizade_nao_encontrada'))
    await db.query(`select amizade_responder($1, true)`, [id])
    await como(OUTRO, async () => expect((await itensDe('ana', 'colecao')).map((r) => r.titulo)).toContain('Da Ana'))
    // recusar apaga
    await db.query(`select amizade_desfazer($1)`, [id])
    const id2 = await como(OUTRO, () => solicitar('ana'))
    await db.query(`select amizade_responder($1, false)`, [id2])
    expect((await db.query(`select * from amigos_listar()`)).rows).toHaveLength(0)
  })

  it('terceiro e visitante sem amizade nunca leem; apelido inexistente e o próprio apelido são recusados', async () => {
    await preparar()
    await amigosAnaBeto()
    await como(CAIO, async () => {
      expect(await itensDe('ana', 'colecao')).toHaveLength(0)
      expect((await db.query<{ r: unknown }>(`select amigo_resumo('ana') r`)).rows[0].r).toBeNull()
      expect((await db.query(`select * from amigo_series('ana')`)).rows).toHaveLength(0)
      expect((await db.query<{ c: unknown }>(`select amigo_capa('ana', 'x.jpg') c`)).rows[0].c).toBeNull()
      await expect(solicitar('ninguem')).rejects.toThrow('apelido_nao_encontrado')
      await expect(solicitar('caio')).rejects.toThrow('amizade_propria')
    })
    await expect(solicitar('beto')).rejects.toThrow() // já amigos (e jamais duplica o par)
  })

  it('desfazer a amizade corta o acesso na hora (qualquer lado)', async () => {
    await preparar()
    const id = await amigosAnaBeto()
    await como(OUTRO, async () => expect(await itensDe('ana', 'colecao')).not.toHaveLength(0))
    await como(OUTRO, () => db.query(`select amizade_desfazer($1)`, [id]))
    await como(OUTRO, async () => expect(await itensDe('ana', 'colecao')).toHaveLength(0))
    await como(CAIO, () => expect(db.query(`select amizade_desfazer($1)`, [id])).rejects.toThrow('amizade_nao_encontrada'))
  })

  it('pedido cruzado vira amizade; sem apelido ninguém pede nem aceita', async () => {
    await preparar()
    await limparAmizades()
    await como(OUTRO, () => solicitar('ana'))
    await solicitar('beto') // a Ana pede de volta: aceita o pedido do Beto
    expect((await db.query<{ status: string }>(`select status from amigos_listar()`)).rows).toEqual([{ status: 'aceita' }])
    await limparAmizades()
    const SEM = '99999999-0000-0000-0000-000000000001'
    await db.query(`reset role`)
    await db.query(`insert into auth.users values ('${SEM}') on conflict do nothing`)
    await db.query(`set role authenticated`)
    await como(SEM, () => expect(solicitar('ana')).rejects.toThrow('perfil_sem_apelido'))
    await como(SEM, () => expect(db.query(`select convite_gerar()`)).rejects.toThrow('perfil_sem_apelido'))
  })

  it('convite por link: único, vale uma vez, não vale para o próprio autor e fecha o aceite dos dois lados', async () => {
    await preparar()
    await limparAmizades()
    const { rows: [{ c }] } = await db.query<{ c: string }>(`select convite_gerar() c`)
    expect(c).toMatch(/^[0-9a-f]{64}$/)
    await expect(db.query(`select convite_aceitar($1)`, [c])).rejects.toThrow('amizade_propria')
    expect(await como(OUTRO, async () => (await db.query<{ i: { apelido: string } | null }>(`select convite_inspecionar($1) i`, [c])).rows[0].i)).toEqual(expect.objectContaining({ apelido: 'ana' }))
    expect((await db.query<{ i: unknown }>(`select convite_inspecionar($1) i`, [c])).rows[0].i).toBeNull() // o autor não "inspeciona" o próprio
    expect(await como(OUTRO, async () => (await db.query<{ a: string }>(`select convite_aceitar($1) a`, [c])).rows[0].a)).toBe('ana')
    await como(OUTRO, async () => expect((await db.query<{ direcao: string }>(`select direcao from amigos_listar()`)).rows[0].direcao).toBe('amigo'))
    await como(CAIO, () => expect(db.query(`select convite_aceitar($1)`, [c])).rejects.toThrow('convite_invalido')) // já usado
    await como(CAIO, () => expect(db.query(`select convite_aceitar($1)`, ['0'.repeat(64)])).rejects.toThrow('convite_invalido'))
    // gerar outro invalida os não usados anteriores
    const { rows: [{ c: a }] } = await db.query<{ c: string }>(`select convite_gerar() c`)
    const { rows: [{ c: b }] } = await db.query<{ c: string }>(`select convite_gerar() c`)
    await como(CAIO, () => expect(db.query(`select convite_aceitar($1)`, [a])).rejects.toThrow('convite_invalido'))
    await como(CAIO, async () => expect((await db.query<{ a: string }>(`select convite_aceitar($1) a`, [b])).rows[0].a).toBe('ana'))
  })

  it('amigos veem o escopo de AMIGOS (separado do link) e nunca preço/loja/crítica privada', async () => {
    await preparar()
    await amigosAnaBeto()
    await db.query(`select amigos_escopo_atualizar('{colecao}')`)
    await mkItem({ estado: 'lido', nota: 5, critica: 'secreta', critica_privada: true, preco: 77, loja: 'LojaX', titulo: 'Escopo amigo' })
    await mkItem({ estado: 'desejo', titulo: 'Desejo amigo' })
    await como(OUTRO, async () => {
      const col = await itensDe('ana', 'colecao')
      const l = col.find((r) => r.titulo === 'Escopo amigo')!
      expect(l).toMatchObject({ estado: 'comprado', nota: null, critica: null })
      expect(JSON.stringify(col)).not.toMatch(/LojaX|secreta|"preco"|"loja"/)
      expect(await itensDe('ana', 'desejos')).toHaveLength(0)
      expect(await itensDe('ana', 'ranking')).toHaveLength(0)
    })
    await db.query(`select amigos_escopo_atualizar('{colecao,lidos,notas_criticas,ranking,desejos,series}')`)
    await como(OUTRO, async () => {
      expect((await itensDe('ana', 'desejos')).map((r) => r.titulo)).toContain('Desejo amigo')
      const col = await itensDe('ana', 'colecao')
      expect(col.find((r) => r.titulo === 'Escopo amigo')).toMatchObject({ estado: 'lido' })
      expect(JSON.stringify(col)).not.toMatch(/LojaX|secreta/) // crítica privada nunca, mesmo com notas_criticas
    })
    await expect(db.query(`select amigos_escopo_atualizar('{}')`)).rejects.toThrow('escopo_invalido')
  })

  it('presentes: o amigo reserva, o dono não vê, outros amigos veem "reservado" e a compra limpa', async () => {
    await preparar()
    await amigosAnaBeto()
    const id = await como(CAIO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [id])
    await db.query(`select amigos_escopo_atualizar('{colecao,desejos}')`)
    const desejo = await mkItem({ estado: 'desejo', titulo: 'Quero muito' })

    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [desejo]))
    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [desejo])) // idempotente para quem reservou
    await como(OUTRO, async () => {
      const [r] = await itensDe('ana', 'desejos')
      expect(r).toMatchObject({ reservado: true, reservado_por_mim: true })
    })
    await como(CAIO, async () => {
      const [r] = await itensDe('ana', 'desejos')
      expect(r).toMatchObject({ reservado: true, reservado_por_mim: false })
      await expect(db.query(`select presente_marcar($1)`, [desejo])).rejects.toThrow('presente_ja_reservado')
      await db.query(`select presente_desmarcar($1)`, [desejo]) // não apaga a reserva do outro
    })
    // o dono NUNCA vê: nem tabela, nem no item, nem na lista dele
    expect((await db.query(`select * from presentes`)).rows).toHaveLength(0)
    const proprio = (await db.query<Record<string, unknown>>(`select * from itens where id = $1`, [desejo])).rows[0]
    expect(Object.keys(proprio).some((k) => /presente|reserv/.test(k))).toBe(false)
    await expect(db.query(`select presente_marcar($1)`, [desejo])).rejects.toThrow('item_nao_encontrado') // dono não reserva o próprio
    // quem reservou desfaz
    await como(OUTRO, () => db.query(`select presente_desmarcar($1)`, [desejo]))
    await como(CAIO, async () => expect((await itensDe('ana', 'desejos'))[0]).toMatchObject({ reservado: false }))
    // a compra pelo dono apaga a reserva sem aviso
    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [desejo]))
    await db.query(`update itens set estado = 'comprado' where id = $1`, [desejo])
    await db.query(`update itens set estado = 'desejo' where id = $1`, [desejo])
    await como(CAIO, async () => expect((await itensDe('ana', 'desejos'))[0]).toMatchObject({ reservado: false }))
  })

  it('presentes: sem amizade, sem escopo "desejos" ou fora de desejo não reserva; desfazer a amizade apaga a reserva', async () => {
    await preparar()
    const id = await amigosAnaBeto()
    await db.query(`select amigos_escopo_atualizar('{colecao}')`)
    const desejo = await mkItem({ estado: 'desejo', titulo: 'Sem escopo' })
    const comprado = await mkItem({ estado: 'comprado', titulo: 'Já tenho' })
    await como(OUTRO, async () => {
      await expect(db.query(`select presente_marcar($1)`, [desejo])).rejects.toThrow('item_nao_encontrado') // escopo sem desejos
      await expect(db.query(`select presente_marcar($1)`, [comprado])).rejects.toThrow('item_nao_encontrado')
    })
    await como(CAIO, () => expect(db.query(`select presente_marcar($1)`, [desejo])).rejects.toThrow('item_nao_encontrado')) // não é amigo
    await db.query(`select amigos_escopo_atualizar('{colecao,desejos}')`)
    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [desejo]))
    await db.query(`select amizade_desfazer($1)`, [id])
    await db.query(`reset role`)
    expect((await db.query(`select 1 from presentes`)).rows).toHaveLength(0)
    await db.query(`set role authenticated`)
  })

  it('link público nunca mostra reserva', async () => {
    await preparar()
    const token = (await db.query<{ t: string }>(`select compartilhamento_gerar('{desejos}') t`)).rows[0].t
    const linhas = (await db.query<Record<string, unknown>>(`select * from link_itens($1, 'desejos')`, [token])).rows
    expect(linhas.length).toBeGreaterThan(0)
    expect(linhas.every((l) => l.reservado === false && l.reservado_por_mim === false)).toBe(true)
  })

  it('empréstimos: só de itens possuídos, um em aberto por item, devolução e isolamento por usuário', async () => {
    await preparar()
    const gibi = await mkItem({ estado: 'comprado', titulo: 'Emprestável' })
    const desejo = await mkItem({ estado: 'desejo', titulo: 'Não tenho' })
    await expect(db.query(`select emprestimo_registrar($1, 'Fulano', null, null, null)`, [desejo])).rejects.toThrow('item_nao_possuido')
    await expect(db.query(`select emprestimo_registrar($1, '  ', null, null, null)`, [gibi])).rejects.toThrow()
    const { rows: [{ id }] } = await db.query<{ id: string }>(`select emprestimo_registrar($1, ' Fulano ', '2026-10-01', '2026-10-15', 'volta logo') id`, [gibi])
    const abertos = (await db.query<{ para_quem: string; devolvido_em: string | null }>(`select para_quem, devolvido_em from emprestimos where devolvido_em is null`)).rows
    expect(abertos).toEqual([{ para_quem: 'Fulano', devolvido_em: null }])
    await expect(db.query(`select emprestimo_registrar($1, 'Outro', null, null, null)`, [gibi])).rejects.toThrow('emprestimo_em_aberto')
    await expect(db.query(`select emprestimo_registrar($1, 'X', '2026-10-10', '2026-10-01', null)`, [await mkItem({ estado: 'lido' })])).rejects.toThrow() // devolver antes de emprestar
    // outro usuário não enxerga nem mexe
    await como(OUTRO, async () => {
      expect((await db.query(`select * from emprestimos`)).rows).toHaveLength(0)
      await expect(db.query(`select emprestimo_devolver($1)`, [id])).rejects.toThrow('emprestimo_nao_encontrado')
      await expect(db.query(`select emprestimo_registrar($1, 'Y', null, null, null)`, [gibi])).rejects.toThrow('item_nao_encontrado')
    })
    await db.query(`select emprestimo_devolver($1, '2026-10-12')`, [id])
    expect((await db.query<{ d: string }>(`select devolvido_em::text d from emprestimos where id = $1`, [id])).rows[0].d).toBe('2026-10-12')
    await expect(db.query(`select emprestimo_devolver($1)`, [id])).rejects.toThrow('emprestimo_nao_encontrado') // já devolvido
    // depois de devolvido pode emprestar de novo
    await expect(db.query(`select emprestimo_registrar($1, 'Beltrano', null, null, null)`, [gibi])).resolves.toBeDefined()
  })

  it('emprestimos não aparecem em nenhuma função de compartilhamento', async () => {
    const token = (await db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,series,lidos,notas_criticas,ranking,desejos}') t`)).rows[0].t
    const tudo = JSON.stringify((await db.query(`select * from link_itens($1, 'colecao', null, 200, 0)`, [token])).rows)
    expect(tudo).not.toMatch(/Fulano|Beltrano|emprestad/i)
  })

  it('migration: funções de amigos exigem login e a camada interna fica fechada', () => {
    const sql = readFileSync(path.join(PASTA, '0014_amigos_presentes_emprestimos.sql'), 'utf8')
    for (const f of ['amigo_resumo', 'amigo_itens', 'amigo_series', 'amigo_capa', 'amizade_solicitar', 'presente_marcar', 'convite_aceitar']) {
      expect(sql).toMatch(new RegExp(`revoke all on function ${f}\\([^)]*\\) from public, anon;`))
      expect(sql).not.toMatch(new RegExp(`grant execute on function ${f}\\([^)]*\\) to[^;]*anon`))
    }
    expect(sql).toMatch(/revoke all on presentes from public, anon, authenticated;/)
    expect(sql).toMatch(/revoke all on all functions in schema privado from public, anon, authenticated;/)
  })
})

describe('foto de perfil (migration 0016)', () => {
  const ARQ = 'b'.repeat(32)
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }

  it('bucket avatares é público, limitado a imagens e a 300 KB', async () => {
    await db.query(`reset role`)
    const { rows } = await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatares'`)
    await db.query(`set role authenticated`)
    expect(rows[0].public).toBe(true)
    expect(Number(rows[0].file_size_limit)).toBe(307200)
    expect(rows[0].allowed_mime_types).toEqual(['image/jpeg', 'image/png', 'image/webp'])
  })

  it('policies: cada um escreve só na própria pasta; ninguém altera nem apaga o arquivo do outro', async () => {
    await db.query(`reset role`)
    await db.exec(`alter table storage.objects enable row level security; grant usage on schema storage to authenticated; grant all on storage.objects to authenticated; set role authenticated;`)
    const meu = `${U}/${ARQ}.webp`
    const dele = `${OUTRO}/${ARQ}.webp`
    await db.query(`insert into storage.objects(bucket_id, name) values ('avatares', $1)`, [meu])
    // não grava na pasta alheia, nem com nome fora do padrão na própria
    await expect(db.query(`insert into storage.objects(bucket_id, name) values ('avatares', $1)`, [dele])).rejects.toThrow()
    await expect(db.query(`insert into storage.objects(bucket_id, name) values ('avatares', $1)`, [`${U}/foto.gif`])).rejects.toThrow()
    await como(OUTRO, async () => {
      await db.query(`insert into storage.objects(bucket_id, name) values ('avatares', $1)`, [dele])
      // o outro não vê, não sobrescreve e não apaga o meu
      expect((await db.query(`select 1 from storage.objects where name = $1`, [meu])).rows).toHaveLength(0)
      const up = await db.query(`update storage.objects set name = $2 where name = $1 returning 1`, [meu, `${U}/${'c'.repeat(32)}.webp`])
      expect(up.rows).toHaveLength(0)
      const del = await db.query(`delete from storage.objects where name = $1 returning 1`, [meu])
      expect(del.rows).toHaveLength(0)
      // nem move o próprio arquivo para a minha pasta
      await expect(db.query(`update storage.objects set name = $2 where name = $1`, [dele, `${U}/${'d'.repeat(32)}.webp`])).rejects.toThrow()
    })
    expect((await db.query(`select 1 from storage.objects where name = $1`, [meu])).rows).toHaveLength(1)
    expect((await db.query(`delete from storage.objects where name = $1 returning 1`, [meu])).rows).toHaveLength(1)
  })

  it('amigos_listar e o resumo trazem avatar_url', async () => {
    const cols = (await db.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'perfis'`)).rows.map((r) => r.column_name)
    expect(cols).toContain('avatar_url')
    const r = await db.query(`select * from amigos_listar()`)
    expect(r.fields.map((f) => f.name)).toContain('avatar_url')
  })
})

describe('capa variante (migration 0017)', () => {
  const dados = (extra: object) => JSON.stringify({ titulo: 'V', tipo: 'hq', estado: 'comprado', prioridade: 0, ...extra })
  const novo = async (extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados(extra)])).rows[0].id
  const ler = async (id: string) =>
    (await db.query<{ estado: string; nota: string | null; critica: string | null; lido_em: string | null; critica_privada: boolean; variante_de: string | null }>(
      `select estado, nota, critica, lido_em::text, critica_privada, variante_de from itens where id = $1`, [id])).rows[0]

  it('vincular herda o que o principal já tem e editar um reflete no outro (nos dois sentidos)', async () => {
    const principal = await novo({ estado: 'lido', nota: 4.5, critica: 'Ótimo', lido_em: '2026-05-01', critica_privada: true })
    const variante = await novo({ variante_de: principal })
    expect(await ler(variante)).toMatchObject({ estado: 'lido', critica: 'Ótimo', lido_em: '2026-05-01', critica_privada: true, variante_de: principal })
    expect(Number((await ler(variante)).nota)).toBe(4.5)

    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [variante, dados({ estado: 'lido', nota: 2, critica: 'Mudei', lido_em: '2026-06-02', variante_de: principal })])
    expect(await ler(principal)).toMatchObject({ estado: 'lido', critica: 'Mudei', lido_em: '2026-06-02' })
    expect(Number((await ler(principal)).nota)).toBe(2)

    await db.query(`update itens set nota = 5, estado = 'comprado' where id = $1`, [principal])
    expect(await ler(variante)).toMatchObject({ estado: 'comprado', lido_em: null })
    expect(Number((await ler(variante)).nota)).toBe(5)
  })

  it('vincular depois (item_definir_variante) e desvincular; desvinculado deixa de sincronizar', async () => {
    const principal = await novo({ estado: 'lido', nota: 3 })
    const outro = await novo({ estado: 'comprado' })
    await db.query(`select item_definir_variante($1, $2)`, [outro, principal])
    expect((await ler(outro)).estado).toBe('lido')
    await db.query(`select item_definir_variante($1, null)`, [outro])
    expect((await ler(outro)).variante_de).toBeNull()
    await db.query(`update itens set nota = 1 where id = $1`, [principal])
    expect(Number((await ler(outro)).nota)).toBe(3)
  })

  it('várias variantes do mesmo principal ficam iguais entre si', async () => {
    const principal = await novo({ estado: 'comprado' })
    const v1 = await novo({ variante_de: principal })
    const v2 = await novo({ variante_de: principal })
    await db.query(`update itens set estado = 'lido', nota = 4 where id = $1`, [v1])
    for (const id of [principal, v2]) expect(await ler(id)).toMatchObject({ estado: 'lido' })
    expect(Number((await ler(v2)).nota)).toBe(4)
  })

  it('recusa cadeia, vínculo consigo, principal de outro usuário e variante que já tem variantes', async () => {
    const a = await novo()
    const b = await novo({ variante_de: a })
    await expect(db.query(`select item_definir_variante($1, $2)`, [await novo(), b])).rejects.toThrow('variante_de_variante')
    await expect(db.query(`select item_definir_variante($1, $1)`, [a])).rejects.toThrow()
    await expect(db.query(`select item_definir_variante($1, $2)`, [a, await novo()])).rejects.toThrow('variante_com_variantes')
    await expect(db.query(`select item_definir_variante($1, '33333333-3333-3333-3333-333333333333')`, [a])).rejects.toThrow('variante_principal_nao_encontrado')
  })

  it('desejo não sincroniza; ao adquirir, a variante assume o estado do principal', async () => {
    const principal = await novo({ estado: 'lido', nota: 4 })
    const variante = await novo({ estado: 'desejo', variante_de: principal })
    expect((await ler(variante)).estado).toBe('desejo')
    await db.query(`update itens set nota = 2 where id = $1`, [principal])
    expect((await ler(variante)).nota).toBeNull()
    await db.query(`update itens set estado = 'comprado' where id = $1`, [variante])
    expect(await ler(variante)).toMatchObject({ estado: 'lido' })
    expect(Number((await ler(variante)).nota)).toBe(2)
  })

  it('apagar o principal solta a variante (sem apagá-la)', async () => {
    const principal = await novo()
    const variante = await novo({ variante_de: principal })
    await db.query(`delete from itens where id = $1`, [principal])
    expect((await ler(variante)).variante_de).toBeNull()
  })

  it('série: variante não gera duplicidade em completa/lida; estante (itens) conta 2', async () => {
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"VarSerie","tipo":"hq","tem_numeracao":true,"total_volumes":2}', '{}') s`)
    const v1 = await novo({ serie_id: s.s, numero_volume: 1, estado: 'comprado' })
    await novo({ serie_id: s.s, numero_volume: 1, estado: 'comprado', variante_de: v1 })
    let r = (await db.query<{ completa: boolean; lida: boolean; faltantes: number[] }>(`select completa, lida, faltantes from series_com_resumo('VarSerie')`)).rows[0]
    expect(r).toEqual({ completa: false, lida: false, faltantes: [2] })
    await novo({ serie_id: s.s, numero_volume: 2, estado: 'comprado' })
    await db.query(`update itens set estado = 'lido' where serie_id = $1 and numero_volume = 1 and variante_de is null`, [s.s])
    await db.query(`update itens set estado = 'lido' where serie_id = $1 and numero_volume = 2`, [s.s])
    r = (await db.query(`select completa, lida, faltantes from series_com_resumo('VarSerie')`)).rows[0] as typeof r
    expect(r).toEqual({ completa: true, lida: true, faltantes: [] })
    const { rows: [c] } = await db.query<{ estante: number; lidos: number }>(
      `select count(*)::int estante, count(*) filter (where estado = 'lido' and variante_de is null)::int lidos from itens where serie_id = $1`, [s.s])
    expect(c).toEqual({ estante: 3, lidos: 2 })
  })
})

describe('capa variante avulsa e vínculo sem direção (migration 0041)', () => {
  const dados = (extra: object) => JSON.stringify({ titulo: 'CV', tipo: 'hq', estado: 'comprado', prioridade: 0, ...extra })
  const novo = async (extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados(extra)])).rows[0].id
  const ler = async (id: string) =>
    (await db.query<{ estado: string; nota: string | null; variante_de: string | null; capa_variante: boolean; capa_variante_nome: string | null }>(
      `select estado, nota, variante_de, capa_variante, capa_variante_nome from itens where id = $1`, [id])).rows[0]
  const leituras = async (id: string) =>
    (await db.query<{ n: number }>(`select count(*)::int n from leituras where item_id = $1`, [id])).rows[0].n
  const plano = async (a: string, b: string) =>
    (await db.query<{ principal: string; entrante: string | null; ja_vinculados: boolean; leituras: number; favorito: boolean; perde_historico: boolean }>(
      `select * from item_vinculo_plano($1, $2)`, [a, b])).rows[0]
  const vincular = async (a: string, b: string, descartar = false) =>
    (await db.query<{ p: string }>(`select item_vincular_exemplar($1, $2, $3) p`, [a, b, descartar])).rows[0].p

  it('só a variante: marca sem vínculo e conta como o volume (série completa e lida)', async () => {
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"AvulsaSerie","tipo":"hq","tem_numeracao":true,"total_volumes":1}', '{}') s`)
    const v = await novo({ serie_id: s.s, numero_volume: 1, estado: 'lido', lido_em: '2026-10-01', capa_variante: true, capa_variante_nome: '  Capa Jim Lee ' })
    expect(await ler(v)).toMatchObject({ capa_variante: true, capa_variante_nome: 'Capa Jim Lee', variante_de: null })
    const r = (await db.query(`select completa, lida from series_com_resumo('AvulsaSerie')`)).rows[0]
    expect(r).toEqual({ completa: true, lida: true })
    expect(await leituras(v)).toBe(1)
  })

  it('item_salvar: chave ausente mantém; tirar a marca limpa o nome; nome sem marca é recusado no banco', async () => {
    const v = await novo({ capa_variante: true, capa_variante_nome: 'Foil' })
    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [v, dados({})])
    expect(await ler(v)).toMatchObject({ capa_variante: true, capa_variante_nome: 'Foil' })
    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [v, dados({ capa_variante: false, capa_variante_nome: 'Foil' })])
    expect(await ler(v)).toMatchObject({ capa_variante: false, capa_variante_nome: null })
    const n = await novo({ capa_variante_nome: 'Sem marca' })
    expect((await ler(n)).capa_variante_nome).toBeNull()
    await expect(db.query(`update itens set capa_variante_nome = 'x' where id = $1`, [n])).rejects.toThrow('itens_capa_variante_nome_exige_marca')
  })

  it('comprei a variante (lida) e depois a normal: a variante continua principal, com leituras e nota', async () => {
    const variante = await novo({ estado: 'lido', nota: 5, lido_em: '2026-09-10', capa_variante: true })
    const normal = await novo({ estado: 'comprado' })
    // Tanto faz de que lado se vincula.
    expect(await plano(normal, variante)).toMatchObject({ principal: variante, entrante: normal, perde_historico: false })
    expect(await vincular(variante, normal)).toBe(variante)
    expect(await ler(normal)).toMatchObject({ estado: 'lido', variante_de: variante, capa_variante: false })
    expect(Number((await ler(normal)).nota)).toBe(5)
    expect(await ler(variante)).toMatchObject({ variante_de: null, capa_variante: true })
    expect(await leituras(variante)).toBe(1)
    // Vincular de novo (qualquer lado) não faz nada.
    expect(await vincular(normal, variante)).toBe(variante)
  })

  it('os dois sem histórico: o mais antigo na coleção fica principal', async () => {
    const antigo = await novo()
    const recente = await novo()
    await db.query(`update itens set created_at = now() - interval '1 day' where id = $1`, [antigo])
    expect(await vincular(recente, antigo)).toBe(antigo)
    expect((await ler(recente)).variante_de).toBe(antigo)
  })

  it('não-desejo vence desejo; lido vence comprado', async () => {
    const desejo = await novo({ estado: 'desejo' })
    const comprado = await novo()
    await db.query(`update itens set created_at = now() - interval '1 day' where id = $1`, [desejo])
    expect((await plano(desejo, comprado)).principal).toBe(comprado)
    const lido = await novo({ estado: 'lido', nota: 3 })
    const comprado2 = await novo()
    await db.query(`update itens set created_at = now() - interval '1 day' where id = $1`, [comprado2])
    expect((await plano(comprado2, lido)).principal).toBe(lido)
  })

  it('os dois lidos: recusa sem confirmação; com confirmação descarta as leituras de quem entra', async () => {
    const a = await novo({ estado: 'lido', nota: 4, lido_em: '2026-01-01' })
    const b = await novo({ estado: 'lido', nota: 2, lido_em: '2026-02-01' })
    await db.query(`insert into leituras (item_id, user_id, lido_em) values ($1, $2, '2026-03-01')`, [a, U])
    const p = await plano(a, b)
    expect(p.perde_historico).toBe(true)
    const entrante = p.entrante as string
    await expect(vincular(a, b)).rejects.toThrow('vinculo_descarta_historico')
    expect((await ler(entrante)).variante_de).toBeNull()
    expect(await vincular(a, b, true)).toBe(p.principal)
    expect(await leituras(entrante)).toBe(0)
    expect(await leituras(p.principal)).toBeGreaterThan(0)
    expect(Number((await ler(entrante)).nota)).toBe(Number((await ler(p.principal)).nota))
  })

  it('quem entra e está nos favoritos: pede confirmação', async () => {
    const fav = await novo()
    const lido = await novo({ estado: 'lido', nota: 4 })
    await db.query(`select favoritos_salvar($1::jsonb)`, [JSON.stringify([{ tipo: 'item', id: fav }])])
    expect(await plano(fav, lido)).toMatchObject({ principal: lido, entrante: fav, favorito: true, perde_historico: true })
    await expect(vincular(fav, lido)).rejects.toThrow('vinculo_descarta_historico')
    await vincular(fav, lido, true)
    expect((await db.query(`select 1 from favoritos where item_id = $1`, [fav])).rows).toHaveLength(0)
    await db.query(`select favoritos_salvar('[]'::jsonb)`)
  })

  it('grupo já formado: o item novo entra no grupo, mesmo apontando para um membro', async () => {
    const principal = await novo({ estado: 'lido', nota: 4 })
    const membro = await novo()
    await vincular(principal, membro)
    const terceira = await novo({ capa_variante: true })
    expect(await vincular(terceira, membro)).toBe(principal)
    expect((await ler(terceira)).variante_de).toBe(principal)
    expect(await plano(membro, terceira)).toMatchObject({ ja_vinculados: true, principal })
  })

  it('recusa dois grupos, vínculo consigo e item de outro usuário', async () => {
    const g1 = await novo()
    await vincular(g1, await novo())
    const g2 = await novo()
    await vincular(g2, await novo())
    await expect(vincular(g1, g2)).rejects.toThrow('vinculo_dois_grupos')
    await expect(vincular(g1, g1)).rejects.toThrow('vinculo_consigo')
    await expect(vincular(g1, '33333333-3333-3333-3333-333333333333')).rejects.toThrow('item_nao_encontrado')
  })

  it('desvincular (item_definir_variante da 0017) continua valendo e devolve a contagem', async () => {
    const variante = await novo({ estado: 'lido', capa_variante: true })
    const normal = await novo()
    await vincular(normal, variante)
    await db.query(`select item_definir_variante($1, null)`, [normal])
    expect((await ler(normal)).variante_de).toBeNull()
  })
})

describe('mesma obra em outras edições (migration 0042)', () => {
  const dados = (extra: object) => JSON.stringify({ titulo: 'Ano Um', tipo: 'hq', estado: 'comprado', prioridade: 0, ...extra })
  const novo = async (extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') as id`, [dados(extra)])).rows[0].id
  const grupo = async (id: string) =>
    (await db.query<{ g: string | null }>(`select obra_grupo g from itens where id = $1`, [id])).rows[0].g
  const ligar = async (a: string, b: string) =>
    (await db.query<{ g: string }>(`select item_definir_mesma_obra($1, $2) g`, [a, b])).rows[0].g

  it('liga edições de séries diferentes sem mexer em estado, nota nem contagem da série', async () => {
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"DC de Bolso 0042","tipo":"hq","tem_numeracao":true,"total_volumes":1}', '{}') s`)
    const pt = await novo({ estado: 'lido', nota: 5, lido_em: '2026-01-01' })
    const bolso = await novo({ serie_id: s.s, numero_volume: 1, estado: 'comprado' })
    const g = await ligar(pt, bolso)
    expect(await grupo(pt)).toBe(g)
    expect(await grupo(bolso)).toBe(g)
    const { rows } = await db.query<{ estado: string; nota: string | null }>(`select estado, nota from itens where id = $1`, [bolso])
    expect(rows[0]).toEqual({ estado: 'comprado', nota: null })
    const r = (await db.query(`select completa from series_com_resumo('DC de Bolso 0042')`)).rows[0]
    expect(r).toEqual({ completa: true })
  })

  it('terceira edição entra no grupo; dois grupos se juntam; ligar de novo não muda nada', async () => {
    const en = await novo(); const pt = await novo(); const abs = await novo(); const bolso = await novo()
    const g1 = await ligar(en, pt)
    expect(await ligar(abs, pt)).toBe(g1)
    const g2 = await ligar(bolso, await novo())
    expect(g2).not.toBe(g1)
    const g = await ligar(bolso, en)
    for (const id of [en, pt, abs, bolso]) expect(await grupo(id)).toBe(g)
    expect(await ligar(pt, abs)).toBe(g)
  })

  it('capa variante fala pelo principal; o mesmo volume não é outra edição', async () => {
    const principal = await novo()
    const variante = await novo({ capa_variante: true })
    await db.query(`select item_vincular_exemplar($1, $2)`, [principal, variante])
    const outra = await novo()
    const g = await ligar(variante, outra)
    expect(await grupo(principal)).toBe(g)
    expect(await grupo(variante)).toBeNull()
    await expect(ligar(principal, variante)).rejects.toThrow('mesma_obra_mesmo_volume')
  })

  it('sair do grupo: com 3 sai só um; com 2 o grupo some; apagar uma de 2 também desfaz', async () => {
    const a = await novo(); const b = await novo(); const c = await novo()
    const g = await ligar(a, b); await ligar(c, a)
    await db.query(`select item_sair_da_obra($1)`, [c])
    expect(await grupo(c)).toBeNull()
    expect(await grupo(a)).toBe(g)
    await db.query(`select item_sair_da_obra($1)`, [b])
    expect(await grupo(a)).toBeNull()
    const d = await novo(); const e = await novo()
    await ligar(d, e)
    await db.query(`delete from itens where id = $1`, [d])
    expect(await grupo(e)).toBeNull()
  })

  it('item de outro usuário não é encontrado', async () => {
    await expect(ligar(await novo(), '33333333-3333-3333-3333-333333333333')).rejects.toThrow('item_nao_encontrado')
  })

  it('edição com grupo que vira exemplar de outro volume: o grupo passa para o principal', async () => {
    const en = await novo(); const pt = await novo()
    const g = await ligar(en, pt)
    const lido = await novo({ estado: 'lido', nota: 4 })
    // `lido` fica principal (tem leitura); `pt` entra como exemplar dele.
    await db.query(`select item_vincular_exemplar($1, $2)`, [pt, lido])
    expect(await grupo(pt)).toBeNull()
    expect(await grupo(lido)).toBe(g)
    expect(await grupo(en)).toBe(g)
  })

  it('a única outra edição vira exemplar do principal: o grupo some', async () => {
    const a = await novo({ estado: 'lido', nota: 4 }); const b = await novo()
    await ligar(a, b)
    await db.query(`select item_vincular_exemplar($1, $2)`, [b, a])
    expect(await grupo(a)).toBeNull()
    expect(await grupo(b)).toBeNull()
  })
})

describe('feed de amigos (migration 0018)', () => {
  // Quatro contas: dono (Ana, U), amigo (Beto), desconhecido (Caio) e ex-amigo (Dora).
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const DORA = '77777777-7777-7777-7777-777777777777'
  let amizadeDora = ''
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const lido = async (extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Leitura', tipo: 'hq', estado: 'lido', prioridade: 0, ...extra })])).rows[0].id
  const feed = async () => (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows
  const titulos = async () => (await feed()).map((r) => r.titulo)
  const solicitar = async (apelido: string) => (await db.query<{ id: string }>(`select amizade_solicitar($1) id`, [apelido])).rows[0].id

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DORA}') on conflict do nothing;
      delete from amizades; delete from itens; delete from perfis;
      insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto'), ('${CAIO}', 'caio'), ('${DORA}', 'dora');
    `)
    // Beto e Dora pedem; Ana aceita os dois. Depois Dora vira ex-amiga.
    const idBeto = await como(OUTRO, () => solicitar('ana'))
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    amizadeDora = await como(DORA, () => solicitar('ana'))
    await db.query(`select amizade_responder($1, true)`, [amizadeDora])
  })

  it('interruptor desligado (padrão): nada aparece, nem para o dono', async () => {
    await lido({ titulo: 'Escondido' })
    expect(await titulos()).toEqual([])
    await como(OUTRO, async () => expect(await titulos()).toEqual([]))
  })

  it('ligar: o amigo vê, o desconhecido não; desligar some na hora e o item é preservado', async () => {
    await db.query(`select feed_configurar(true)`)
    expect(await titulos()).toContain('Escondido')
    await como(OUTRO, async () => expect(await titulos()).toContain('Escondido'))
    await como(CAIO, async () => expect(await titulos()).toEqual([]))
    await db.query(`select feed_configurar(false)`)
    await como(OUTRO, async () => expect(await titulos()).toEqual([]))
    await db.query(`select feed_configurar(true)`)
    await como(OUTRO, async () => expect(await titulos()).toContain('Escondido'))
  })

  it('ligar libera nota/crítica aos amigos; crítica privada nunca sai', async () => {
    const { rows } = await db.query<{ escopo_amigos: string[] }>(`select escopo_amigos from perfis where user_id = $1`, [U])
    expect(rows[0].escopo_amigos).toContain('notas_criticas')
    await lido({ titulo: 'Com nota', nota: 4.5, critica: 'Gostei' })
    await lido({ titulo: 'Privada', nota: 3, critica: 'Segredo', critica_privada: true })
    await como(OUTRO, async () => {
      const f = await feed()
      const a = f.find((r) => r.titulo === 'Com nota')!
      expect(Number(a.nota)).toBe(4.5)
      expect(a.critica).toBe('Gostei')
      const b = f.find((r) => r.titulo === 'Privada')!
      expect(Number(b.nota)).toBe(3)
      expect(b.critica).toBeNull()
    })
    // Sem `notas_criticas` no escopo, nem a nota sai.
    await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos}')`)
    await como(OUTRO, async () => {
      const a = (await feed()).find((r) => r.titulo === 'Com nota')!
      expect(a.nota).toBeNull()
      expect(a.critica).toBeNull()
    })
    await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos,notas_criticas}')`)
  })

  it('só entra item que foi marcado como lido depois (sem passado), não variante, não oculto', async () => {
    const antigo = await lido({ titulo: 'Antigo' })
    await admin(`update itens set lido_marcado_em = null where id = '${antigo}'`)
    const velho = await lido({ titulo: 'Velho' })
    await admin(`update itens set lido_marcado_em = now() - interval '91 days' where id = '${velho}'`)
    const principal = await lido({ titulo: 'Principal' })
    await lido({ titulo: 'Variante', variante_de: principal })
    const oculto = await lido({ titulo: 'Oculto' })
    await db.query(`select feed_ocultar($1, true)`, [oculto])
    const t = await titulos()
    expect(t).toContain('Principal')
    for (const fora of ['Antigo', 'Velho', 'Variante', 'Oculto']) expect(t).not.toContain(fora)
    await db.query(`select feed_ocultar($1, false)`, [oculto])
    expect(await titulos()).toContain('Oculto')
    // Deixar de ser lido tira do feed.
    await db.query(`update itens set estado = 'comprado' where id = $1`, [oculto])
    expect(await titulos()).not.toContain('Oculto')
    // O amigo não oculta o item de outra pessoa.
    await como(OUTRO, () => expect(db.query(`select feed_ocultar($1, true)`, [principal])).rejects.toThrow('item_nao_encontrado'))
  })

  it('marcação em lote vira um post por pessoa + série + dia', async () => {
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, '{"nome":"Lote","tipo":"hq","tem_numeracao":true,"total_volumes":3}', '{}') s`)
    for (const n of [1, 2, 3]) await lido({ titulo: `Lote ${n}`, serie_id: s.s, numero_volume: n })
    const posts = (await feed()).filter((r) => r.serie_nome === 'Lote')
    expect(posts).toHaveLength(1)
    expect(posts[0].qtd).toBe(3)
  })

  it('curtir e comentar: amigo e dono podem; desconhecido e ex-amigo não; texto validado', async () => {
    const id = await lido({ titulo: 'Conversa' })
    await como(OUTRO, async () => {
      await db.query(`select feed_curtir($1)`, [id])
      await db.query(`select feed_curtir($1)`, [id]) // repetir não duplica
      await db.query(`select feed_comentar($1, '  Boa!  ')`, [id])
      await expect(db.query(`select feed_comentar($1, '   ')`, [id])).rejects.toThrow('comentario_vazio')
      await expect(db.query(`select feed_comentar($1, $2)`, [id, 'x'.repeat(501)])).rejects.toThrow('comentario_longo')
    })
    await como(CAIO, async () => {
      await expect(db.query(`select feed_curtir($1)`, [id])).rejects.toThrow('item_nao_encontrado')
      await expect(db.query(`select feed_comentar($1, 'oi')`, [id])).rejects.toThrow('item_nao_encontrado')
      expect((await db.query(`select * from feed_comentarios_listar($1)`, [id])).rows).toHaveLength(0)
    })
    const p = (await feed()).find((r) => r.item_id === id)!
    expect(p.curtidas).toBe(1)
    expect(p.curti).toBe(false)
    expect(p.comentarios).toBe(1)
    await como(OUTRO, async () => expect((await feed()).find((r) => r.item_id === id)!.curti).toBe(true))
    const { rows } = await db.query<{ texto: string }>(`select texto from feed_comentarios_listar($1)`, [id])
    expect(rows.map((r) => r.texto)).toEqual(['Boa!'])
    // Tabelas fechadas: nenhum acesso direto.
    await como(OUTRO, async () => expect((await db.query(`select * from feed_comentarios`)).rows).toHaveLength(0))
  })

  it('comentário de um amigo não aparece para outro amigo do dono que não o conhece; o dono vê todos', async () => {
    // Caio vira amigo da Ana; Beto e Caio não se conhecem.
    const idCaio = await como(CAIO, () => solicitar('ana'))
    await db.query(`select amizade_responder($1, true)`, [idCaio])
    const id = await lido({ titulo: 'Rodinha' })
    await como(OUTRO, async () => {
      await db.query(`select feed_curtir($1)`, [id])
      await db.query(`select feed_comentar($1, 'do Beto')`, [id])
    })
    await como(CAIO, async () => {
      await db.query(`select feed_comentar($1, 'do Caio')`, [id])
      const textos = (await db.query<{ texto: string }>(`select texto from feed_comentarios_listar($1)`, [id])).rows.map((r) => r.texto)
      expect(textos).toEqual(['do Caio'])
      const p = (await feed()).find((r) => r.item_id === id)!
      expect(p.comentarios).toBe(1)
      expect(p.curtidas).toBe(0)
    })
    const donoVe = (await db.query<{ texto: string }>(`select texto from feed_comentarios_listar($1)`, [id])).rows.map((r) => r.texto)
    expect(donoVe).toEqual(['do Beto', 'do Caio'])
  })

  it('apagar comentário: o autor ou o dono do item, mais ninguém', async () => {
    const id = await lido({ titulo: 'Moderação' })
    const cBeto = await como(OUTRO, async () => (await db.query<{ c: string }>(`select feed_comentar($1, 'um') c`, [id])).rows[0].c)
    const cCaio = await como(CAIO, async () => (await db.query<{ c: string }>(`select feed_comentar($1, 'dois') c`, [id])).rows[0].c)
    await como(OUTRO, () => expect(db.query(`select feed_apagar_comentario($1)`, [cCaio])).rejects.toThrow('comentario_nao_encontrado'))
    await como(OUTRO, () => db.query(`select feed_apagar_comentario($1)`, [cBeto]))
    await db.query(`select feed_apagar_comentario($1)`, [cCaio]) // dono
    expect((await db.query(`select * from feed_comentarios_listar($1)`, [id])).rows).toHaveLength(0)
  })

  it('ex-amigo: desfazer a amizade corta feed, curtida e comentário na hora', async () => {
    const id = await lido({ titulo: 'Para a Dora' })
    await como(DORA, async () => {
      expect(await titulos()).toContain('Para a Dora')
      await db.query(`select feed_comentar($1, 'da Dora')`, [id])
    })
    await db.query(`select amizade_desfazer($1)`, [amizadeDora])
    await como(DORA, async () => {
      expect(await titulos()).toEqual([])
      await expect(db.query(`select feed_curtir($1)`, [id])).rejects.toThrow('item_nao_encontrado')
      await expect(db.query(`select feed_comentar($1, 'ainda aqui?')`, [id])).rejects.toThrow('item_nao_encontrado')
      expect((await db.query(`select * from feed_comentarios_listar($1)`, [id])).rows).toHaveLength(0)
    })
    // O comentário dela some para os amigos que sobraram (ela não é mais amiga de ninguém do círculo).
    await como(OUTRO, async () => {
      const textos = (await db.query<{ texto: string }>(`select texto from feed_comentarios_listar($1)`, [id])).rows.map((r) => r.texto)
      expect(textos).not.toContain('da Dora')
    })
  })

  it('capa: só devolve o arquivo privado de item visível', async () => {
    const id = await lido({ titulo: 'Com capa' })
    await admin(`update itens set capa_url = '${U}/abc.jpg' where id = '${id}'`)
    await como(OUTRO, async () => expect((await db.query<{ c: string }>(`select feed_capa($1) c`, [id])).rows[0].c).toBe(`${U}/abc.jpg`))
    await como(DORA, async () => expect((await db.query<{ c: string | null }>(`select feed_capa($1) c`, [id])).rows[0].c).toBeNull())
    await db.query(`select feed_ocultar($1, true)`, [id])
    await como(OUTRO, async () => expect((await db.query<{ c: string | null }>(`select feed_capa($1) c`, [id])).rows[0].c).toBeNull())
  })

  it('resumo da semana: seus lidos, o que os amigos leram e o destaque', async () => {
    await admin(`delete from itens; delete from feed_curtidas; delete from feed_comentarios`)
    await como(OUTRO, async () => {
      await db.query(`select feed_configurar(true)`)
      await lido({ titulo: 'Beto leu 1', nota: 3 })
      await lido({ titulo: 'Beto leu 2', nota: 5 })
    })
    await lido({ titulo: 'Eu 1' })
    await lido({ titulo: 'Eu 2' })
    await lido({ titulo: 'Eu velho', lido_em: '2020-01-01' })
    const { rows: [r] } = await db.query<{ r: { meus_lidos: number; amigos: number; lidos_amigos: number; destaque: { titulo: string; apelido: string; nota: number } } }>(`select feed_resumo_semana() r`)
    expect(r.r.meus_lidos).toBe(2)
    expect(r.r.amigos).toBe(1)
    expect(r.r.lidos_amigos).toBe(2)
    expect(r.r.destaque).toMatchObject({ titulo: 'Beto leu 2', apelido: 'beto', nota: 5 })
    // Quem não é amigo não entra na conta do Caio... (Caio é amigo da Ana, não do Beto)
    await como(CAIO, async () => {
      const { rows: [c] } = await db.query<{ r: { amigos: number } }>(`select feed_resumo_semana() r`)
      expect(c.r.amigos).toBe(1) // só a Ana, que ligou o feed
    })
  })

  it('migration: as funções do feed exigem login e a camada interna fica fechada', () => {
    const sql = readFileSync(path.join(PASTA, '0018_feed_amigos.sql'), 'utf8')
    expect(sql).toMatch(/revoke all on all functions in schema privado/)
    expect(sql).toMatch(/revoke all on feed_curtidas from public, anon, authenticated/)
    expect(sql).toMatch(/revoke all on feed_comentarios from public, anon, authenticated/)
    for (const f of ['feed_listar(int, timestamptz)', 'feed_curtir(uuid)', 'feed_comentar(uuid, text)', 'feed_resumo_semana()']) {
      expect(sql).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql).toContain(`grant execute on function ${f} to authenticated;`)
    }
  })
})

describe('feed: tirar o post inteiro, desfazer e nota do grupo (migration 0031)', () => {
  // Dono (Ana, U) e amigo (Beto).
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const feed = async () => (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows
  const salvarItem = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Leitura', tipo: 'hq', prioridade: 0, ...extra })])).rows[0].id
  /** Série de 4 volumes comprados; marcar como lida (como o diálogo "Marcar série como lida"). */
  const serieLida = async (nome: string, nota: number | null, critica: string | null, modo: string) => {
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true, total_volumes: 4 })])
    const ids: string[] = []
    for (const n of [1, 2, 3, 4]) ids.push(await salvarItem({ titulo: `${nome} ${n}`, estado: 'comprado', serie_id: s.s, numero_volume: n }))
    await db.query(`select serie_marcar_lida($1, $2, $3, $4, true)`, [s.s, nota, critica, modo])
    return { serie: s.s, ids }
  }
  const noFeed = async (nome: string) => (await feed()).filter((r) => r.serie_nome === nome)

  beforeAll(async () => {
    await admin(`
      delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto');
    `)
    const idBeto = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    await db.query(`select feed_configurar(true)`)
  })

  it('tirar o post de vários volumes tira o card inteiro e desfazer o devolve', async () => {
    const { ids } = await serieLida('Quatro', 4, null, 'serie_e_sem_nota')
    expect((await noFeed('Quatro'))[0].qtd).toBe(4)
    const rep = (await noFeed('Quatro'))[0].item_id as string

    const { rows: [t] } = await db.query<{ ids: string[] }>(`select feed_ocultar_post($1, true) ids`, [rep])
    expect([...t.ids].sort()).toEqual([...ids].sort())
    expect(await noFeed('Quatro')).toHaveLength(0) // some tudo, não sobra um card com 3
    await como(OUTRO, async () => expect(await noFeed('Quatro')).toHaveLength(0))

    // Aparece na lista dos tirados, como UM item com 4 volumes.
    const { rows: tirados } = await db.query<{ item_ids: string[]; qtd: number; serie_nome: string }>(`select * from feed_ocultos_listar()`)
    const q = tirados.find((r) => r.serie_nome === 'Quatro')!
    expect(q.qtd).toBe(4)
    expect([...q.item_ids].sort()).toEqual([...ids].sort())

    // Desfazer: devolve exatamente o que saiu, com o mesmo card de antes.
    const { rows: [d] } = await db.query<{ n: number }>(`select feed_ocultar_varios($1, false) n`, [t.ids])
    expect(d.n).toBe(4)
    expect((await noFeed('Quatro'))[0].qtd).toBe(4)
    await como(OUTRO, async () => expect((await noFeed('Quatro'))[0].qtd).toBe(4))
    expect((await db.query<{ serie_nome: string }>(`select * from feed_ocultos_listar()`)).rows.filter((r) => r.serie_nome === 'Quatro')).toHaveLength(0)
  })

  it('só tira o dia do post: volumes da mesma série marcados em outro dia ficam', async () => {
    const { ids } = await serieLida('DoisDias', null, null, 'serie')
    await admin(`update itens set lido_marcado_em = now() - interval '3 days' where id = '${ids[0]}'`)
    const post = (await noFeed('DoisDias')).find((r) => r.qtd === 3)!
    expect(post).toBeTruthy()
    const { rows: [t] } = await db.query<{ ids: string[] }>(`select feed_ocultar_post($1, true) ids`, [post.item_id])
    expect(t.ids).toHaveLength(3)
    const resto = await noFeed('DoisDias')
    expect(resto).toHaveLength(1)
    expect(resto[0].qtd).toBe(1)
  })

  it('com p_grupo = false tira só o item; e quem não é dono não tira nem desfaz', async () => {
    const { ids } = await serieLida('Sozinho', null, null, 'serie')
    const { rows: [t] } = await db.query<{ ids: string[] }>(`select feed_ocultar_post($1, false) ids`, [ids[0]])
    expect(t.ids).toEqual([ids[0]])
    expect((await noFeed('Sozinho'))[0].qtd).toBe(3)
    await como(OUTRO, async () => {
      await expect(db.query(`select feed_ocultar_post($1, true)`, [ids[1]])).rejects.toThrow('item_nao_encontrado')
      const { rows: [r] } = await db.query<{ n: number }>(`select feed_ocultar_varios($1, false) n`, [[ids[0]]])
      expect(r.n).toBe(0) // não mexe no item da Ana
    })
    expect((await noFeed('Sozinho'))[0].qtd).toBe(3)
    await db.query(`select feed_ocultar_varios($1, false)`, [[ids[0]]])
    expect((await noFeed('Sozinho'))[0].qtd).toBe(4)
  })

  it('nota e crítica dadas ao marcar a série aparecem no post de vários volumes (falhava: só a crítica saía com o modo "serie")', async () => {
    // Modo padrão da tela: nota e crítica vão para os volumes.
    await serieLida('Padrao', 4.5, 'Muito bom', 'serie_e_sem_nota')
    // Modo "só a série": nada vai para os volumes; antes disso a nota não saía do banco.
    await serieLida('SoSerie', 4, 'Gostei da série toda', 'serie')
    await como(OUTRO, async () => {
      const p = (await noFeed('Padrao'))[0]
      expect(p.qtd).toBe(4)
      expect(Number(p.nota_media)).toBe(4.5)
      expect(p.avaliados).toBe(4)
      expect(p.critica_grupo).toBe('Muito bom')
      expect(Number(p.serie_nota)).toBe(4.5)
      const s = (await noFeed('SoSerie'))[0]
      expect(s.nota).toBeNull()
      expect(s.nota_media).toBeNull()
      expect(Number(s.serie_nota)).toBe(4)
      expect(s.serie_critica).toBe('Gostei da série toda')
    })
  })

  it('nota/crítica de UM volume do lote chegam no post, com o volume, mesmo que não seja o que representa o card', async () => {
    const { ids } = await serieLida('UmSo', null, null, 'serie')
    await db.query(`update itens set nota = 3, critica = 'Só o miolo', critica_spoiler = true where id = $1`, [ids[1]])
    await como(OUTRO, async () => {
      const p = (await noFeed('UmSo'))[0]
      expect(p.avaliados).toBe(1)
      expect(Number(p.nota_media)).toBe(3)
      expect(p.critica_grupo).toBe('Só o miolo')
      expect(p.critica_grupo_spoiler).toBe(true)
      expect(Number(p.critica_grupo_volume)).toBe(2)
    })
  })

  it('privacidade: sem notas_criticas no escopo ou com crítica privada, nada do grupo nem da série sai', async () => {
    const { serie, ids } = await serieLida('Privada', 5, 'Segredo', 'serie_e_sem_nota')
    await db.query(`update itens set critica_privada = true where serie_id = $1`, [serie])
    await db.query(`update series set critica_privada = true where id = $1`, [serie])
    await como(OUTRO, async () => {
      const p = (await noFeed('Privada'))[0]
      expect(Number(p.nota_media)).toBe(5) // a nota continua visível com o escopo
      expect(p.critica_grupo).toBeNull()
      expect(p.critica).toBeNull()
      expect(p.serie_critica).toBeNull()
    })
    await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos}')`)
    await como(OUTRO, async () => {
      const p = (await noFeed('Privada'))[0]
      expect(p.nota).toBeNull()
      expect(p.nota_media).toBeNull()
      expect(p.avaliados).toBe(0)
      expect(p.serie_nota).toBeNull()
      expect(p.critica_grupo).toBeNull()
    })
    await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos,notas_criticas}')`)
    expect(ids).toHaveLength(4)
  })

  it('item tirado do feed antes de dar a nota: continua fora (a nota vale, o post só volta ao recolocar)', async () => {
    const id = await salvarItem({ titulo: 'Tirado antes', estado: 'lido' })
    await db.query(`select feed_ocultar_post($1, true)`, [id])
    await db.query(`update itens set nota = 5, critica = 'Obra-prima' where id = $1`, [id])
    await como(OUTRO, async () => expect((await feed()).map((r) => r.titulo)).not.toContain('Tirado antes'))
    await db.query(`select feed_ocultar_varios($1, false)`, [[id]])
    await como(OUTRO, async () => {
      const p = (await feed()).find((r) => r.titulo === 'Tirado antes')!
      expect(Number(p.nota)).toBe(5)
      expect(p.critica).toBe('Obra-prima')
    })
  })

  it('migration: funções novas exigem login', () => {
    const sql = readFileSync(path.join(PASTA, '0031_feed_desfazer_e_nota_do_grupo.sql'), 'utf8')
    for (const f of ['feed_ocultar_post(uuid, boolean)', 'feed_ocultar_varios(uuid[], boolean)', 'feed_ocultos_listar()', 'feed_listar(int, timestamptz)']) {
      expect(sql).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql).toContain(`grant execute on function ${f} to authenticated;`)
    }
  })
})

describe('feed: capa do melhor volume da série (migration 0032)', () => {
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const feed = async () => (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows
  const noFeed = async (nome: string) => (await feed()).filter((r) => r.serie_nome === nome)
  const salvarItem = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Leitura', tipo: 'hq', prioridade: 0, ...extra })])).rows[0].id
  /** Série de 5 volumes, cada um com a sua capa privada (`capa-<n>.jpg`), marcada como lida de uma vez. */
  const serieLida = async (nome: string) => {
    const { rows: [s] } = await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true, total_volumes: 5 })])
    const ids: string[] = []
    for (const n of [1, 2, 3, 4, 5]) ids.push(await salvarItem({ titulo: `${nome} ${n}`, estado: 'comprado', serie_id: s.s, numero_volume: n }))
    // `item_salvar` não grava a capa (ela vem do upload): põe uma por volume direto na tabela.
    for (const [k, id] of ids.entries()) await admin(`update itens set capa_url = '${U}/${nome}-${k + 1}.jpg' where id = '${id}'`)
    await db.query(`select serie_marcar_lida($1, null, null, 'serie_e_sem_nota', true)`, [s.s])
    return { serie: s.s, ids }
  }
  const marcarMelhor = (id: string, marcar = true) => db.query(`select item_melhor_da_serie_definir($1, $2)`, [id, marcar])

  beforeAll(async () => {
    await admin(`
      delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto');
    `)
    const idBeto = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    await db.query(`select feed_configurar(true)`)
  })

  it('card de vários volumes: sem melhor volume as colunas novas vêm nulas (a capa de sempre vale)', async () => {
    await serieLida('SemMelhor')
    for (const r of await noFeed('SemMelhor')) {
      expect(r.qtd).toBe(5)
      expect(r.capa_destaque).toBeNull()
      expect(r.capa_destaque_item).toBeNull()
    }
  })

  it('com melhor volume marcado, o card traz a capa dele (dono e amigo); `capa` e `item_id` seguem os mesmos', async () => {
    const { ids } = await serieLida('ComMelhor')
    const antes = (await noFeed('ComMelhor'))[0]
    await marcarMelhor(ids[4]) // o volume 5
    const dono = (await noFeed('ComMelhor'))[0]
    expect(dono.capa_destaque).toBe('ComMelhor-5.jpg')
    expect(dono.capa_destaque_item).toBe(ids[4])
    expect(dono.item_id).toBe(antes.item_id) // quem representa o post (curtidas/comentários) não muda
    expect(dono.capa).toBe(antes.capa)
    await como(OUTRO, async () => {
      const amigo = (await noFeed('ComMelhor'))[0]
      expect(amigo.capa_destaque).toBe('ComMelhor-5.jpg')
      expect(amigo.capa_destaque_item).toBe(ids[4])
      // A capa privada do melhor sai pela rota do feed, pedida pelo id dele.
      expect((await db.query<{ c: string }>(`select feed_capa($1) c`, [amigo.capa_destaque_item])).rows[0].c).toBe(`${U}/ComMelhor-5.jpg`)
    })
  })

  it('acompanha o melhor: marcado depois, trocado ou desmarcado (a capa não fica gravada no post)', async () => {
    const { ids } = await serieLida('Muda')
    expect((await noFeed('Muda'))[0].capa_destaque).toBeNull()
    await marcarMelhor(ids[1])
    expect((await noFeed('Muda'))[0].capa_destaque_item).toBe(ids[1])
    await marcarMelhor(ids[3]) // trocar desmarca o anterior
    expect((await noFeed('Muda'))[0].capa_destaque_item).toBe(ids[3])
    await marcarMelhor(ids[3], false)
    const r = (await noFeed('Muda'))[0]
    expect(r.capa_destaque).toBeNull()
    expect(r.capa_destaque_item).toBeNull()
  })

  it('card de um volume não muda, nem o melhor que ficou de fora do card (outro dia)', async () => {
    const { ids } = await serieLida('OutroDia')
    await marcarMelhor(ids[4])
    // O melhor foi lido há 3 dias; o card de hoje tem os outros 4.
    await admin(`update itens set lido_marcado_em = now() - interval '3 days' where id = '${ids[4]}'`)
    const rows = await noFeed('OutroDia')
    const hoje = rows.find((r) => r.qtd === 4)!
    expect(hoje.capa_destaque).toBeNull() // o card não cita o melhor: fica a capa de sempre
    const antigo = rows.find((r) => r.qtd === 1)!
    expect(antigo.item_id).toBe(ids[4])
    expect(antigo.capa_destaque).toBeNull() // um volume só: a coluna nova não entra
  })

  it('privacidade: o amigo só vê a marca com notas_criticas + lidos no escopo; o dono vê sempre', async () => {
    const { ids } = await serieLida('Escopo')
    await marcarMelhor(ids[4])
    for (const escopo of ['{colecao,series,lidos}', '{colecao,series,notas_criticas}']) {
      await db.query(`select amigos_escopo_atualizar('${escopo}')`)
      await como(OUTRO, async () => {
        const r = (await noFeed('Escopo'))[0]
        expect(r.qtd).toBe(5)
        expect(r.capa_destaque).toBeNull()
        expect(r.capa_destaque_item).toBeNull()
      })
      expect((await noFeed('Escopo'))[0].capa_destaque_item).toBe(ids[4])
    }
    await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos,notas_criticas}')`)
    await como(OUTRO, async () => expect((await noFeed('Escopo'))[0].capa_destaque_item).toBe(ids[4]))
  })

  it('melhor volume tirado do feed some do card (não vaza) e o melhor sem capa cai na capa de sempre', async () => {
    const { ids } = await serieLida('Tirado')
    await marcarMelhor(ids[4])
    await db.query(`select feed_ocultar_varios($1, true)`, [[ids[4]]])
    const r = (await noFeed('Tirado'))[0]
    expect(r.qtd).toBe(4)
    expect(r.capa_destaque).toBeNull()
    await db.query(`select feed_ocultar_varios($1, false)`, [[ids[4]]])
    expect((await noFeed('Tirado'))[0].capa_destaque_item).toBe(ids[4])

    const { ids: ids2 } = await serieLida('SemCapa')
    await marcarMelhor(ids2[4])
    await admin(`update itens set capa_url = null where id = '${ids2[4]}'`)
    const s = (await noFeed('SemCapa'))[0]
    expect(s.capa_destaque).toBeNull()
    expect(s.capa_destaque_item).toBeNull()
  })

  it('migration: feed_listar exige login e só acrescenta colunas no fim', () => {
    const sql = readFileSync(path.join(PASTA, '0032_feed_capa_do_melhor_volume.sql'), 'utf8')
    expect(sql).toContain('revoke all on function feed_listar(int, timestamptz) from public, anon;')
    expect(sql).toContain('grant execute on function feed_listar(int, timestamptz) to authenticated;')
    expect(sql.indexOf('serie_critica text,')).toBeLessThan(sql.indexOf('capa_destaque text,'))
  })
})

describe('notas entre amigos (migration 0019)', () => {
  // Dono (Ana, U), amigo (Beto), desconhecido (Caio), ex-amigo (Dora).
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const DORA = '77777777-7777-7777-7777-777777777777'
  const CHAVE = 'berserk|3|manga'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Berserk 3', tipo: 'manga', estado: 'lido', prioridade: 0, obra_chave: CHAVE, ...extra })])).rows[0].id
  const obra = async (chave = CHAVE) => (await db.query<Record<string, unknown>>(`select * from obra_amigos($1)`, [chave])).rows
  const serie = async (chave = 'berserk|manga') => (await db.query<Record<string, unknown>>(`select * from serie_amigos($1)`, [chave])).rows

  let amizadeDora = ''
  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DORA}') on conflict do nothing;
      delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos) values
        ('${U}', 'ana', '{notas_criticas,lidos}'), ('${OUTRO}', 'beto', '{notas_criticas,lidos}'),
        ('${CAIO}', 'caio', '{notas_criticas,lidos}'), ('${DORA}', 'dora', '{notas_criticas,lidos}');
    `)
    const sol = async (apelido: string) => (await db.query<{ id: string }>(`select amizade_solicitar($1) id`, [apelido])).rows[0].id
    const idBeto = await como(OUTRO, () => sol('ana'))
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    amizadeDora = await como(DORA, () => sol('ana'))
    await db.query(`select amizade_responder($1, true)`, [amizadeDora])
    // Beto, Caio e Dora leram e avaliaram a mesma obra.
    for (const uid of [OUTRO, CAIO, DORA]) {
      await como(uid, () => salvar({ nota: uid === OUTRO ? 4.5 : 2, critica: `crítica de ${uid.slice(0, 2)}` }))
    }
  })

  it('amigo vê; desconhecido (Caio) não vê ninguém', async () => {
    const r = await obra()
    expect(r.map((x) => x.apelido).sort()).toEqual(['beto', 'dora'])
    await como(CAIO, async () => expect(await obra()).toEqual([])) // Caio não tem amigos
  })

  it('ex-amigo some na hora', async () => {
    await admin(`delete from amizades where id = '${amizadeDora}'`)
    expect((await obra()).map((x) => x.apelido)).toEqual(['beto'])
    await como(DORA, async () => expect(await obra()).toEqual([]))
  })

  it('crítica privada nunca sai; escopo sem notas_criticas tira tudo', async () => {
    await admin(`update itens set critica_privada = true where user_id = '${OUTRO}'`)
    const [r] = await obra()
    expect(Number(r.nota)).toBe(4.5)
    expect(r.critica).toBeNull()
    await admin(`update perfis set escopo_amigos = '{lidos}' where user_id = '${OUTRO}'`)
    expect(await obra()).toEqual([])
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos}' where user_id = '${OUTRO}'; update itens set critica_privada = false where user_id = '${OUTRO}'`)
  })

  it('variante não duplica; chave diferente não casa; só lido', async () => {
    const principal = await como(OUTRO, async () => (await db.query<{ id: string }>(`select id from itens where obra_chave = $1`, [CHAVE])).rows[0].id)
    await como(OUTRO, () => salvar({ titulo: 'Berserk 3 capa alternativa', nota: 4.5, variante_de: principal }))
    expect(await obra()).toHaveLength(1)
    expect(await obra('berserk|4|manga')).toEqual([])
    expect(await obra('')).toEqual([])
    // Volta a ser só "comprado": sai da lista.
    await admin(`update itens set variante_de = null, estado = 'comprado' where user_id = '${OUTRO}'`)
    expect(await obra()).toEqual([])
    await admin(`delete from itens where user_id = '${OUTRO}'`)
  })

  it('curtir/comentar só onde o item aparece no feed; casou_por usa o ISBN', async () => {
    const id = await como(OUTRO, () => salvar({ nota: 5, isbn: '9781506711980' }))
    const [sem] = await obra()
    expect(sem.interagivel).toBe(false)
    expect(sem.casou_por).toBe('nome')
    await como(OUTRO, () => db.query(`select feed_configurar(true)`))
    // item já nasceu lido com o feed desligado, mas lido_marcado_em é preenchido sempre
    const [com] = (await db.query<Record<string, unknown>>(`select * from obra_amigos($1, '9781506711980')`, [CHAVE])).rows
    expect(com.item_id).toBe(id)
    expect(com.interagivel).toBe(true)
    expect(com.casou_por).toBe('isbn')
    await db.query(`select feed_curtir($1)`, [id])
    expect(Number((await obra())[0].curtidas)).toBe(1)
  })

  it('série: nota própria ou média dos volumes; crítica privada fora; desconhecido não vê', async () => {
    await admin(`
      insert into series(id, user_id, nome, tipo, serie_chave, nota, critica) values
        ('aaaaaaaa-0000-0000-0000-000000000001', '${OUTRO}', 'Berserk', 'manga', 'berserk|manga', null, 'Série ótima');
      insert into itens(user_id, serie_id, titulo, tipo, estado, nota) values
        ('${OUTRO}', 'aaaaaaaa-0000-0000-0000-000000000001', 'v1', 'manga', 'lido', 4),
        ('${OUTRO}', 'aaaaaaaa-0000-0000-0000-000000000001', 'v2', 'manga', 'lido', 5);
    `)
    const [r] = await serie()
    expect(Number(r.nota)).toBe(4.5)
    expect(r.critica).toBe('Série ótima')
    await admin(`update series set critica_privada = true, nota = 3 where user_id = '${OUTRO}'`)
    const [p] = await serie()
    expect(Number(p.nota)).toBe(3)
    expect(p.critica).toBeNull()
    await como(CAIO, async () => expect(await serie()).toEqual([]))
  })

  it('migration: funções exigem login e a camada interna fica fechada', () => {
    const sql = readFileSync(path.join(PASTA, '0019_notas_entre_amigos.sql'), 'utf8')
    expect(sql).toMatch(/revoke all on all functions in schema privado/)
    for (const f of ['obra_amigos(text, text)', 'serie_amigos(text)']) {
      expect(sql).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql).toContain(`grant execute on function ${f} to authenticated;`)
    }
  })
})

describe('casar obra por ISBN e vínculo manual (migration 0020)', () => {
  // Ana (U) é a visitante; Beto (OUTRO) é amigo; Caio não é amigo de ninguém; Dora (ex-amigo) também não.
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const DORA = '77777777-7777-7777-7777-777777777777'
  const MINHA = 'batman absolute|1|hq'
  const ISBN = '9781506711980'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'x', tipo: 'hq', estado: 'lido', prioridade: 0, nota: 4, ...extra })])).rows[0].id
  const obra = async (chave: string | null, isbn: string | null = null) =>
    (await db.query<Record<string, unknown>>(`select * from obra_amigos($1, $2)`, [chave, isbn])).rows
  const erro = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      return null
    } catch (e) {
      return (e as Error).message
    }
  }
  const criar = (de: string, para: string) => db.query(`select obra_equivalencia_criar($1, $2)`, [de, para])

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DORA}') on conflict do nothing;
      delete from obra_equivalencias; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos) values
        ('${U}', 'ana', '{notas_criticas,lidos,colecao}'), ('${OUTRO}', 'beto', '{notas_criticas,lidos,colecao}'),
        ('${CAIO}', 'caio', '{notas_criticas,lidos,colecao}'), ('${DORA}', 'dora', '{notas_criticas,lidos,colecao}');
    `)
    const id = (await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id))
    await db.query(`select amizade_responder($1, true)`, [id])
    await salvar({ titulo: 'Batman Absolute 1', obra_chave: MINHA, isbn: ISBN })
    // Beto: mesmo ISBN com nome diferente (duas edições, a mais nova sem ISBN), e outra obra sem ISBN.
    await como(OUTRO, async () => {
      await salvar({ titulo: 'Absolute Batman 1', obra_chave: 'absolute batman|1|hq', isbn: '978-1-5067-1198-0', nota: 5 })
      await salvar({ titulo: 'Outra Obra', obra_chave: 'outra obra|2|hq', nota: 3 })
    })
    // Dora (não é amiga) tem o mesmo ISBN.
    await como(DORA, () => salvar({ titulo: 'Absolute Batman 1', obra_chave: 'absolute batman|1|hq', isbn: ISBN }))
  })

  it('ISBN igual casa mesmo com chave diferente; sem ISBN nada muda; não-amigo fica de fora', async () => {
    expect(await obra(MINHA)).toEqual([])
    const r = await obra(MINHA, ISBN)
    expect(r).toHaveLength(1)
    expect(r[0].apelido).toBe('beto')
    expect(r[0].casou_por).toBe('isbn')
    expect(await obra(null, ISBN)).toHaveLength(1) // item sem chave ainda casa por ISBN
    expect(await obra(MINHA, '9780000000002')).toEqual([])
  })

  it('ISBN-10 e com hífens normalizam para o mesmo ISBN-13', async () => {
    expect(await obra(MINHA, '1-50671198-7')).toHaveLength(1)
    // A camada interna fica fechada para o app; confere a normalização como administrador.
    await db.query(`reset role`)
    try {
      expect((await db.query<{ v: string | null }>(`select privado.isbn13_norm('1506711987') v`)).rows[0].v).toBe(ISBN)
      expect((await db.query<{ v: string | null }>(`select privado.isbn13_norm('abc') v`)).rows[0].v).toBeNull()
    } finally {
      await db.query(`set role authenticated`)
    }
  })

  it('uma linha por pessoa: casa por chave e por ISBN ao mesmo tempo, e com variante', async () => {
    await como(OUTRO, () => salvar({ titulo: 'Batman Absolute 1', obra_chave: MINHA, nota: 2 }))
    const r = await obra(MINHA, ISBN)
    expect(r).toHaveLength(1)
    expect(r[0].casou_por).toBe('isbn')
    const semIsbn = await obra(MINHA)
    expect(semIsbn).toHaveLength(1)
    expect(semIsbn[0].casou_por).toBe('nome')
    await admin(`delete from itens where user_id = '${OUTRO}' and obra_chave = '${MINHA}'`)
  })

  it('vínculo manual: cria, casa como "manual", só na visão de quem vinculou, e desfaz', async () => {
    const ALVO = 'outra obra|2|hq'
    expect(await obra(MINHA)).toEqual([])
    await criar(MINHA, ALVO)
    await criar(MINHA, ALVO) // idempotente
    const r = await obra(MINHA)
    expect(r).toHaveLength(1)
    expect(r[0].casou_por).toBe('manual')
    expect(Number(r[0].nota)).toBe(3)
    const lista = (await db.query<Record<string, unknown>>(`select * from obra_equivalencias_listar($1)`, [MINHA])).rows
    expect(lista).toHaveLength(1)
    expect(lista[0].apelido).toBe('beto')
    // Não altera a visão do amigo nem a de ninguém mais.
    await como(OUTRO, async () => expect(await obra(ALVO)).toEqual([]))
    await como(CAIO, async () => {
      expect(await obra(MINHA)).toEqual([])
      expect((await db.query(`select * from obra_equivalencias`)).rows).toEqual([])
      expect((await db.query<Record<string, unknown>>(`select * from obra_equivalencias_listar($1)`, [MINHA])).rows).toEqual([])
      await db.query(`select obra_equivalencia_desfazer($1, $2)`, [MINHA, ALVO]) // não apaga o de Ana
    })
    expect(await obra(MINHA)).toHaveLength(1)
    await db.query(`select obra_equivalencia_desfazer($1, $2)`, [MINHA, ALVO])
    expect(await obra(MINHA)).toEqual([])
  })

  it('não vincula a quem não é amigo, ao que o amigo não compartilha, nem a obra alheia; escrita direta é negada', async () => {
    expect(await erro(() => criar(MINHA, 'absolute batman|1|hq')) ).toBeNull() // Beto é amigo e tem essa chave
    await db.query(`select obra_equivalencia_desfazer($1, 'absolute batman|1|hq')`, [MINHA])
    // Dora não é amiga: só ela tem essa chave exclusiva.
    await como(DORA, () => salvar({ titulo: 'Só da Dora', obra_chave: 'so da dora|1|hq' }))
    expect(await erro(() => criar(MINHA, 'so da dora|1|hq'))).toMatch(/equivalencia_obra_indisponivel/)
    // Caio não tem item com a chave da Ana.
    await como(CAIO, async () => expect(await erro(() => criar(MINHA, 'outra obra|2|hq'))).toMatch(/item_nao_encontrado/))
    // O amigo tira "coleção" e "lidos" do escopo: deixa de ser vinculável.
    await admin(`update perfis set escopo_amigos = '{notas_criticas}' where user_id = '${OUTRO}'`)
    expect(await erro(() => criar(MINHA, 'outra obra|2|hq'))).toMatch(/equivalencia_obra_indisponivel/)
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos,colecao}' where user_id = '${OUTRO}'`)
    expect(await erro(() => criar(MINHA, MINHA))).toMatch(/equivalencia_invalida/)
    expect(await erro(() => db.query(`insert into obra_equivalencias(user_id, obra_chave, obra_chave_amigo) values ('${U}', '${MINHA}', 'so da dora|1|hq')`))).toMatch(/row-level security|permission denied/)
  })

  it('busca entre os itens dos amigos respeita amizade e escopo', async () => {
    const buscar = async (t: string) => (await db.query<Record<string, unknown>>(`select * from amigos_buscar_obras($1)`, [t])).rows
    expect((await buscar('outra')).map((x) => x.apelido)).toEqual(['beto'])
    expect(await buscar('o')).toEqual([]) // termo curto demais
    expect(await buscar('so da dora')).toEqual([]) // não é amiga
    expect(await buscar('%')).toEqual([]) // curinga é literal
    await admin(`update perfis set escopo_amigos = '{notas_criticas}' where user_id = '${OUTRO}'`)
    expect(await buscar('outra')).toEqual([])
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos,colecao}' where user_id = '${OUTRO}'`)
  })

  it('migration: funções exigem login e a tabela só tem leitura/exclusão para o app', () => {
    const sql = readFileSync(path.join(PASTA, '0020_casar_obra_por_isbn_e_manual.sql'), 'utf8')
    for (const f of ['obra_amigos(text, text)', 'obra_equivalencia_criar(text, text)', 'obra_equivalencia_desfazer(text, text)', 'amigos_buscar_obras(text)', 'obra_equivalencias_listar(text)']) {
      expect(sql).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql).toContain(`grant execute on function ${f} to authenticated;`)
    }
    expect(sql).toContain('grant select, delete on obra_equivalencias to authenticated;')
  })
})

describe('escopo dos amigos com notas por padrão (migration 0021)', () => {
  const ANTIGA = '22222222-2222-2222-2222-222222222222'
  const NOVA = '33333333-3333-3333-3333-333333333333'

  it('conta nova nasce com notas_criticas; conta existente não muda', async () => {
    const d = new PGlite()
    await d.exec(`
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text);
      create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
      create role authenticated; create role anon;
    `)
    const ate0020 = ['0001_init', '0002_editora_vira_tag', '0003_busca_capa_serie', '0004_serie_tem_numeracao', '0005_remove_view_tags_efetivas', '0006_integridade_indices_e_limites', '0007_funcoes_transacionais_e_resumo', '0008_nota_meia_estrela_e_critica', '0009_nota_e_critica_da_serie', '0010_serie_lida_e_lido_em', '0011_catalogo_edicoes', '0012_capas_compartilhadas', '0013_compartilhamento', '0014_amigos_presentes_emprestimos', '0016_foto_de_perfil', '0017_capa_variante', '0018_feed_amigos', '0019_notas_entre_amigos', '0020_casar_obra_por_isbn_e_manual']
    for (const f of ate0020) await d.exec(readFileSync(path.join(PASTA, `${f}.sql`), 'utf8'))
    await d.exec(`insert into auth.users values ('${ANTIGA}'), ('${NOVA}'); insert into perfis (user_id) values ('${ANTIGA}');`)
    const antes = (await d.query<{ escopo_amigos: string[] }>(`select escopo_amigos from perfis where user_id = '${ANTIGA}'`)).rows[0].escopo_amigos
    expect(antes).toEqual(['colecao', 'series', 'lidos'])

    await d.exec(readFileSync(path.join(PASTA, '0021_escopo_amigos_notas_padrao.sql'), 'utf8'))

    const depois = (await d.query<{ escopo_amigos: string[] }>(`select escopo_amigos from perfis where user_id = '${ANTIGA}'`)).rows[0].escopo_amigos
    expect(depois).toEqual(antes)
    await d.exec(`insert into perfis (user_id) values ('${NOVA}')`)
    const nova = (await d.query<{ escopo_amigos: string[] }>(`select escopo_amigos from perfis where user_id = '${NOVA}'`)).rows[0].escopo_amigos
    expect(nova).toEqual(['colecao', 'series', 'lidos', 'notas_criticas'])
    await d.close()
  }, 60_000)
})

describe('chave da obra sem sufixo de edição (migration 0022)', () => {
  const A = '22222222-2222-2222-2222-222222222222'
  const B = '33333333-3333-3333-3333-333333333333'
  const ate0021 = ['0001_init', '0002_editora_vira_tag', '0003_busca_capa_serie', '0004_serie_tem_numeracao', '0005_remove_view_tags_efetivas', '0006_integridade_indices_e_limites', '0007_funcoes_transacionais_e_resumo', '0008_nota_meia_estrela_e_critica', '0009_nota_e_critica_da_serie', '0010_serie_lida_e_lido_em', '0011_catalogo_edicoes', '0012_capas_compartilhadas', '0013_compartilhamento', '0014_amigos_presentes_emprestimos', '0016_foto_de_perfil', '0017_capa_variante', '0018_feed_amigos', '0019_notas_entre_amigos', '0020_casar_obra_por_isbn_e_manual', '0021_escopo_amigos_notas_padrao']
  const novo = async () => {
    const d = new PGlite()
    await d.exec(`
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text);
      create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
      create role authenticated; create role anon;
    `)
    for (const f of ate0021) await d.exec(readFileSync(path.join(PASTA, `${f}.sql`), 'utf8'))
    return d
  }
  const migration = readFileSync(path.join(PASTA, '0022_chave_obra_edicao_luxo.sql'), 'utf8')

  it('SQL e TS dão a mesma chave (obra e série), com e sem sufixo', async () => {
    const d = await novo()
    await d.exec(migration)
    const casos: { serie: string | null; numero: number | null; titulo: string; tipo: 'hq' | 'manga' | null }[] = [
      { serie: 'Berserk', numero: 3, titulo: 'Berserk Vol. 3', tipo: 'manga' },
      { serie: 'Berserk — Edição de Luxo', numero: 3, titulo: 'x', tipo: 'manga' },
      { serie: 'Berserk Edição de Luxo', numero: 3, titulo: 'x', tipo: 'manga' },
      { serie: 'Batman Deluxe', numero: 1, titulo: 'Batman', tipo: 'hq' },
      { serie: 'Batman: Deluxe Edition', numero: 1.5, titulo: 'Batman', tipo: 'hq' },
      { serie: 'Akira (Nova Edição)', numero: 2, titulo: 'Akira', tipo: 'manga' },
      { serie: 'Watchmen — Edição Definitiva', numero: null, titulo: 'Watchmen Edição Definitiva', tipo: 'hq' },
      { serie: 'Sandman Omnibus', numero: 1, titulo: 'Sandman Omnibus', tipo: 'hq' },
      { serie: 'Nova York', numero: 1, titulo: 'Nova York', tipo: 'hq' },
      { serie: 'Deluxe', numero: 1, titulo: 'x', tipo: 'hq' },
      { serie: 'Mônica & Cascão #5', numero: 5, titulo: 'Ação — Édição', tipo: null },
      { serie: null, numero: null, titulo: 'Maus', tipo: 'hq' },
      { serie: null, numero: null, titulo: 'Maus Edição de Luxo', tipo: 'hq' },
      { serie: 'Vol. de Tomo', numero: null, titulo: 'T', tipo: 'hq' },
    ]
    for (const c of casos) {
      const r = await d.query<{ o: string; s: string }>(
        `select privado.chave_obra($1, $2::numeric, $3, $4) o, privado.chave_serie($5, $4) s`,
        [c.serie, c.numero, c.titulo, c.tipo, c.serie ?? c.titulo]
      )
      expect(r.rows[0].o, JSON.stringify(c)).toBe(chaveObra(c))
      expect(r.rows[0].s, JSON.stringify(c)).toBe(chaveSerie(c.serie ?? c.titulo, c.tipo))
    }
    await d.close()
  }, 60_000)

  it('casos de negócio: luxo junta; omnibus e número diferente não', () => {
    const k = (serie: string, numero: number | null, tipo: 'hq' | 'manga' = 'manga') => chaveObra({ serie, numero, titulo: '', tipo })
    expect(k('Berserk Edição de Luxo', 3)).toBe(k('Berserk', 3))
    expect(k('Batman Deluxe', 1, 'hq')).toBe(k('Batman', 1, 'hq'))
    expect(k('Berserk Omnibus', 1)).not.toBe(k('Berserk', 1))
    expect(k('Berserk Edição de Luxo', 4)).not.toBe(k('Berserk', 3))
    expect(k('Berserk Edição de Luxo', 3, 'hq')).not.toBe(k('Berserk', 3))
  })

  it('recalcula só o que tem sufixo, é idempotente e acompanha os vínculos manuais', async () => {
    const d = await novo()
    await d.exec(`
      insert into auth.users values ('${A}'), ('${B}');
      insert into series (id, user_id, nome, tipo, serie_chave) values
        ('aaaaaaaa-0000-0000-0000-000000000001', '${A}', 'Berserk', 'manga', 'berserk|manga'),
        ('aaaaaaaa-0000-0000-0000-000000000002', '${B}', 'Berserk Edição de Luxo', 'manga', 'berserk luxo|manga'),
        ('aaaaaaaa-0000-0000-0000-000000000003', '${B}', 'Batman Absolute', 'hq', 'batman absolute|hq');
      insert into itens (id, user_id, serie_id, titulo, numero_volume, tipo, estado, obra_chave) values
        ('bbbbbbbb-0000-0000-0000-000000000001', '${A}', 'aaaaaaaa-0000-0000-0000-000000000001', 'Berserk 3', 3, 'manga', 'comprado', 'berserk|3|manga'),
        ('bbbbbbbb-0000-0000-0000-000000000002', '${B}', 'aaaaaaaa-0000-0000-0000-000000000002', 'Berserk Luxo 3', 3, 'manga', 'comprado', 'berserk luxo|3|manga'),
        ('bbbbbbbb-0000-0000-0000-000000000003', '${B}', 'aaaaaaaa-0000-0000-0000-000000000003', 'Absolute', 1, 'hq', 'comprado', 'batman absolute|1|hq'),
        ('bbbbbbbb-0000-0000-0000-000000000004', '${B}', null, 'Maus Edição de Luxo', null, 'hq', 'comprado', 'maus luxo||hq'),
        ('bbbbbbbb-0000-0000-0000-000000000005', '${B}', null, 'Sem chave', null, 'hq', 'comprado', null);
      insert into obra_equivalencias (user_id, obra_chave, obra_chave_amigo) values
        ('${A}', 'berserk|3|manga', 'berserk luxo|3|manga'),
        ('${A}', 'berserk|3|manga', 'batman absolute|1|hq');
    `)
    await d.exec(migration)
    const chaves = async () =>
      (await d.query<{ id: string; obra_chave: string | null }>(`select right(id::text, 1) id, obra_chave from itens order by id`)).rows.map((r) => `${r.id}=${r.obra_chave}`)
    const esperado = ['1=berserk|3|manga', '2=berserk|3|manga', '3=batman absolute|1|hq', '4=maus||hq', '5=null']
    expect(await chaves()).toEqual(esperado)
    expect((await d.query<{ serie_chave: string }>(`select serie_chave from series order by nome`)).rows.map((r) => r.serie_chave)).toEqual(['batman absolute|hq', 'berserk|manga', 'berserk|manga'])
    // vínculo que virou "a mesma obra" some; o outro permanece
    expect((await d.query<{ obra_chave_amigo: string }>(`select obra_chave_amigo from obra_equivalencias`)).rows).toEqual([{ obra_chave_amigo: 'batman absolute|1|hq' }])
    await d.exec(migration) // idempotente
    expect(await chaves()).toEqual(esperado)
    await d.close()
  }, 60_000)
})

describe('ranking dos amigos (migration 0023)', () => {
  // Ana (U) é a visitante. Amigos com escopo de notas: Beto, Carla, Edu, Fabi. Gui é amigo SEM `notas_criticas`,
  // Dora é ex-amiga e Caio nunca foi amigo: nenhum dos três pode aparecer nem pesar na média.
  const ID = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(12)}`
  const BETO = OUTRO
  const CARLA = ID(2)
  const EDU = ID(3)
  const FABI = ID(4)
  const GUI = ID(5)
  const DORA = ID(6)
  const CAIO = ID(7)
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'x', tipo: 'hq', estado: 'lido', prioridade: 0, ...extra })])).rows[0].id
  type Linha = Record<string, unknown>
  const rank = async (args: { tipo?: string | null; desde?: string | null; ate?: string | null; ordem?: string; soNaoLidos?: boolean; limite?: number; offset?: number } = {}) =>
    (await db.query<Linha>(`select * from ranking_amigos($1, $2, $3, $4, $5, $6, $7)`, [args.tipo ?? null, args.desde ?? null, args.ate ?? null, args.ordem ?? 'nota', args.soNaoLidos ?? false, args.limite ?? 30, args.offset ?? 0])).rows
  const titulos = (linhas: Linha[]) => linhas.map((l) => l.titulo)
  const erro = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      return null
    } catch (e) {
      return (e as Error).message
    }
  }
  const ISBN_A = '978-1-5067-1198-0'
  const ISBN_B = '9781506711980'

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CARLA}'), ('${EDU}'), ('${FABI}'), ('${GUI}'), ('${DORA}'), ('${CAIO}') on conflict do nothing;
      delete from obra_equivalencias; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos) values
        ('${U}', 'ana', '{notas_criticas,lidos,colecao}'), ('${BETO}', 'beto', '{notas_criticas,lidos,colecao}'),
        ('${CARLA}', 'carla', '{notas_criticas,lidos,colecao}'), ('${EDU}', 'edu', '{notas_criticas,lidos,colecao}'),
        ('${FABI}', 'fabi', '{notas_criticas,lidos,colecao}'), ('${GUI}', 'gui', '{lidos,colecao}'),
        ('${DORA}', 'dora', '{notas_criticas,lidos,colecao}'), ('${CAIO}', 'caio', '{notas_criticas,lidos,colecao}');
    `)
    const amizades: string[] = []
    for (const uid of [BETO, CARLA, EDU, FABI, GUI, DORA]) {
      const id = await como(uid, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
      await db.query(`select amizade_responder($1, true)`, [id])
      amizades.push(id)
    }
    // Notas visíveis: 10, soma 35 -> C = 3,5 (o exemplo do estudo: n=1 5★ -> 4,25; n=4 média 4,75 -> 4,50).
    const obra = (titulo: string, chave: string, nota: number, lido_em: string, extra: object = {}) => ({ titulo, obra_chave: chave, nota, lido_em, ...extra })
    await como(BETO, async () => {
      await salvar(obra('Obra X', 'obra x|1|hq', 5, '2026-02-10'))
      const y = await salvar(obra('Obra Y', 'obra y|1|hq', 5, '2025-06-01', { critica: 'ótima', critica_privada: true }))
      await salvar(obra('Obra Y capa alternativa', 'obra y|1|hq', 5, '2025-06-01', { variante_de: y }))
      await salvar(obra('Obra Z', 'obra z|1|hq', 2, '2025-12-01'))
    })
    await como(CARLA, async () => {
      await salvar(obra('Obra Y', 'obra y|1|hq', 5, '2025-06-02'))
      await salvar(obra('Obra W', 'obra w|1|manga', 1, '2026-03-01', { tipo: 'manga' }))
      await salvar(obra('Batman Absolute 1', 'batman absolute|1|hq', 3, '2024-01-10', { isbn: ISBN_A }))
    })
    await como(EDU, async () => {
      await salvar(obra('Obra Y', 'obra y|1|hq', 5, '2025-06-03'))
      await salvar(obra('Obra V', 'obra v|1|hq', 1, '2026-05-01'))
      await salvar(obra('Absolute Batman 1', 'absolute batman|1|hq', 4, '2024-01-20', { isbn: ISBN_B }))
    })
    await como(FABI, () => salvar(obra('Obra Y', 'obra y|1|hq', 4, '2025-06-04')))
    // Quem não pode contar: sem escopo de notas (Gui), ex-amiga (Dora) e desconhecido (Caio).
    await como(GUI, () => salvar(obra('Obra X', 'obra x|1|hq', 1, '2026-02-11')))
    await como(DORA, () => salvar(obra('Obra X', 'obra x|1|hq', 1, '2026-02-12')))
    await como(CAIO, () => salvar(obra('Obra Y', 'obra y|1|hq', 1, '2025-06-05')))
    await admin(`delete from amizades where id = '${amizades[5]}'`) // Dora vira ex-amiga
    // Ana: leu Z (nota 4), só comprou Y, e leu o Batman por outro nome (mesmo ISBN).
    await salvar(obra('Obra Z', 'obra z|1|hq', 4, '2026-01-05'))
    await salvar({ titulo: 'Obra Y', obra_chave: 'obra y|1|hq', estado: 'comprado' })
    await salvar(obra('Batman Absolute Omnibus', 'batman absolute omnibus|1|hq', 5, '2026-01-06', { isbn: ISBN_B }))
  }, 60_000)

  it('exemplo do estudo: 1 voto 5★ (4,25) fica atrás de 4 votos média 4,75 (4,50); só amigos aceitos com escopo contam', async () => {
    const r = await rank()
    expect(titulos(r)).toEqual(['Obra Y', 'Obra X', 'Absolute Batman 1', 'Obra Z', 'Obra V', 'Obra W'])
    const y = r[0]
    expect([Number(y.n), Number(y.soma), Number(y.media), Number(y.score)]).toEqual([4, 19, 4.75, 4.5])
    const x = r[1]
    expect([Number(x.n), Number(x.soma), Number(x.media), Number(x.score)]).toEqual([1, 5, 5, 4.25]) // Gui, Dora e Caio fora
    expect(r.every((l) => Number(l.total) === 6)).toBe(true)
  })

  it('o escopo e a amizade valem na hora: dar escopo ao Gui o inclui (e muda C); desligar volta', async () => {
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos}' where user_id = '${GUI}'`)
    const com = (await rank()).find((l) => l.titulo === 'Obra X')!
    expect(Number(com.n)).toBe(2)
    await admin(`update perfis set escopo_amigos = '{lidos,colecao}' where user_id = '${GUI}'`)
    expect(Number((await rank()).find((l) => l.titulo === 'Obra X')!.n)).toBe(1)
    await como(CAIO, async () => expect(await rank()).toEqual([])) // sem amigos, nada
  })

  it('o mesmo ISBN com chaves diferentes é uma linha só (raiz = menor chave); variante conta uma vez', async () => {
    const bat = (await rank()).filter((l) => String(l.titulo).includes('Batman'))
    expect(bat).toHaveLength(1)
    expect(bat[0].obra_chave).toBe('absolute batman|1|hq')
    expect(bat[0].isbn).toBe('9781506711980')
    expect([Number(bat[0].n), Number(bat[0].media)]).toEqual([2, 3.5])
    // a variante do Beto em Y não somou: Y tem os 4 amigos, não 5
    expect(Number((await rank()).find((l) => l.titulo === 'Obra Y')!.n)).toBe(4)
    // avatares: no máximo 3, com apelido
    const avatares = (await rank())[0].avatares as { apelido: string }[]
    expect(avatares).toHaveLength(3)
    expect(avatares.every((a) => typeof a.apelido === 'string')).toBe(true)
  })

  it('sua nota fica fora da média e vem à parte; o ISBN também acha o seu item', async () => {
    const r = await rank()
    const z = r.find((l) => l.titulo === 'Obra Z')!
    expect(Number(z.minha_nota)).toBe(4)
    expect(Number(z.media)).toBe(2) // a sua nota não entra
    expect(z.meu_item_id).not.toBeNull()
    const bat = r.find((l) => l.titulo === 'Absolute Batman 1')!
    expect(Number(bat.minha_nota)).toBe(5)
    expect(Number(bat.media)).toBe(3.5)
    const y = r.find((l) => l.titulo === 'Obra Y')!
    expect(y.meu_item_id).not.toBeNull() // só comprou: tem o item, sem nota
    expect(y.minha_nota).toBeNull()
    expect(r.find((l) => l.titulo === 'Obra X')!.meu_item_id).toBeNull()
  })

  it('"só os que eu não li" tira o que você já leu, mantém o que você só comprou', async () => {
    const r = await rank({ soNaoLidos: true })
    expect(titulos(r)).toEqual(['Obra Y', 'Obra X', 'Obra V', 'Obra W'])
    expect(Number(r[0].total)).toBe(4)
  })

  it('ordens: mais lidos, média simples e mais recentes; desempate por votos, média, leitura e título', async () => {
    expect(titulos(await rank({ ordem: 'lidos' }))).toEqual(['Obra Y', 'Absolute Batman 1', 'Obra X', 'Obra Z', 'Obra V', 'Obra W'])
    expect(titulos(await rank({ ordem: 'media' }))).toEqual(['Obra X', 'Obra Y', 'Absolute Batman 1', 'Obra Z', 'Obra V', 'Obra W'])
    expect(titulos(await rank({ ordem: 'recentes' }))).toEqual(['Obra V', 'Obra W', 'Obra X', 'Obra Z', 'Obra Y', 'Absolute Batman 1'])
    // V e W têm score, votos e média iguais: a leitura mais recente (V) vence; igualando as datas, o título decide
    const nota = await rank()
    expect(Number(nota[4].score)).toBe(Number(nota[5].score))
    await admin(`update itens set lido_em = '2026-05-01' where titulo = 'Obra W'`)
    expect(titulos(await rank()).slice(-2)).toEqual(['Obra V', 'Obra W'])
    await admin(`update itens set lido_em = '2026-03-01' where titulo = 'Obra W' and user_id = '${CARLA}'`)
  })

  it('mais votos desempata scores iguais antes da média', async () => {
    // BAT (n=2, score 3,5) vs. um item com n=1 e score 3,5: nota 3,5 de 1 voto também dá (3,5+3,5)/2 = 3,5
    await como(FABI, () => salvar({ titulo: 'Obra T', obra_chave: 'obra t|1|hq', nota: 3.5, lido_em: '2026-06-01' }))
    const r = await rank()
    const posT = titulos(r).indexOf('Obra T')
    expect(Number(r[posT].score)).toBe(Number(r[titulos(r).indexOf('Absolute Batman 1')].score))
    expect(posT).toBeGreaterThan(titulos(r).indexOf('Absolute Batman 1')) // n=2 antes de n=1
    await admin(`delete from itens where titulo = 'Obra T'`)
  })

  it('filtros: tipo e período (data de leitura do amigo)', async () => {
    expect(titulos(await rank({ tipo: 'manga' }))).toEqual(['Obra W'])
    expect(titulos(await rank({ tipo: 'hq' }))).not.toContain('Obra W')
    expect(titulos(await rank({ desde: '2026-01-01', ate: '2026-12-31' }))).toEqual(['Obra X', 'Obra V', 'Obra W'])
    const so2025 = await rank({ desde: '2025-01-01', ate: '2025-12-31' })
    expect(titulos(so2025)).toEqual(['Obra Y', 'Obra Z'])
    expect(Number(so2025[0].n)).toBe(4)
    expect(await rank({ desde: '2030-01-01', ate: '2030-12-31' })).toEqual([])
  })

  it('crítica não existe na resposta; privada ou não, só a nota conta; sem escopo o amigo some', async () => {
    const colunas = Object.keys((await rank())[0])
    expect(colunas).not.toContain('critica')
    expect(Number((await rank()).find((l) => l.titulo === 'Obra Y')!.n)).toBe(4) // a crítica de Beto em Y é privada
    await admin(`update perfis set escopo_amigos = '{lidos}' where user_id = '${BETO}'`)
    const sem = await rank()
    expect(titulos(sem)).not.toContain('Obra X')
    expect(Number(sem.find((l) => l.titulo === 'Obra Y')!.n)).toBe(3)
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos,colecao}' where user_id = '${BETO}'`)
    expect(Number((await rank()).find((l) => l.titulo === 'Obra Y')!.n)).toBe(4)
  })

  it('sem a data de leitura visível (escopo sem "lidos") a nota só entra em "sempre"', async () => {
    await admin(`update perfis set escopo_amigos = '{notas_criticas}' where user_id = '${FABI}'`)
    expect(Number((await rank()).find((l) => l.titulo === 'Obra Y')!.n)).toBe(4)
    expect(Number((await rank({ desde: '2025-01-01', ate: '2025-12-31' })).find((l) => l.titulo === 'Obra Y')!.n)).toBe(3)
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos,colecao}' where user_id = '${FABI}'`)
  })

  it('vínculo manual só vale na sua visão: acha o SEU item, sem juntar notas', async () => {
    await salvar({ titulo: 'Outro nome', obra_chave: 'outro nome|9|hq', nota: 3, estado: 'lido', lido_em: '2026-02-02' })
    await db.query(`select obra_equivalencia_criar('outro nome|9|hq', 'obra v|1|hq')`)
    const v = (await rank()).find((l) => l.titulo === 'Obra V')!
    expect(Number(v.minha_nota)).toBe(3)
    expect(Number(v.n)).toBe(1)
    expect(titulos(await rank({ soNaoLidos: true }))).not.toContain('Obra V')
    await admin(`delete from obra_equivalencias; delete from itens where obra_chave = 'outro nome|9|hq'`)
  })

  it('paginação: limite, deslocamento e total', async () => {
    const p1 = await rank({ limite: 2 })
    expect(titulos(p1)).toEqual(['Obra Y', 'Obra X'])
    expect(Number(p1[0].total)).toBe(6)
    expect(titulos(await rank({ limite: 2, offset: 2 }))).toEqual(['Absolute Batman 1', 'Obra Z'])
    expect(await rank({ limite: 2, offset: 10 })).toEqual([])
  })

  it('capa: do catálogo público sempre; privada só se o feed já mostra o item a você', async () => {
    const hash = 'a'.repeat(64)
    await admin(`update itens set capa_url = 'pub/${hash}.jpg' where titulo = 'Obra X' and user_id = '${BETO}'`)
    await admin(`update itens set capa_url = '${CARLA}/privada.jpg' where titulo = 'Obra W' and user_id = '${CARLA}'`)
    let r = await rank()
    expect(r.find((l) => l.titulo === 'Obra X')!.capa_publica).toBe(`pub/${hash}.jpg`)
    expect(r.find((l) => l.titulo === 'Obra W')!.capa_item_id).toBeNull() // feed da Carla desligado
    await como(CARLA, () => db.query(`select feed_configurar(true)`))
    await admin(`update itens set lido_marcado_em = now() where titulo = 'Obra W'`)
    r = await rank()
    expect(r.find((l) => l.titulo === 'Obra W')!.capa_item_id).not.toBeNull()
    expect(r.find((l) => l.titulo === 'Obra W')!.capa_publica).toBeNull()
  })

  it('estado para as telas vazias, login obrigatório e parâmetros inválidos', async () => {
    const e = (await db.query<{ amigos: number; amigos_com_notas: number }>(`select * from ranking_amigos_estado()`)).rows[0]
    expect([Number(e.amigos), Number(e.amigos_com_notas)]).toEqual([5, 4]) // Beto, Carla, Edu, Fabi, Gui; Gui sem escopo
    await como(CAIO, async () => {
      const c = (await db.query<{ amigos: number; amigos_com_notas: number }>(`select * from ranking_amigos_estado()`)).rows[0]
      expect([Number(c.amigos), Number(c.amigos_com_notas)]).toEqual([0, 0])
    })
    expect(await erro(() => rank({ ordem: 'qualquer' }))).toMatch(/ordem_invalida/)
    expect(await erro(() => rank({ tipo: 'livro' }))).toMatch(/tipo_invalido/)
    await db.query(`select set_config('app.uid','',false)`)
    expect(await erro(() => rank())).toMatch(/nao_autenticado/)
    await db.query(`select set_config('app.uid','${U}',false)`)
  })

  it('migration: funções exigem login e a camada interna fica fechada', () => {
    const sql = readFileSync(path.join(PASTA, '0023_ranking_amigos.sql'), 'utf8')
    expect(sql).toMatch(/revoke all on all functions in schema privado/)
    for (const f of ['ranking_amigos(text, date, date, text, boolean, int, int)', 'ranking_amigos_estado()']) {
      expect(sql).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql).toContain(`grant execute on function ${f} to authenticated;`)
    }
  })
})

describe('spoiler na crítica (migration 0024)', () => {
  // Dono (Ana, U), amigo (Beto) e desconhecido (Caio). Beto escreve; Ana e o link público leem.
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const CHAVE = 'akira|1|manga'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object, id: string | null = null) =>
    (await db.query<{ id: string }>(`select item_salvar($1, $2::jsonb, '{}') id`, [id, JSON.stringify({ titulo: 'Akira 1', tipo: 'manga', estado: 'lido', prioridade: 0, obra_chave: CHAVE, ...extra })])).rows[0].id
  const spoilerDe = async (id: string) => (await db.query<{ s: boolean }>(`select critica_spoiler s from itens where id = $1`, [id])).rows[0].s
  const obra = async () => (await db.query<Record<string, unknown>>(`select * from obra_amigos($1)`, [CHAVE])).rows
  const feed = async () => (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows

  let itemBeto = ''
  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}') on conflict do nothing;
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos, feed_ativo) values
        ('${U}', 'ana', '{notas_criticas,lidos}', true), ('${OUTRO}', 'beto', '{notas_criticas,lidos,colecao}', true),
        ('${CAIO}', 'caio', '{notas_criticas,lidos}', true);
    `)
    const id = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [id])
  })

  it('a coluna nasce falsa: item e variante sem a chave não viram spoiler', async () => {
    const id = await salvar({ nota: 4, critica: 'normal' })
    expect(await spoilerDe(id)).toBe(false)
    const col = (await db.query<{ is_nullable: string; column_default: string }>(`select is_nullable, column_default from information_schema.columns where table_name = 'itens' and column_name = 'critica_spoiler'`)).rows[0]
    expect(col.is_nullable).toBe('NO')
    expect(col.column_default).toBe('false')
    await admin(`delete from itens where user_id = '${U}'`)
  })

  it('marcar e desmarcar persiste; chave ausente na edição mantém o valor', async () => {
    const id = await salvar({ nota: 4, critica: 'o final é triste', critica_spoiler: true })
    expect(await spoilerDe(id)).toBe(true)
    await salvar({ nota: 4, critica: 'o final é triste (editada)' }, id) // sem a chave: mantém
    expect(await spoilerDe(id)).toBe(true)
    await salvar({ nota: 4, critica: 'o final é triste', critica_spoiler: false }, id)
    expect(await spoilerDe(id)).toBe(false)
    await admin(`delete from itens where user_id = '${U}'`)
  })

  it('variante compartilha o flag com o principal, nos dois sentidos', async () => {
    const principal = await salvar({ nota: 4, critica: 'x' })
    const variante = await salvar({ titulo: 'Akira 1 (capa B)', nota: 4, critica: 'x', variante_de: principal })
    await salvar({ nota: 4, critica: 'x', critica_spoiler: true }, principal)
    expect(await spoilerDe(variante)).toBe(true)
    await salvar({ titulo: 'Akira 1 (capa B)', nota: 4, critica: 'x', variante_de: principal, critica_spoiler: false }, variante)
    expect(await spoilerDe(principal)).toBe(false)
    // variante nova herda o flag do principal ao vincular
    await salvar({ nota: 4, critica: 'x', critica_spoiler: true }, principal)
    const terceira = await salvar({ titulo: 'Akira 1 (capa C)', estado: 'lido', variante_de: principal })
    expect(await spoilerDe(terceira)).toBe(true)
    await admin(`delete from itens where user_id = '${U}'`)
  })

  it('obra_amigos devolve o flag junto com a crítica; sem crítica ou com crítica privada, o flag não sai', async () => {
    const id = await como(OUTRO, () => salvar({ nota: 5, critica: 'quem morre no fim', critica_spoiler: true }))
    itemBeto = id
    let [r] = await obra()
    expect(r.critica).toBe('quem morre no fim')
    expect(r.critica_spoiler).toBe(true)
    await como(OUTRO, () => salvar({ nota: 5, critica: 'quem morre no fim', critica_spoiler: false }, id))
    ;[r] = await obra()
    expect(r.critica_spoiler).toBe(false)
    await como(OUTRO, () => salvar({ nota: 5, critica: 'quem morre no fim', critica_spoiler: true, critica_privada: true }, id))
    ;[r] = await obra()
    expect(r.critica).toBeNull()
    expect(r.critica_spoiler).toBe(false) // crítica privada nunca sai, nem o flag
    await como(OUTRO, () => salvar({ nota: 5, critica: null, critica_spoiler: true, critica_privada: false }, id))
    ;[r] = await obra()
    expect(r.critica).toBeNull()
    expect(r.critica_spoiler).toBe(false) // spoiler sem crítica não vira cartão vazio
    await como(OUTRO, () => salvar({ nota: 5, critica: 'quem morre no fim', critica_spoiler: true }, id))
  })

  it('desconhecido não vê nada (o flag não abre porta)', async () => {
    await como(CAIO, async () => expect(await obra()).toEqual([]))
  })

  it('feed: o amigo vê o flag; o dono também (a tela o mostra normal com selo); escopo sem notas tira a crítica e o flag', async () => {
    const p = (await feed()).find((x) => x.item_id === itemBeto)!
    expect(p.critica).toBe('quem morre no fim')
    expect(p.critica_spoiler).toBe(true)
    expect(p.proprio).toBe(false)
    const meu = await como(OUTRO, async () => (await feed()).find((x) => x.item_id === itemBeto)!)
    expect(meu.proprio).toBe(true)
    expect(meu.critica_spoiler).toBe(true)
    await admin(`update perfis set escopo_amigos = '{lidos}' where user_id = '${OUTRO}'`)
    const sem = (await feed()).find((x) => x.item_id === itemBeto)!
    expect(sem.critica).toBeNull()
    expect(sem.critica_spoiler).toBe(false)
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos,colecao}' where user_id = '${OUTRO}'`)
  })

  it('feed: crítica sem spoiler continua devolvendo falso', async () => {
    await como(OUTRO, () => salvar({ nota: 3, critica: 'gostei', titulo: 'Outro dia', obra_chave: 'outro|1|manga' }))
    const p = (await feed()).find((x) => x.titulo === 'Outro dia')!
    expect(p.critica).toBe('gostei')
    expect(p.critica_spoiler).toBe(false)
  })

  it('vitrine (amigo e link público): o flag acompanha a crítica; sem notas_criticas ou privada, não sai', async () => {
    const itensDoBeto = async () => (await db.query<Record<string, unknown>>(`select * from amigo_itens('beto', 'colecao')`)).rows
    const achar = async () => (await itensDoBeto()).find((x) => x.id === itemBeto)!
    expect((await achar()).critica_spoiler).toBe(true)
    expect((await achar()).critica).toBe('quem morre no fim')
    // link público do Beto
    const token = (await como(OUTRO, () => db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,notas_criticas}'::text[]) t`))).rows[0].t
    const doLink = async () => (await db.query<Record<string, unknown>>(`select * from link_itens($1, 'colecao')`, [token])).rows.find((x) => x.id === itemBeto)!
    expect((await doLink()).critica_spoiler).toBe(true)
    // privada: some o texto e o flag
    await admin(`update itens set critica_privada = true where id = '${itemBeto}'`)
    expect((await doLink()).critica).toBeNull()
    expect((await doLink()).critica_spoiler).toBe(false)
    expect((await achar()).critica_spoiler).toBe(false)
    await admin(`update itens set critica_privada = false where id = '${itemBeto}'`)
    // link sem notas_criticas
    const tokenSem = (await como(OUTRO, () => db.query<{ t: string }>(`select compartilhamento_gerar('{colecao}'::text[]) t`))).rows[0].t
    const semNotas = (await db.query<Record<string, unknown>>(`select * from link_itens($1, 'colecao')`, [tokenSem])).rows.find((x) => x.id === itemBeto)!
    expect(semNotas.critica).toBeNull()
    expect(semNotas.critica_spoiler).toBe(false)
  })

  it('vitrine: crítica sem spoiler continua com o flag falso', async () => {
    const r = (await db.query<Record<string, unknown>>(`select * from amigo_itens('beto', 'colecao')`)).rows.find((x) => x.titulo === 'Outro dia')!
    expect(r.critica).toBe('gostei')
    expect(r.critica_spoiler).toBe(false)
  })

  it('migration: funções recriadas seguem fechadas para anônimo e a camada interna continua fechada', () => {
    const sql = readFileSync(path.join(PASTA, '0024_spoiler_na_critica.sql'), 'utf8')
    expect(sql).toMatch(/revoke all on all functions in schema privado/)
    for (const f of ['item_salvar(uuid, jsonb, uuid[])', 'obra_amigos(text, text)', 'feed_listar(int, timestamptz)']) {
      expect(sql).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql).toContain(`grant execute on function ${f} to authenticated;`)
    }
  })
})

describe('releitura e diário (migration 0025)', () => {
  // Ana (U) é a dona; Beto (OUTRO) é amigo dela; Caio não é amigo de ninguém.
  const CAIO = '77777777-7777-7777-7777-777777777777'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object, id: string | null = null) =>
    (await db.query<{ id: string }>(`select item_salvar($1, $2::jsonb, '{}') id`, [id, JSON.stringify({ titulo: 'Berserk 1', tipo: 'manga', estado: 'lido', prioridade: 0, ...extra })])).rows[0].id
  const leituras = async (item: string) =>
    (await db.query<{ id: string; lido_em: string; releitura: boolean }>(`select id, lido_em::text, releitura from leituras where item_id = $1 order by lido_em, criado_em, id`, [item])).rows
  const datas = async (item: string) => (await leituras(item)).map((l) => l.lido_em)
  const lidoEm = async (item: string) => (await db.query<{ d: string | null }>(`select lido_em::text d from itens where id = $1`, [item])).rows[0].d
  const adicionar = async (item: string, data: string) =>
    (await db.query<{ id: string }>(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, $3) returning id`, [item, U, data])).rows[0].id
  const feed = async () => (await db.query<Record<string, unknown>>(`select *, lido_em::text as lido_txt from feed_listar()`)).rows

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}') on conflict do nothing;
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos, feed_ativo) values
        ('${U}', 'ana', '{notas_criticas,lidos}', true), ('${OUTRO}', 'beto', '{notas_criticas,lidos}', true),
        ('${CAIO}', 'caio', '{notas_criticas,lidos}', true);
    `)
    const id = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [id])
  })

  it('backfill: copia o lido_em de cada item lido com data, sem duplicar variante nem inventar data', async () => {
    // Recria o estado "antes da 0025": itens lidos sem nenhuma leitura, e roda o mesmo INSERT do backfill.
    await admin(`
      alter table itens disable trigger trg_itens_leituras;
      alter table itens disable trigger trg_itens_lido_em;
      insert into itens(id, user_id, titulo, estado, lido_em) values
        ('a0000000-0000-0000-0000-000000000001', '${U}', 'Velho 1', 'lido', '2025-03-10'),
        ('a0000000-0000-0000-0000-000000000002', '${U}', 'Velho sem data', 'lido', null),
        ('a0000000-0000-0000-0000-000000000003', '${U}', 'So comprado', 'comprado', null);
      insert into itens(id, user_id, titulo, estado, lido_em, variante_de) values
        ('a0000000-0000-0000-0000-000000000004', '${U}', 'Velho 1 luxo', 'lido', '2025-03-10', 'a0000000-0000-0000-0000-000000000001');
      alter table itens enable trigger trg_itens_leituras;
      alter table itens enable trigger trg_itens_lido_em;
      insert into leituras (item_id, user_id, lido_em, criado_em)
      select i.id, i.user_id, i.lido_em, coalesce(i.lido_marcado_em, i.updated_at, now())
        from itens i
       where i.estado = 'lido' and i.lido_em is not null
         and i.id::text like 'a0000000%'
         and (i.variante_de is null
              or not exists (select 1 from itens p where p.id = i.variante_de and p.estado <> 'desejo'));
    `)
    expect(await datas('a0000000-0000-0000-0000-000000000001')).toEqual(['2025-03-10'])
    expect(await datas('a0000000-0000-0000-0000-000000000002')).toEqual([])
    expect(await datas('a0000000-0000-0000-0000-000000000003')).toEqual([])
    expect(await datas('a0000000-0000-0000-0000-000000000004')).toEqual([])
    // O texto do backfill na migration é o que acabou de rodar (mesma regra).
    const sql = readFileSync(path.join(PASTA, '0025_releitura_e_diario.sql'), 'utf8')
    expect(sql).toMatch(/insert into leituras \(item_id, user_id, lido_em, criado_em\)\s+select i\.id, i\.user_id, i\.lido_em/)
    expect((await db.query(`select 1 from leituras where releitura`)).rows).toHaveLength(0)
  })

  it('marcar como lido (item_salvar) cria a leitura com a data; sem data usa hoje; sair de lido apaga', async () => {
    const id = await salvar({ lido_em: '2026-01-05' })
    expect(await datas(id)).toEqual(['2026-01-05'])
    expect((await leituras(id))[0].releitura).toBe(false)
    const sp = await salvar({ titulo: 'Hoje', lido_em: null })
    const hoje = (await db.query<{ d: string }>(`select (now() at time zone 'America/Sao_Paulo')::date::text d`)).rows[0].d
    expect(await datas(sp)).toEqual([hoje])
    await salvar({ estado: 'comprado' }, id)
    expect(await datas(id)).toEqual([])
    expect(await lidoEm(id)).toBeNull()
  })

  it('editar o lido_em do item muda só a leitura mais recente', async () => {
    const id = await salvar({ titulo: 'Edita', lido_em: '2026-02-01' })
    await adicionar(id, '2026-06-01')
    expect(await lidoEm(id)).toBe('2026-06-01')
    await salvar({ titulo: 'Edita', lido_em: '2026-07-15' }, id)
    expect(await datas(id)).toEqual(['2026-02-01', '2026-07-15'])
    expect(await lidoEm(id)).toBe('2026-07-15')
  })

  it('itens.lido_em segue a leitura mais recente: adicionar, editar e remover', async () => {
    const id = await salvar({ titulo: 'Segue', lido_em: '2026-03-01' })
    const nova = await adicionar(id, '2026-09-01')
    expect(await lidoEm(id)).toBe('2026-09-01')
    // uma leitura antiga não muda a mais recente
    await adicionar(id, '2026-01-01')
    expect(await lidoEm(id)).toBe('2026-09-01')
    await db.query(`update leituras set lido_em = '2026-04-01' where id = $1`, [nova])
    expect(await lidoEm(id)).toBe('2026-04-01')
    await db.query(`delete from leituras where id = $1`, [nova])
    expect(await lidoEm(id)).toBe('2026-03-01')
    // apagar todas deixa o item lido, sem data
    await db.query(`delete from leituras where item_id = $1`, [id])
    expect(await lidoEm(id)).toBeNull()
    expect((await db.query<{ estado: string }>(`select estado from itens where id = $1`, [id])).rows[0].estado).toBe('lido')
  })

  it('releitura: a primeira leitura não é releitura, as seguintes são', async () => {
    const id = await salvar({ titulo: 'Rele', lido_em: '2026-01-10' })
    await adicionar(id, '2026-05-10')
    await adicionar(id, '2026-08-10')
    expect((await leituras(id)).map((l) => l.releitura)).toEqual([false, true, true])
  })

  it('variante: não tem leitura própria, herda a data do principal e vincular apaga as dela', async () => {
    const principal = await salvar({ titulo: 'Principal', lido_em: '2026-02-02' })
    const variante = await salvar({ titulo: 'Principal luxo', lido_em: '2026-02-02', variante_de: principal })
    expect(await datas(variante)).toEqual([])
    await adicionar(principal, '2026-10-10')
    expect(await lidoEm(principal)).toBe('2026-10-10')
    expect(await lidoEm(variante)).toBe('2026-10-10')
    await expect(adicionar(variante, '2026-11-01')).rejects.toThrow('leitura_em_variante')
    // item que tinha leituras e vira variante perde as dele
    const solto = await salvar({ titulo: 'Solto', lido_em: '2026-03-03' })
    expect(await datas(solto)).toEqual(['2026-03-03'])
    await salvar({ titulo: 'Solto', lido_em: '2026-03-03', variante_de: principal }, solto)
    expect(await datas(solto)).toEqual([])
  })

  it('só item lido e do próprio usuário recebe leitura', async () => {
    const comprado = await salvar({ titulo: 'Comprado', estado: 'comprado' })
    await expect(adicionar(comprado, '2026-01-01')).rejects.toThrow('item_nao_lido')
    await expect(adicionar('12345678-1234-1234-1234-123456789012', '2026-01-01')).rejects.toThrow('item_nao_encontrado')
  })

  it('RLS: cada pessoa vê e mexe só nas próprias leituras', async () => {
    const id = await salvar({ titulo: 'Privada', lido_em: '2026-04-04' })
    const antes = await datas(id)
    expect(antes).toEqual(['2026-04-04'])
    await como(OUTRO, async () => {
      expect(await datas(id)).toEqual([])
      // não consegue ler, editar, apagar nem criar leitura em item alheio
      expect((await db.query(`update leituras set lido_em = '2000-01-01' where item_id = $1 returning id`, [id])).rows).toHaveLength(0)
      expect((await db.query(`delete from leituras where item_id = $1 returning id`, [id])).rows).toHaveLength(0)
      await expect(db.query(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, '2026-04-05')`, [id, OUTRO])).rejects.toThrow('item_nao_encontrado')
      await expect(db.query(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, '2026-04-05')`, [id, U])).rejects.toThrow()
    })
    expect(await datas(id)).toEqual(['2026-04-04'])
  })

  it('apagar o item apaga as leituras; anônimo não lê a tabela', async () => {
    const id = await salvar({ titulo: 'Some', lido_em: '2026-04-04' })
    await db.query(`delete from itens where id = $1`, [id])
    expect((await db.query(`select 1 from leituras where item_id = $1`, [id])).rows).toHaveLength(0)
    await admin(`select 1`)
    expect((await db.query<{ p: boolean }>(`select has_table_privilege('anon', 'leituras', 'select') p`)).rows[0].p).toBe(false)
  })

  it('feed: a releitura vira "releu" para o amigo, uma vez por leitura, e a primeira continua "leu"', async () => {
    const id = await como(OUTRO, () => salvar({ titulo: 'Vinland 1', lido_em: '2026-05-01', nota: 4.5, critica: 'ótimo' }))
    const post = () => feed().then((r) => r.filter((x) => x.item_id === id))
    expect((await post()).map((p) => p.releitura)).toEqual([false])
    const rel = await como(OUTRO, async () => (await db.query<{ id: string }>(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, '2026-11-10') returning id`, [id, OUTRO])).rows[0].id)
    const posts = await post()
    expect(posts).toHaveLength(2)
    const releu = posts.find((p) => p.releitura)!
    expect(releu.leitura_id).toBe(rel)
    expect(releu.lido_txt).toBe('2026-11-10')
    expect(releu.nota).toBe('4.5')
    expect(releu.critica).toBe('ótimo')
    expect(releu.proprio).toBe(false)
    expect(posts.find((p) => !p.releitura)!.leitura_id).toBeNull()
    // editar a data da leitura não cria outro post
    await como(OUTRO, () => db.query(`update leituras set lido_em = '2026-11-11' where id = $1`, [rel]))
    expect(await post()).toHaveLength(2)
    expect((await post()).find((p) => p.releitura)!.lido_txt).toBe('2026-11-11')
    // o dono também vê os dois
    expect((await como(OUTRO, post)).filter((p) => p.proprio)).toHaveLength(2)
    // remover a leitura tira o post
    await como(OUTRO, () => db.query(`delete from leituras where id = $1`, [rel]))
    expect((await post()).map((p) => p.releitura)).toEqual([false])
  })

  it('feed: respeita interruptor, amizade, item oculto, escopo, privada e spoiler', async () => {
    const id = await como(OUTRO, () => salvar({ titulo: 'Monster 1', lido_em: '2026-05-01', nota: 5, critica: 'fim', critica_spoiler: true }))
    await como(OUTRO, () => adicionar2(id))
    const releu = async (uid: string) => (await como(uid, feed)).filter((x) => x.item_id === id && x.releitura)
    expect(await releu(U)).toHaveLength(1)
    expect((await releu(U))[0].critica_spoiler).toBe(true)
    // desconhecido não vê
    expect(await releu(CAIO)).toHaveLength(0)
    // interruptor desligado
    await admin(`update perfis set feed_ativo = false where user_id = '${OUTRO}'`)
    expect(await releu(U)).toHaveLength(0)
    await admin(`update perfis set feed_ativo = true where user_id = '${OUTRO}'`)
    expect(await releu(U)).toHaveLength(1)
    // sem notas_criticas no escopo: nada de nota/crítica, mas o post existe
    await admin(`update perfis set escopo_amigos = '{lidos}' where user_id = '${OUTRO}'`)
    const sem = (await releu(U))[0]
    expect(sem.nota).toBeNull()
    expect(sem.critica).toBeNull()
    expect(sem.critica_spoiler).toBe(false)
    await admin(`update perfis set escopo_amigos = '{notas_criticas,lidos}' where user_id = '${OUTRO}'`)
    // crítica privada
    await admin(`update itens set critica_privada = true where id = '${id}'`)
    expect((await releu(U))[0].critica).toBeNull()
    await admin(`update itens set critica_privada = false where id = '${id}'`)
    // item oculto no feed some junto com o "releu"
    await como(OUTRO, () => db.query(`select feed_ocultar($1, true)`, [id]))
    expect(await releu(U)).toHaveLength(0)
    await como(OUTRO, () => db.query(`select feed_ocultar($1, false)`, [id]))
    expect(await releu(U)).toHaveLength(1)
    // desfazer a amizade corta
    await admin(`update amizades set status = 'pendente'`)
    expect(await releu(U)).toHaveLength(0)
    await admin(`update amizades set status = 'aceita'`)
  })

  it('feed: releitura de um volume lido há mais de 90 dias aparece e dá para curtir; leitura antiga não vira post', async () => {
    const id = await como(OUTRO, () => salvar({ titulo: 'Antigo', lido_em: '2025-01-01' }))
    await admin(`update itens set lido_marcado_em = now() - interval '200 days' where id = '${id}'`)
    expect((await feed()).filter((x) => x.item_id === id)).toHaveLength(0)
    await expect(db.query(`select feed_curtir($1)`, [id])).rejects.toThrow('item_nao_encontrado')
    await como(OUTRO, () => adicionar2(id))
    expect((await feed()).filter((x) => x.item_id === id)).toHaveLength(1)
    await db.query(`select feed_curtir($1)`, [id])
    // uma releitura registrada há 100 dias já saiu do feed
    await admin(`
      alter table leituras disable trigger trg_leituras_imutaveis;
      update leituras set criado_em = now() - interval '100 days' where item_id = '${id}' and releitura;
      alter table leituras enable trigger trg_leituras_imutaveis;
    `)
    expect((await feed()).filter((x) => x.item_id === id)).toHaveLength(0)
  })

  it('ranking dos amigos: o filtro de período olha a leitura mais recente (a releitura move o volume de período)', async () => {
    const id = await como(OUTRO, () => salvar({ titulo: 'Rank Rele', obra_chave: 'rank-rele|1|manga', nota: 4, lido_em: '2025-03-01' }))
    const rank = async (desde: string, ate: string) =>
      (await db.query<{ titulo: string }>(`select titulo from ranking_amigos(null, $1::date, $2::date)`, [desde, ate])).rows.map((r) => r.titulo)
    expect(await rank('2025-01-01', '2025-12-31')).toContain('Rank Rele')
    expect(await rank('2026-01-01', '2026-12-31')).not.toContain('Rank Rele')
    await como(OUTRO, () => db.query(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, '2026-06-01')`, [id, OUTRO]))
    expect(await rank('2026-01-01', '2026-12-31')).toContain('Rank Rele')
    expect(await rank('2025-01-01', '2025-12-31')).not.toContain('Rank Rele')
  })

  it('migration: feed_listar segue fechada para anônimo, a tabela tem RLS e a camada interna continua fechada', () => {
    const sql = readFileSync(path.join(PASTA, '0025_releitura_e_diario.sql'), 'utf8')
    expect(sql).toMatch(/alter table leituras enable row level security/)
    expect(sql).toMatch(/revoke all on all functions in schema privado/)
    expect(sql).toContain('revoke all on function feed_listar(int, timestamptz) from public, anon;')
    expect(sql).toContain('grant execute on function feed_listar(int, timestamptz) to authenticated;')
  })

  async function adicionar2(id: string) {
    const uid = (await db.query<{ u: string }>(`select auth.uid()::text u`)).rows[0].u
    await db.query(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, '2026-11-12')`, [id, uid])
  }
})

describe('séries favoritas (migration 0026)', () => {
  // Ana (U) é a dona; Beto (OUTRO) é amigo dela; Caio não é amigo de ninguém.
  const CAIO = '66666666-6666-6666-6666-666666666666'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const HASH = 'a'.repeat(64)
  const mkSerie = async (nome: string, opts: { estado?: string; capa?: string | null; uid?: string } = {}) => {
    const uid = opts.uid ?? U
    const { rows } = await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values ($1, $2, 'hq') returning id`, [uid, nome])
    if (opts.estado !== 'nenhum') {
      await db.query(`insert into itens(user_id, serie_id, titulo, numero_volume, estado, capa_url) values ($1, $2, $3, 1, $4, $5)`, [
        uid,
        rows[0].id,
        `${nome} 1`,
        opts.estado ?? 'comprado',
        opts.capa === undefined ? `pub/${HASH}.jpg` : opts.capa,
      ])
    }
    return rows[0].id
  }
  const salvar = (ids: string[]) => db.query(`select favoritos_series_salvar($1::uuid[])`, [ids])
  const meus = async () => (await db.query<{ nome: string; posicao: number }>(`select nome, posicao from favoritos_series_meus()`)).rows
  const doAmigo = async (apelido: string) =>
    (await db.query<{ id: string; nome: string; capa: string | null; posicao: number }>(`select * from amigo_favoritos_series($1)`, [apelido])).rows
  const s: string[] = []
  let amizade = ''

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}') on conflict do nothing;
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos) values
        ('${U}', 'ana', '{series,colecao}'), ('${OUTRO}', 'beto', '{series}'), ('${CAIO}', 'caio', '{series}');
    `)
    amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    for (const nome of ['Berserk', 'Akira', 'Monster', 'Vagabond', 'Dragon Ball', 'Sem Volumes']) {
      s.push(await mkSerie(nome, nome === 'Sem Volumes' ? { estado: 'nenhum' } : {}))
    }
  })

  it('sem favoritos: nada aparece, para o dono nem para o amigo', async () => {
    expect(await meus()).toEqual([])
    await como(OUTRO, async () => expect(await doAmigo('ana')).toEqual([]))
  })

  it('escolhe, ordena e o amigo vê na mesma ordem, com o nome e a capa da vitrine', async () => {
    await salvar([s[2], s[0], s[1]])
    expect(await meus()).toEqual([
      { nome: 'Monster', posicao: 1 },
      { nome: 'Berserk', posicao: 2 },
      { nome: 'Akira', posicao: 3 },
    ])
    await como(OUTRO, async () => {
      const f = await doAmigo('ana')
      expect(f.map((x) => x.nome)).toEqual(['Monster', 'Berserk', 'Akira'])
      expect(f.map((x) => x.posicao)).toEqual([1, 2, 3])
      expect(f[0].capa).toBe(`pub/${HASH}.jpg`)
    })
  })

  it('reordenar e remover regrava a lista inteira numa operação só', async () => {
    await salvar([s[1], s[2], s[0]])
    expect((await meus()).map((x) => x.nome)).toEqual(['Akira', 'Monster', 'Berserk'])
    await salvar([s[0]])
    expect(await meus()).toEqual([{ nome: 'Berserk', posicao: 1 }])
    await salvar([])
    expect(await meus()).toEqual([])
  })

  it('o limite de 4 vale no banco: função, posição 5 e posição repetida são recusadas', async () => {
    await expect(salvar([s[0], s[1], s[2], s[3], s[4]])).rejects.toThrow('favoritos_limite')
    expect(await meus()).toEqual([])
    await salvar([s[0], s[1], s[2], s[3]])
    expect(await meus()).toHaveLength(4)
    // Inserção direta (RLS do dono): uma quinta série não cabe em nenhuma posição.
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 5)`, [U, s[4]])).rejects.toThrow()
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 4)`, [U, s[4]])).rejects.toThrow()
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 0)`, [U, s[4]])).rejects.toThrow()
    expect(await meus()).toHaveLength(4)
  })

  it('a mesma série não entra duas vezes', async () => {
    await expect(salvar([s[0], s[0]])).rejects.toThrow('favoritos_repetido')
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) select $1, serie_id, 1 from favoritos where user_id = $1 limit 1`, [U])).rejects.toThrow()
  })

  it('trocar a ordem por update direto funciona (a posição é conferida no fim do comando)', async () => {
    await salvar([s[0], s[1]])
    await db.query(`update favoritos set posicao = case posicao when 1 then 2 else 1 end where user_id = $1`, [U])
    expect((await meus()).map((x) => x.nome)).toEqual(['Akira', 'Berserk'])
  })

  it('só séries da própria coleção: de outra pessoa ou inexistente é recusado', async () => {
    const doBeto = await como(OUTRO, () => mkSerieComo(OUTRO, 'Do Beto'))
    await expect(salvar([doBeto])).rejects.toThrow('serie_nao_encontrada')
    await expect(salvar(['33333333-3333-3333-3333-333333333333'])).rejects.toThrow('serie_nao_encontrada')
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 4)`, [U, doBeto])).rejects.toThrow('serie_nao_encontrada')
    // Nem pondo o user_id do Beto: a RLS do dono barra.
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 4)`, [OUTRO, doBeto])).rejects.toThrow()
    expect((await meus()).map((x) => x.nome)).toEqual(['Akira', 'Berserk'])
  })
  const mkSerieComo = (uid: string, nome: string) => mkSerie(nome, { uid })

  it('RLS do dono: ninguém lê nem altera os favoritos de outra pessoa pela tabela', async () => {
    await como(OUTRO, async () => {
      expect((await db.query(`select * from favoritos`)).rows).toHaveLength(0)
      expect((await meus())).toEqual([])
      await db.query(`delete from favoritos`)
      await db.query(`update favoritos set posicao = 3`)
    })
    expect(await meus()).toHaveLength(2)
    // O Beto salvando a lista dele não mexe na da Ana.
    await como(OUTRO, async () => {
      const b = await mkSerieComo(OUTRO, 'Outra do Beto')
      await salvar([b])
      expect((await meus()).map((x) => x.nome)).toEqual(['Outra do Beto'])
    })
    expect((await meus()).map((x) => x.nome)).toEqual(['Akira', 'Berserk'])
  })

  it('quem não é amigo (e quem só pediu) não vê; sem login também não', async () => {
    await como(CAIO, async () => expect(await doAmigo('ana')).toEqual([]))
    await como(CAIO, async () => {
      await db.query(`select amizade_solicitar('ana')`)
      expect(await doAmigo('ana')).toEqual([])
    })
    await admin(`delete from amizades where solicitante = '${CAIO}'`)
    await db.query(`select set_config('app.uid','',false)`)
    expect(await doAmigo('ana')).toEqual([])
    await db.query(`select set_config('app.uid','${U}',false)`)
    // A amizade vale nos dois sentidos: a Ana vê o que o Beto escolheu; a Caio, nada.
    expect((await doAmigo('beto')).map((x) => x.nome)).toEqual(['Outra do Beto'])
    await como(CAIO, async () => expect(await doAmigo('beto')).toEqual([]))
  })

  it('amizade desfeita: o acesso some na hora e volta se refizerem; os favoritos ficam guardados', async () => {
    await db.query(`select amizade_desfazer($1)`, [amizade])
    await como(OUTRO, async () => expect(await doAmigo('ana')).toEqual([]))
    expect(await meus()).toHaveLength(2)
    amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    await como(OUTRO, async () => expect((await doAmigo('ana')).map((x) => x.nome)).toEqual(['Akira', 'Berserk']))
  })

  it('o amigo só vê com a seção "séries" liberada; sem ela, vazio', async () => {
    await admin(`update perfis set escopo_amigos = '{colecao,lidos}' where user_id = '${U}'`)
    await como(OUTRO, async () => expect(await doAmigo('ana')).toEqual([]))
    await admin(`update perfis set escopo_amigos = '{series}' where user_id = '${U}'`)
    await como(OUTRO, async () => expect(await doAmigo('ana')).toHaveLength(2))
  })

  it('série só com desejos some para o amigo, mas o dono continua vendo; capa privada sai sem a pasta do dono', async () => {
    const soDesejo = await mkSerie('Só Desejo', { estado: 'desejo' })
    const privada = await mkSerie('Capa Privada', { capa: `${U}/11111111-2222-3333-4444-555555555555-1700000000000.jpg` })
    await salvar([soDesejo, privada])
    expect((await meus()).map((x) => x.nome)).toEqual(['Só Desejo', 'Capa Privada'])
    await como(OUTRO, async () => {
      const f = await doAmigo('ana')
      expect(f.map((x) => x.nome)).toEqual(['Capa Privada'])
      expect(f[0].capa).toBe('11111111-2222-3333-4444-555555555555-1700000000000.jpg')
      expect(f[0].capa).not.toContain(U)
    })
  })

  it('série sem nenhum volume possuído (só criada) não aparece para o amigo', async () => {
    await salvar([s[5], s[0]])
    await como(OUTRO, async () => expect((await doAmigo('ana')).map((x) => x.nome)).toEqual(['Berserk']))
  })

  it('só nome, tipo e capa saem: nota e crítica da série nunca vazam', async () => {
    await db.query(`update series set nota = 5, critica = 'segredo', critica_privada = true where id = $1`, [s[0]])
    await como(OUTRO, async () => {
      const { rows } = await db.query<Record<string, unknown>>(`select * from amigo_favoritos_series('ana')`)
      expect(Object.keys(rows[0]).sort()).toEqual(['capa', 'id', 'nome', 'posicao', 'tipo'])
      expect(JSON.stringify(rows)).not.toContain('segredo')
    })
  })

  it('candidatas: só as minhas séries com volume possuído, em ordem alfabética, com a capa completa', async () => {
    const { rows } = await db.query<{ nome: string; capa: string | null }>(`select nome, capa from favoritos_series_candidatas()`)
    const nomes = rows.map((r) => r.nome)
    expect(nomes).toEqual([...nomes].sort((a, b) => a.localeCompare(b, 'pt', { sensitivity: 'base' })))
    expect(nomes).toContain('Berserk')
    expect(nomes).not.toContain('Sem Volumes')
    expect(nomes).not.toContain('Só Desejo')
    expect(nomes).not.toContain('Do Beto')
    expect(rows.find((r) => r.nome === 'Capa Privada')?.capa).toBe(`${U}/11111111-2222-3333-4444-555555555555-1700000000000.jpg`)
  })

  it('apagar a série tira dos favoritos', async () => {
    await salvar([s[0], s[1]])
    await db.query(`delete from series where id = $1`, [s[1]])
    expect((await meus()).map((x) => x.nome)).toEqual(['Berserk'])
  })
})

describe('favoritos com volumes avulsos (migration 0036)', () => {
  // Ana (U) é a dona; Beto (OUTRO) é amigo dela; Caio não é amigo de ninguém.
  const CAIO = '66666666-6666-6666-6666-666666666666'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const HASH = 'b'.repeat(64)
  const PRIVADA = `${U}/11111111-2222-3333-4444-555555555555-1700000000000.jpg`
  const mkSerie = async (nome: string, uid = U) => {
    const { rows } = await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values ($1, $2, 'hq') returning id`, [uid, nome])
    await db.query(`insert into itens(user_id, serie_id, titulo, numero_volume, estado, capa_url) values ($1, $2, $3, 1, 'comprado', $4)`, [uid, rows[0].id, `${nome} 1`, `pub/${HASH}.jpg`])
    return rows[0].id
  }
  const mkAvulso = async (titulo: string, opts: { estado?: string; capa?: string | null; uid?: string; serie?: string | null; variante?: string | null } = {}) => {
    const { rows } = await db.query<{ id: string }>(
      `insert into itens(user_id, serie_id, titulo, estado, capa_url, tipo, variante_de) values ($1, $2, $3, $4, $5, 'hq', $6) returning id`,
      [opts.uid ?? U, opts.serie ?? null, titulo, opts.estado ?? 'comprado', opts.capa === undefined ? `pub/${HASH}.jpg` : opts.capa, opts.variante ?? null]
    )
    return rows[0].id
  }
  type Fav = { tipo: 'serie' | 'item'; id: string }
  const salvar = (lista: Fav[]) => db.query(`select favoritos_salvar($1::jsonb)`, [JSON.stringify(lista)])
  const meus = async () => (await db.query<{ origem: string; nome: string; posicao: number }>(`select origem, nome, posicao from favoritos_meus()`)).rows
  const doAmigo = async (apelido: string) =>
    (await db.query<{ origem: string; id: string; nome: string; capa: string | null; posicao: number }>(`select * from amigo_favoritos($1)`, [apelido])).rows
  const nomes = (l: { nome: string }[]) => l.map((x) => x.nome)
  let amizade = ''
  const s: string[] = []
  const a: string[] = []

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}') on conflict do nothing;
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos) values
        ('${U}', 'ana', '{series,colecao}'), ('${OUTRO}', 'beto', '{series,colecao}'), ('${CAIO}', 'caio', '{series,colecao}');
    `)
    amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    for (const nome of ['Berserk', 'Akira', 'Monster']) s.push(await mkSerie(nome))
    a.push(await mkAvulso('Batman: Silêncio 2'))
    a.push(await mkAvulso('Maus'))
    a.push(await mkAvulso('Watchmen', { estado: 'lido', capa: PRIVADA }))
    a.push(await mkAvulso('Persépolis'))
    a.push(await mkAvulso('Quero Muito', { estado: 'desejo' }))
  })

  it('mistura série e avulso, na ordem; o amigo vê igual, com o tipo de cada um', async () => {
    await salvar([{ tipo: 'item', id: a[0] }, { tipo: 'serie', id: s[0] }, { tipo: 'item', id: a[2] }])
    expect(await meus()).toEqual([
      { origem: 'avulso', nome: 'Batman: Silêncio 2', posicao: 1 },
      { origem: 'serie', nome: 'Berserk', posicao: 2 },
      { origem: 'avulso', nome: 'Watchmen', posicao: 3 },
    ])
    await como(OUTRO, async () => {
      const f = await doAmigo('ana')
      expect(f.map((x) => [x.origem, x.nome, x.posicao])).toEqual([['avulso', 'Batman: Silêncio 2', 1], ['serie', 'Berserk', 2], ['avulso', 'Watchmen', 3]])
      expect(f[0].capa).toBe(`pub/${HASH}.jpg`)
      // Capa privada: só o arquivo, sem a pasta do dono.
      expect(f[2].capa).toBe('11111111-2222-3333-4444-555555555555-1700000000000.jpg')
      expect(f[2].capa).not.toContain(U)
    })
  })

  it('o limite de 4 vale no total, na função e no banco', async () => {
    await expect(salvar([{ tipo: 'serie', id: s[0] }, { tipo: 'serie', id: s[1] }, { tipo: 'item', id: a[0] }, { tipo: 'item', id: a[1] }, { tipo: 'item', id: a[2] }])).rejects.toThrow('favoritos_limite')
    await salvar([{ tipo: 'serie', id: s[0] }, { tipo: 'serie', id: s[1] }, { tipo: 'item', id: a[0] }, { tipo: 'item', id: a[1] }])
    expect(await meus()).toHaveLength(4)
    // Inserção direta (RLS do dono): nem avulso nem série cabem em uma quinta linha.
    await expect(db.query(`insert into favoritos(user_id, item_id, posicao) values ($1, $2, 5)`, [U, a[2]])).rejects.toThrow()
    await expect(db.query(`insert into favoritos(user_id, item_id, posicao) values ($1, $2, 4)`, [U, a[2]])).rejects.toThrow()
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 3)`, [U, s[2]])).rejects.toThrow()
    expect(await meus()).toHaveLength(4)
  })

  it('cada linha é série OU item, nunca os dois nem nenhum; repetido é recusado', async () => {
    await salvar([{ tipo: 'serie', id: s[0] }])
    await expect(db.query(`insert into favoritos(user_id, serie_id, item_id, posicao) values ($1, $2, $3, 2)`, [U, s[1], a[0]])).rejects.toThrow()
    await expect(db.query(`insert into favoritos(user_id, posicao) values ($1, 2)`, [U])).rejects.toThrow()
    await expect(salvar([{ tipo: 'item', id: a[0] }, { tipo: 'item', id: a[0] }])).rejects.toThrow('favoritos_repetido')
    await expect(db.query(`insert into favoritos(user_id, serie_id, posicao) values ($1, $2, 2)`, [U, s[0]])).rejects.toThrow()
    await salvar([{ tipo: 'item', id: a[0] }])
    await expect(db.query(`insert into favoritos(user_id, item_id, posicao) values ($1, $2, 2)`, [U, a[0]])).rejects.toThrow()
  })

  it('lista malformada é recusada sem gravar nada', async () => {
    await salvar([{ tipo: 'item', id: a[0] }])
    for (const ruim of ['{"tipo":"item"}', '"x"', '[{"tipo":"livro","id":"' + a[0] + '"}]', '[{"tipo":"item","id":"nao-e-uuid"}]', '[1]', '[{"tipo":"item"}]']) {
      await expect(db.query(`select favoritos_salvar($1::jsonb)`, [ruim])).rejects.toThrow('favoritos_invalido')
    }
    expect(await meus()).toEqual([{ origem: 'avulso', nome: 'Batman: Silêncio 2', posicao: 1 }])
    await db.query(`select favoritos_salvar(null)`)
    expect(await meus()).toEqual([])
  })

  it('só avulso da própria coleção, possuído e sem série: desejo, item de série, variante e item de outro são recusados', async () => {
    const comSerie = await mkAvulso('Tem Série', { serie: s[1] })
    const variante = await mkAvulso('Variante do Maus', { variante: a[1] })
    const doBeto = await como(OUTRO, () => mkAvulso('Do Beto', { uid: OUTRO }))
    for (const id of [a[4], comSerie, variante, doBeto, '33333333-3333-3333-3333-333333333333']) {
      await expect(salvar([{ tipo: 'item', id }])).rejects.toThrow('item_nao_elegivel')
      await expect(db.query(`insert into favoritos(user_id, item_id, posicao) values ($1, $2, 1)`, [U, id])).rejects.toThrow('item_nao_elegivel')
    }
    await expect(db.query(`insert into favoritos(user_id, item_id, posicao) values ($1, $2, 1)`, [OUTRO, doBeto])).rejects.toThrow()
    // Série do Beto continua recusada.
    await expect(salvar([{ tipo: 'serie', id: await como(OUTRO, () => mkSerie('Série do Beto', OUTRO)) }])).rejects.toThrow('serie_nao_encontrada')
    expect(await meus()).toEqual([])
  })

  it('o item deixa de ser elegível depois (vira desejo, entra numa série, vira variante): sai dos favoritos na hora', async () => {
    await salvar([{ tipo: 'item', id: a[0] }, { tipo: 'item', id: a[1] }, { tipo: 'item', id: a[3] }, { tipo: 'serie', id: s[0] }])
    await db.query(`update itens set estado = 'desejo' where id = $1`, [a[0]])
    await db.query(`update itens set serie_id = $2 where id = $1`, [a[1], s[2]])
    await db.query(`update itens set variante_de = $2 where id = $1`, [a[3], a[2]])
    expect(await meus()).toEqual([{ origem: 'serie', nome: 'Berserk', posicao: 4 }])
    // Os avulsos mudaram de volta: não voltam sozinhos.
    await db.query(`update itens set estado = 'comprado' where id = $1`, [a[0]])
    await db.query(`update itens set serie_id = null where id = $1`, [a[1]])
    await db.query(`update itens set variante_de = null where id = $1`, [a[3]])
    expect(await meus()).toHaveLength(1)
  })

  it('lido continua elegível (comprado ou lido); apagar o item tira dos favoritos', async () => {
    await salvar([{ tipo: 'item', id: a[2] }, { tipo: 'item', id: a[3] }])
    await db.query(`update itens set estado = 'comprado' where id = $1`, [a[2]])
    expect(await meus()).toHaveLength(2)
    await db.query(`delete from itens where id = $1`, [a[3]])
    expect(nomes(await meus())).toEqual(['Watchmen'])
    a[3] = await mkAvulso('Persépolis')
  })

  it('candidatos: minhas séries com volume possuído e meus avulsos possuídos, em ordem alfabética; sem desejo, variante, série ou dos outros', async () => {
    const { rows } = await db.query<{ origem: string; nome: string; capa: string | null }>(`select origem, nome, capa from favoritos_candidatos()`)
    const n = rows.map((r) => r.nome)
    expect(n).toEqual([...n].sort((x, y) => x.localeCompare(y, 'pt', { sensitivity: 'base' })))
    expect(rows.find((r) => r.nome === 'Berserk')?.origem).toBe('serie')
    expect(rows.find((r) => r.nome === 'Maus')?.origem).toBe('avulso')
    expect(rows.find((r) => r.nome === 'Watchmen')?.capa).toBe(PRIVADA)
    for (const fora of ['Quero Muito', 'Tem Série', 'Variante do Maus', 'Do Beto', 'Série do Beto', 'Berserk 1']) expect(n).not.toContain(fora)
  })

  it('visibilidade: o avulso segue a seção "colecao" e a série segue "series"; sem a seção, nada vaza', async () => {
    await salvar([{ tipo: 'item', id: a[0] }, { tipo: 'serie', id: s[0] }, { tipo: 'item', id: a[2] }])
    const ver = async (escopo: string) => {
      await admin(`update perfis set escopo_amigos = '${escopo}' where user_id = '${U}'`)
      return como(OUTRO, async () => nomes(await doAmigo('ana')))
    }
    expect(await ver('{series,colecao}')).toEqual(['Batman: Silêncio 2', 'Berserk', 'Watchmen'])
    expect(await ver('{series}')).toEqual(['Berserk'])
    expect(await ver('{colecao}')).toEqual(['Batman: Silêncio 2', 'Watchmen'])
    expect(await ver('{lidos,desejos,ranking,notas_criticas}')).toEqual([])
    expect(await ver('{}')).toEqual([])
    // O dono continua vendo tudo, qualquer que seja o escopo.
    expect(await meus()).toHaveLength(3)
    await admin(`update perfis set escopo_amigos = '{series,colecao}' where user_id = '${U}'`)
  })

  it('quem não é amigo, quem só pediu e quem saiu da amizade não veem; sem login também não', async () => {
    await como(CAIO, async () => expect(await doAmigo('ana')).toEqual([]))
    await como(CAIO, async () => {
      await db.query(`select amizade_solicitar('ana')`)
      expect(await doAmigo('ana')).toEqual([])
    })
    await admin(`delete from amizades where solicitante = '${CAIO}'`)
    await db.query(`select set_config('app.uid','',false)`)
    expect(await doAmigo('ana')).toEqual([])
    await db.query(`select set_config('app.uid','${U}',false)`)
    // Ex-amigo: some na hora e volta se refizerem a amizade; os favoritos ficam guardados.
    await db.query(`select amizade_desfazer($1)`, [amizade])
    await como(OUTRO, async () => expect(await doAmigo('ana')).toEqual([]))
    expect(await meus()).toHaveLength(3)
    amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    await como(OUTRO, async () => expect(await doAmigo('ana')).toHaveLength(3))
  })

  it('o avulso que o amigo não pode mais ver (virou desejo) não aparece, e a capa privada dele não sai', async () => {
    await db.query(`update itens set estado = 'desejo' where id = $1`, [a[2]])
    await como(OUTRO, async () => expect(nomes(await doAmigo('ana'))).toEqual(['Batman: Silêncio 2', 'Berserk']))
    await db.query(`update itens set estado = 'lido' where id = $1`, [a[2]])
  })

  it('só origem, id, nome, tipo, capa e posição saem: nota e crítica nunca vazam', async () => {
    await salvar([{ tipo: 'item', id: a[2] }, { tipo: 'serie', id: s[0] }])
    await db.query(`update itens set nota = 5, critica = 'segredo do item', critica_privada = true where id = $1`, [a[2]])
    await db.query(`update series set nota = 5, critica = 'segredo da série', critica_privada = true where id = $1`, [s[0]])
    await como(OUTRO, async () => {
      const { rows } = await db.query<Record<string, unknown>>(`select * from amigo_favoritos('ana')`)
      expect(rows).toHaveLength(2)
      expect(Object.keys(rows[0]).sort()).toEqual(['capa', 'id', 'nome', 'origem', 'posicao', 'tipo'])
      expect(JSON.stringify(rows)).not.toContain('segredo')
    })
  })

  it('RLS do dono: ninguém lê nem altera os favoritos de outra pessoa pela tabela; cada um salva a sua lista', async () => {
    await como(OUTRO, async () => {
      expect((await db.query(`select * from favoritos`)).rows).toHaveLength(0)
      expect(await meus()).toEqual([])
      await db.query(`delete from favoritos`)
      await db.query(`update favoritos set posicao = 3`)
      await salvar([{ tipo: 'item', id: await mkAvulso('Avulso do Beto', { uid: OUTRO }) }])
      expect(nomes(await meus())).toEqual(['Avulso do Beto'])
    })
    expect(await meus()).toHaveLength(2)
    expect(nomes(await doAmigo('beto'))).toEqual(['Avulso do Beto'])
  })

  it('reordenar por update direto funciona (a posição é conferida no fim do comando)', async () => {
    await salvar([{ tipo: 'item', id: a[0] }, { tipo: 'serie', id: s[0] }])
    await db.query(`update favoritos set posicao = case posicao when 1 then 2 else 1 end where user_id = $1`, [U])
    expect(nomes(await meus())).toEqual(['Berserk', 'Batman: Silêncio 2'])
  })

  describe('compatibilidade com o app antigo (funções favoritos_series_*)', () => {
    const salvarSeries = (ids: string[]) => db.query(`select favoritos_series_salvar($1::uuid[])`, [ids])
    const meusSeries = async () => (await db.query<{ nome: string; posicao: number }>(`select nome, posicao from favoritos_series_meus()`)).rows
    const seriesDoAmigo = async (apelido: string) => (await db.query<{ nome: string }>(`select nome from amigo_favoritos_series($1)`, [apelido])).rows.map((x) => x.nome)

    it('o app antigo só enxerga as séries, no amigo e no dono', async () => {
      await salvar([{ tipo: 'item', id: a[0] }, { tipo: 'serie', id: s[1] }, { tipo: 'item', id: a[1] }, { tipo: 'serie', id: s[0] }])
      expect(await meusSeries()).toEqual([{ nome: 'Akira', posicao: 2 }, { nome: 'Berserk', posicao: 4 }])
      await como(OUTRO, async () => expect(await seriesDoAmigo('ana')).toEqual(['Akira', 'Berserk']))
    })

    it('o app antigo salva só as séries e os avulsos ficam guardados, depois delas', async () => {
      await salvarSeries([s[2]])
      expect(await meus()).toEqual([
        { origem: 'serie', nome: 'Monster', posicao: 1 },
        { origem: 'avulso', nome: 'Batman: Silêncio 2', posicao: 2 },
        { origem: 'avulso', nome: 'Maus', posicao: 3 },
      ])
    })

    it('se as séries mais os avulsos guardados passam de 4, recusa sem apagar nada', async () => {
      await expect(salvarSeries([s[0], s[1], s[2]])).rejects.toThrow('favoritos_limite')
      expect(await meus()).toHaveLength(3)
      await expect(salvarSeries([s[0], s[0]])).rejects.toThrow('favoritos_repetido')
      await expect(salvarSeries([s[0], '33333333-3333-3333-3333-333333333333'])).rejects.toThrow('serie_nao_encontrada')
      await salvarSeries([s[0], s[1]])
      expect(await meus()).toHaveLength(4)
    })

    it('sem avulsos o comportamento é o de sempre: lista vazia limpa', async () => {
      await salvar([])
      await salvarSeries([s[1], s[0]])
      expect(await meusSeries()).toEqual([{ nome: 'Akira', posicao: 1 }, { nome: 'Berserk', posicao: 2 }])
      await salvarSeries([])
      expect(await meus()).toEqual([])
    })
  })
})

describe('favoritos do cenário real (4 mistos) no perfil do amigo e no link público (migration 0037)', () => {
  // Ana (U) é a dona: 2 séries e 2 volumes únicos favoritos, em ordem misturada. Beto (OUTRO) é amigo aceito dela.
  const PADRAO = ['colecao', 'series', 'lidos', 'notas_criticas']
  const HASH = 'd'.repeat(64)
  const ARQ_AVULSO = '22222222-3333-4444-5555-666666666666-1700000000000.jpg'
  const ARQ_SERIE = '33333333-4444-5555-6666-777777777777-1700000000001.jpg'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const comoAnon = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','',false)`)
    await db.query(`reset role`)
    await db.query(`set role anon`)
    try {
      return await fn()
    } finally {
      await db.query(`reset role`)
      await db.query(`set role authenticated`)
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  type Linha = { origem: string; id: string; nome: string; tipo: string; capa: string | null; posicao: number }
  const doAmigo = async () => (await db.query<Linha>(`select * from amigo_favoritos('ana')`)).rows
  const doLink = async (token: string) => (await db.query<Linha>(`select * from link_favoritos($1)`, [token])).rows
  const gerar = async (escopo: string[]) => (await db.query<{ t: string }>(`select compartilhamento_gerar($1::text[]) t`, [escopo])).rows[0].t
  const resumo = (l: Linha[]) => l.map((x) => `${x.posicao}:${x.origem}:${x.nome}`)
  const TODOS = ['1:avulso:Maus', '2:serie:Berserk', '3:avulso:Watchmen', '4:serie:Akira']
  const SO_SERIES = ['2:serie:Berserk', '4:serie:Akira']
  const SO_AVULSOS = ['1:avulso:Maus', '3:avulso:Watchmen']
  const ids: { berserk: string; akira: string; maus: string; watchmen: string } = { berserk: '', akira: '', maus: '', watchmen: '' }

  beforeAll(async () => {
    await admin(`
      grant usage on schema public to anon;
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
    `)
    // Sem `escopo_amigos`: vale o padrão do banco (a configuração de quem nunca mexeu em "Compartilhamento").
    await admin(`insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto');`)
    const amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])

    const mkSerie = async (nome: string, capa: string) => {
      const { rows } = await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values ($1, $2, 'manga') returning id`, [U, nome])
      await db.query(`insert into itens(user_id, serie_id, titulo, numero_volume, estado, capa_url, tipo, preco, loja) values ($1, $2, $3, 1, 'comprado', $4, 'manga', 49.9, 'Amazon')`, [U, rows[0].id, `${nome} 1`, capa])
      return rows[0].id
    }
    const mkAvulso = async (titulo: string, estado: string, capa: string) =>
      (await db.query<{ id: string }>(
        `insert into itens(user_id, titulo, estado, capa_url, tipo, nota, critica, preco, loja) values ($1, $2, $3, $4, 'hq', 4.5, 'crítica secreta', 79.9, 'Loja Secreta') returning id`,
        [U, titulo, estado, capa]
      )).rows[0].id
    ids.berserk = await mkSerie('Berserk', `${U}/${ARQ_SERIE}`)
    ids.akira = await mkSerie('Akira', `pub/${HASH}.jpg`)
    ids.maus = await mkAvulso('Maus', 'comprado', `pub/${HASH}.jpg`)
    ids.watchmen = await mkAvulso('Watchmen', 'lido', `${U}/${ARQ_AVULSO}`)
    await db.query(`select favoritos_salvar($1::jsonb)`, [JSON.stringify([
      { tipo: 'item', id: ids.maus }, { tipo: 'serie', id: ids.berserk }, { tipo: 'item', id: ids.watchmen }, { tipo: 'serie', id: ids.akira },
    ])])
  })

  describe('perfil do amigo (amigo_favoritos) com o cenário do Julian', () => {
    it('o escopo padrão do banco é colecao, series, lidos e notas_criticas', async () => {
      const { rows } = await db.query<{ escopo_amigos: string[] }>(`select escopo_amigos from perfis where user_id = $1`, [U])
      expect([...rows[0].escopo_amigos].sort()).toEqual([...PADRAO].sort())
    })

    it('com o escopo padrão e amizade aceita, o amigo recebe os 4, na ordem, com o tipo de cada um', async () => {
      await como(OUTRO, async () => {
        const f = await doAmigo()
        expect(resumo(f)).toEqual(TODOS)
        expect(f.map((x) => x.id)).toEqual([ids.maus, ids.berserk, ids.watchmen, ids.akira])
        expect(f.map((x) => x.tipo)).toEqual(['hq', 'manga', 'hq', 'manga'])
        // Capa no formato da vitrine: pública `pub/…`; privada só o arquivo, sem a pasta do dono.
        expect(f.map((x) => x.capa)).toEqual([`pub/${HASH}.jpg`, ARQ_SERIE, ARQ_AVULSO, `pub/${HASH}.jpg`])
        expect(JSON.stringify(f)).not.toContain(U)
      })
    })

    it('sem a seção "Coleção" some só o avulso; sem "Séries" somem só as séries', async () => {
      const ver = async (escopo: string) => {
        await admin(`update perfis set escopo_amigos = '${escopo}' where user_id = '${U}'`)
        return como(OUTRO, async () => resumo(await doAmigo()))
      }
      expect(await ver('{series,lidos,notas_criticas}')).toEqual(SO_SERIES)
      expect(await ver('{colecao,lidos,notas_criticas}')).toEqual(SO_AVULSOS)
      expect(await ver('{lidos,notas_criticas}')).toEqual([])
      expect(await ver('{colecao,series,lidos,notas_criticas}')).toEqual(TODOS)
      await admin(`update perfis set escopo_amigos = default where user_id = '${U}'`)
      await como(OUTRO, async () => expect(resumo(await doAmigo())).toEqual(TODOS))
    })

    it('o apelido chega do jeito que está na URL: caixa diferente e espaços não atrapalham', async () => {
      await como(OUTRO, async () => {
        for (const url of ['ANA', 'Ana', ' ana ']) {
          expect(resumo((await db.query<Linha>(`select * from amigo_favoritos($1)`, [url])).rows)).toEqual(TODOS)
        }
      })
    })

    it('a faixa depende só de `amigo_favoritos`: o layout lê o resumo e os favoritos com o mesmo apelido', async () => {
      await como(OUTRO, async () => {
        const r = (await db.query<{ r: { escopo: string[] } }>(`select amigo_resumo('ana') r`)).rows[0].r
        expect([...r.escopo].sort()).toEqual([...PADRAO].sort())
      })
    })
  })

  describe('link público (link_favoritos)', () => {
    it('com todas as seções: os 4, na ordem, no formato da vitrine; só origem, id, nome, tipo, capa e posição saem', async () => {
      const token = await gerar(['colecao', 'series', 'lidos', 'notas_criticas'])
      const f = await comoAnon(() => doLink(token))
      expect(resumo(f)).toEqual(TODOS)
      expect(f.map((x) => x.id)).toEqual([ids.maus, ids.berserk, ids.watchmen, ids.akira])
      expect(f.map((x) => x.capa)).toEqual([`pub/${HASH}.jpg`, ARQ_SERIE, ARQ_AVULSO, `pub/${HASH}.jpg`])
      const { rows } = await db.query<Record<string, unknown>>(`select * from link_favoritos($1)`, [token])
      expect(Object.keys(rows[0]).sort()).toEqual(['capa', 'id', 'nome', 'origem', 'posicao', 'tipo'])
      const texto = JSON.stringify(rows)
      for (const segredo of ['secreta', 'Secreta', 'Amazon', '79.9', '49.9', '4.5', U]) expect(texto).not.toContain(segredo)
    })

    it('segue o escopo do link, não o dos amigos: sem "colecao" some só o avulso; sem "series" somem só as séries', async () => {
      // O escopo dos amigos é o padrão (tem tudo); o do link manda sozinho.
      expect(resumo(await doLink(await gerar(['series', 'lidos'])))).toEqual(SO_SERIES)
      expect(resumo(await doLink(await gerar(['colecao'])))).toEqual(SO_AVULSOS)
      expect(resumo(await doLink(await gerar(['desejos', 'ranking', 'lidos', 'notas_criticas'])))).toEqual([])
      // E o contrário: escopo de amigos fechado não esconde nada do link.
      await admin(`update perfis set escopo_amigos = '{ranking}' where user_id = '${U}'`)
      expect(resumo(await doLink(await gerar(['colecao', 'series'])))).toEqual(TODOS)
      await como(OUTRO, async () => expect(await doAmigo()).toEqual([]))
      await admin(`update perfis set escopo_amigos = default where user_id = '${U}'`)
    })

    it('link revogado, trocado, inexistente ou malformado não devolve nada (sem distinguir o motivo)', async () => {
      const velho = await gerar(['colecao', 'series'])
      expect(await doLink(velho)).toHaveLength(4)
      const novo = await gerar(['colecao', 'series'])
      expect(await doLink(velho)).toEqual([]) // gerar outro revoga o anterior
      expect(await doLink(novo)).toHaveLength(4)
      await db.query(`select compartilhamento_revogar()`)
      expect(await doLink(novo)).toEqual([])
      for (const ruim of ['', 'x', 'a'.repeat(63), 'a'.repeat(64), `${novo}x`, `${novo.slice(0, 40)}%`, "' or true --"]) {
        expect(await doLink(ruim)).toEqual([])
      }
      expect((await db.query(`select * from link_favoritos(null)`)).rows).toEqual([])
    })

    it('o avulso que o link não pode mostrar (virou desejo, entrou numa série ou virou variante) não aparece, nem a capa dele', async () => {
      const token = await gerar(['colecao', 'series'])
      await db.query(`update itens set estado = 'desejo' where id = $1`, [ids.watchmen])
      expect(resumo(await doLink(token))).toEqual(['1:avulso:Maus', '2:serie:Berserk', '4:serie:Akira'])
      await db.query(`update itens set estado = 'lido' where id = $1`, [ids.watchmen])
      // O gatilho da 0036 já apagou o favorito dele quando virou desejo: não volta sozinho.
      expect(resumo(await doLink(token))).toEqual(['1:avulso:Maus', '2:serie:Berserk', '4:serie:Akira'])
      await db.query(`select favoritos_salvar($1::jsonb)`, [JSON.stringify([
        { tipo: 'item', id: ids.maus }, { tipo: 'serie', id: ids.berserk }, { tipo: 'item', id: ids.watchmen }, { tipo: 'serie', id: ids.akira },
      ])])
      expect(resumo(await doLink(token))).toEqual(TODOS)
    })

    it('série sem volume possuído (só desejo) não aparece', async () => {
      const token = await gerar(['colecao', 'series'])
      await db.query(`update itens set estado = 'desejo' where serie_id = $1`, [ids.akira])
      expect(resumo(await doLink(token))).toEqual(['1:avulso:Maus', '2:serie:Berserk', '3:avulso:Watchmen'])
      await db.query(`update itens set estado = 'comprado' where serie_id = $1`, [ids.akira])
      expect(resumo(await doLink(token))).toEqual(TODOS)
    })

    it('a capa privada de cada favorito é a que o link autoriza servir (`link_capa`), e só com a seção certa', async () => {
      const capa = async (t: string, a: string) => (await db.query<{ c: string | null }>(`select link_capa($1, $2) c`, [t, a])).rows[0].c
      const completo = await gerar(['colecao', 'series'])
      expect(await capa(completo, ARQ_SERIE)).toBe(`${U}/${ARQ_SERIE}`)
      expect(await capa(completo, ARQ_AVULSO)).toBe(`${U}/${ARQ_AVULSO}`)
      const soSeries = await gerar(['series'])
      expect(await capa(soSeries, ARQ_SERIE)).toBe(`${U}/${ARQ_SERIE}`)
      expect(await capa(soSeries, ARQ_AVULSO)).toBeNull()
      const soColecao = await gerar(['colecao'])
      // Com "colecao" o volume 1 da série também é visível como item, então a capa da série sai pela rota; ainda assim
      // a série em si não vem na faixa (acima), e a capa do avulso segue autorizada.
      expect(await capa(soColecao, ARQ_AVULSO)).toBe(`${U}/${ARQ_AVULSO}`)
    })

    it('visitante sem login chama `link_favoritos`; as funções de amigo continuam fechadas para ele', async () => {
      const token = await gerar(['colecao', 'series'])
      await comoAnon(async () => {
        expect(resumo(await doLink(token))).toEqual(TODOS)
        await expect(db.query(`select * from amigo_favoritos('ana')`)).rejects.toThrow()
        await expect(db.query(`select * from favoritos_meus()`)).rejects.toThrow()
        await expect(db.query(`select * from favoritos`)).rejects.toThrow()
      })
    })

    it('migration: só função nova; fechada para public e liberada para anon/authenticated; não altera nenhuma função existente', () => {
      const sql = readFileSync(path.join(PASTA, '0037_favoritos_no_link_publico.sql'), 'utf8')
      expect(sql).toMatch(/revoke all on function link_favoritos\(text\) from public;/)
      expect(sql).toMatch(/grant execute on function link_favoritos\(text\) to anon, authenticated;/)
      const criadas = [...sql.matchAll(/create or replace function ([a-z_.]+)\(/g)].map((m) => m[1])
      expect(criadas).toEqual(['link_favoritos'])
      expect(sql).not.toMatch(/\b(drop|alter)\s+(function|table|trigger)/i)
      expect(sql).not.toMatch(/\b(insert into|update|delete from)\b/i)
    })
  })
})

describe('favoritos: migração das linhas da 0026 para a 0036', () => {
  it('as séries favoritas de antes continuam, na mesma posição e ordem, e o limite de 4 segue valendo', async () => {
    const velho = new PGlite()
    await velho.exec(`
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text);
      create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
      create role authenticated; create role anon;
    `)
    const arquivos = readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()
    for (const f of arquivos.filter((x) => x < '0036')) await velho.exec(readFileSync(path.join(PASTA, f), 'utf8'))
    await velho.exec(`
      insert into auth.users values ('${U}');
      insert into series(id, user_id, nome, tipo) values
        ('a0000000-0000-0000-0000-000000000001', '${U}', 'Berserk', 'manga'),
        ('a0000000-0000-0000-0000-000000000002', '${U}', 'Akira', 'manga'),
        ('a0000000-0000-0000-0000-000000000003', '${U}', 'Monster', 'manga');
      insert into itens(user_id, serie_id, titulo, numero_volume, estado, capa_url)
        select '${U}', id, nome || ' 1', 1, 'comprado', 'pub/${'c'.repeat(64)}.jpg' from series;
      insert into favoritos_series(user_id, serie_id, posicao) values
        ('${U}', 'a0000000-0000-0000-0000-000000000003', 1),
        ('${U}', 'a0000000-0000-0000-0000-000000000001', 2),
        ('${U}', 'a0000000-0000-0000-0000-000000000002', 4);
    `)
    await velho.exec(readFileSync(path.join(PASTA, arquivos.find((x) => x.startsWith('0036'))!), 'utf8'))
    await velho.exec(`select set_config('app.uid','${U}',false)`)

    const { rows } = await velho.query<{ serie_id: string; item_id: string | null; posicao: number }>(`select serie_id, item_id, posicao from favoritos order by posicao`)
    expect(rows).toEqual([
      { serie_id: 'a0000000-0000-0000-0000-000000000003', item_id: null, posicao: 1 },
      { serie_id: 'a0000000-0000-0000-0000-000000000001', item_id: null, posicao: 2 },
      { serie_id: 'a0000000-0000-0000-0000-000000000002', item_id: null, posicao: 4 },
    ])
    expect((await velho.query<{ nome: string; origem: string }>(`select nome, origem from favoritos_meus()`)).rows).toEqual([
      { nome: 'Monster', origem: 'serie' }, { nome: 'Berserk', origem: 'serie' }, { nome: 'Akira', origem: 'serie' },
    ])
    expect((await velho.query<{ nome: string }>(`select nome from favoritos_series_meus()`)).rows.map((x) => x.nome)).toEqual(['Monster', 'Berserk', 'Akira'])
    // A 4ª posição já estava ocupada: uma quinta linha continua impossível.
    await expect(velho.exec(`insert into favoritos(user_id, serie_id, posicao) values ('${U}', 'a0000000-0000-0000-0000-000000000001', 4)`)).rejects.toThrow()
    await velho.close()
  }, 60_000)
})

describe('listas curadas (migration 0028)', () => {
  // Ana (U) é a dona; Beto (OUTRO) é amigo dela; Caio não é amigo de ninguém.
  const CAIO = '66666666-6666-6666-6666-666666666666'
  const DANI = '77777777-7777-7777-7777-777777777777'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const HASH = 'b'.repeat(64)
  const mkItem = async (titulo: string, opts: { uid?: string; estado?: string; chave?: string | null; capa?: string | null; serie?: string; numero?: number } = {}) => {
    const uid = opts.uid ?? U
    const { rows } = await como(uid, () =>
      db.query<{ id: string }>(
        `insert into itens(user_id, serie_id, titulo, numero_volume, estado, obra_chave, capa_url) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [uid, opts.serie ?? null, titulo, opts.numero ?? null, opts.estado ?? 'comprado', opts.chave === undefined ? `chave:${titulo}` : opts.chave, opts.capa === undefined ? null : opts.capa]
      )
    )
    return rows[0].id
  }
  const criar = async (titulo = 'Minha lista', ordenada = false, tipo: string | null = null) =>
    (await db.query<{ id: string }>(`select lista_salvar(null, $1, null, $2, $3) id`, [titulo, ordenada, tipo])).rows[0].id
  const adicionar = async (lista: string, item: string, nota: string | null = null, spoiler = false) =>
    (await db.query<{ id: string }>(`select lista_item_adicionar($1, $2, $3, $4) id`, [lista, item, nota, spoiler])).rows[0].id
  const itensDe = async (lista: string) =>
    (await db.query<Record<string, unknown>>(`select * from lista_itens_listar($1)`, [lista])).rows
  const visiveis = async () => (await db.query<{ id: string; titulo: string; proprio: boolean }>(`select id, titulo, proprio from listas_listar(null)`)).rows
  const erro = async (sql: string, params: unknown[] = []) => {
    try {
      await db.query(sql, params)
    } catch (e) {
      return (e as Error).message
    }
    return null
  }
  let amizade = ''
  let serieId = ''

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DANI}') on conflict do nothing;
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto'), ('${CAIO}', 'caio'), ('${DANI}', 'dani');
    `)
    amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    serieId = (await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values ($1, 'Batman Ano Um', 'hq') returning id`, [U])).rows[0].id
  })

  it('cria, edita e apaga a lista; só o dono mexe', async () => {
    const id = await criar('Ordem de leitura', true, 'ordem_leitura')
    expect((await visiveis()).map((l) => l.titulo)).toContain('Ordem de leitura')
    await db.query(`select lista_salvar($1, 'Ordem de leitura de Batman', 'Do começo', true, 'arco')`, [id])
    const { rows: [l] } = await db.query<{ titulo: string; descricao: string; tipo: string }>(`select titulo, descricao, tipo from listas where id = $1`, [id])
    expect(l).toEqual({ titulo: 'Ordem de leitura de Batman', descricao: 'Do começo', tipo: 'arco' })
    // outra pessoa (mesmo amiga) não edita nem apaga
    await como(OUTRO, async () => {
      expect(await erro(`select lista_salvar($1, 'Invadida', null, false, null)`, [id])).toContain('lista_nao_encontrada')
      expect(await erro(`select lista_apagar($1)`, [id])).toContain('lista_nao_encontrada')
    })
    await db.query(`select lista_apagar($1)`, [id])
    expect((await visiveis()).map((x) => x.id)).not.toContain(id)
  })

  it('valida título, descrição e tipo, e limita a 50 listas por pessoa', async () => {
    expect(await erro(`select lista_salvar(null, '   ', null, false, null)`)).toContain('lista_titulo_invalido')
    expect(await erro(`select lista_salvar(null, $1, null, false, null)`, ['x'.repeat(81)])).toContain('lista_titulo_invalido')
    expect(await erro(`select lista_salvar(null, 'A', $1, false, null)`, ['x'.repeat(501)])).toContain('lista_descricao_longa')
    expect(await erro(`select lista_salvar(null, 'A', null, false, 'publica')`)).toContain('lista_tipo_invalido')
    await admin(`delete from listas where user_id = '${CAIO}'`)
    await como(CAIO, async () => {
      for (let k = 0; k < 50; k++) await db.query(`select lista_salvar(null, $1, null, false, null)`, [`L${k}`])
      expect(await erro(`select lista_salvar(null, 'L50', null, false, null)`)).toContain('lista_limite')
    })
    await admin(`delete from listas where user_id = '${CAIO}'`)
  })

  it('o item guarda uma referência estável: chave, título, série, número, tipo e capa, copiados do item do dono', async () => {
    const lista = await criar('Referências')
    const item = await mkItem('Batman: Ano Um #1', { chave: 'batman-ano-um:1', serie: serieId, numero: 1, capa: `${U}/arquivo.jpg` })
    const id = await adicionar(lista, item)
    const [r] = await itensDe(lista)
    expect(r).toMatchObject({ id, posicao: 1, obra_chave: 'batman-ano-um:1', titulo: 'Batman: Ano Um #1', serie_nome: 'Batman Ano Um', tipo: 'hq', capa: 'arquivo.jpg' })
    expect(Number(r.numero_volume)).toBe(1)
    // apagar ou renomear o item da coleção não mexe na lista
    await db.query(`update itens set titulo = 'Outro nome', capa_url = null where id = $1`, [item])
    await db.query(`delete from itens where id = $1`, [item])
    const [depois] = await itensDe(lista)
    expect(depois).toMatchObject({ titulo: 'Batman: Ano Um #1', obra_chave: 'batman-ano-um:1', capa: 'arquivo.jpg' })
  })

  it('só item da própria coleção; repetido, lista cheia e nota longa são recusados', async () => {
    const lista = await criar('Regras de item')
    const meu = await mkItem('Meu', { chave: 'meu:1' })
    const alheio = await mkItem('Alheio', { uid: OUTRO, chave: 'alheio:1' })
    expect(await erro(`select lista_item_adicionar($1, $2, null, false)`, [lista, alheio])).toContain('item_nao_encontrado')
    expect(await erro(`select lista_item_adicionar($1, gen_random_uuid(), null, false)`, [lista])).toContain('item_nao_encontrado')
    await adicionar(lista, meu)
    expect(await erro(`select lista_item_adicionar($1, $2, null, false)`, [lista, meu])).toContain('lista_item_repetido')
    const outro = await mkItem('Outro', { chave: 'outro:1' })
    expect(await erro(`select lista_item_adicionar($1, $2, $3, false)`, [lista, outro, 'x'.repeat(301)])).toContain('lista_nota_longa')
    // lista de outra pessoa
    await como(OUTRO, async () => {
      expect(await erro(`select lista_item_adicionar($1, $2, null, false)`, [lista, alheio])).toContain('lista_nao_encontrada')
    })
    // limite de 200 itens
    const cheia = await criar('Cheia')
    await admin(`insert into lista_itens(lista_id, posicao, obra_chave, titulo) select '${cheia}', g, 'x:' || g, 'T' || g from generate_series(1, 200) g`)
    expect(await erro(`select lista_item_adicionar($1, $2, null, false)`, [cheia, outro])).toContain('lista_cheia')
  })

  it('reordena, remove (fechando o buraco) e recusa ordem que não é a da lista', async () => {
    const lista = await criar('Ordem', true)
    const ids: string[] = []
    for (const t of ['A', 'B', 'C']) ids.push(await adicionar(lista, await mkItem(`Ord ${t}`, { chave: `ord:${t}` })))
    expect((await itensDe(lista)).map((r) => r.titulo)).toEqual(['Ord A', 'Ord B', 'Ord C'])
    await db.query(`select lista_itens_reordenar($1, $2::uuid[])`, [lista, [ids[2], ids[0], ids[1]]])
    expect((await itensDe(lista)).map((r) => r.titulo)).toEqual(['Ord C', 'Ord A', 'Ord B'])
    expect(await erro(`select lista_itens_reordenar($1, $2::uuid[])`, [lista, [ids[0], ids[1]]])).toContain('lista_ordem_invalida')
    expect(await erro(`select lista_itens_reordenar($1, $2::uuid[])`, [lista, [ids[0], ids[0], ids[1]]])).toContain('lista_ordem_invalida')
    expect(await erro(`select lista_itens_reordenar($1, $2::uuid[])`, [lista, [ids[0], ids[1], '00000000-0000-0000-0000-000000000001']])).toContain('lista_ordem_invalida')
    await como(OUTRO, async () => {
      expect(await erro(`select lista_itens_reordenar($1, $2::uuid[])`, [lista, ids])).toContain('lista_nao_encontrada')
      expect(await erro(`select lista_item_remover($1)`, [ids[0]])).toContain('lista_item_nao_encontrado')
    })
    await db.query(`select lista_item_remover($1)`, [ids[2]])
    expect((await itensDe(lista)).map((r) => [r.titulo, r.posicao])).toEqual([['Ord A', 1], ['Ord B', 2]])
    const novo = await adicionar(lista, await mkItem('Ord D', { chave: 'ord:D' }))
    expect((await itensDe(lista)).map((r) => r.posicao)).toEqual([1, 2, 3])
    expect((await itensDe(lista))[2].id).toBe(novo)
  })

  it('nota e spoiler do item: editáveis; spoiler sem nota não existe', async () => {
    const lista = await criar('Notas')
    const id = await adicionar(lista, await mkItem('Com nota', { chave: 'nota:1' }), 'Melhor do arco', true)
    expect(await itensDe(lista)).toMatchObject([{ nota: 'Melhor do arco', spoiler: true }])
    await db.query(`select lista_item_editar($1, '  ', true)`, [id])
    expect(await itensDe(lista)).toMatchObject([{ nota: null, spoiler: false }])
    await db.query(`select lista_item_editar($1, 'Voltei atrás', false)`, [id])
    expect(await itensDe(lista)).toMatchObject([{ nota: 'Voltei atrás', spoiler: false }])
    await como(OUTRO, async () => {
      expect(await erro(`select lista_item_editar($1, 'invadido', false)`, [id])).toContain('lista_item_nao_encontrado')
    })
  })

  describe('visibilidade (RLS e amizade)', () => {
    let lista = ''
    let itemCapa = ''
    beforeAll(async () => {
      lista = await criar('Só para amigos', true)
      const item = await mkItem('Privada', { chave: 'priv:1', capa: `${U}/privada.png`, estado: 'lido' })
      itemCapa = await adicionar(lista, item, 'Comentário', true)
      await adicionar(lista, await mkItem('Pública', { chave: 'pub:1', capa: `pub/${HASH}.jpg` }))
    })

    it('o dono vê pela tabela (RLS) e pelas funções', async () => {
      expect((await db.query(`select id from listas where id = $1`, [lista])).rows).toHaveLength(1)
      expect((await db.query(`select id from lista_itens where lista_id = $1`, [lista])).rows).toHaveLength(2)
      expect((await db.query(`select * from lista_detalhe($1)`, [lista])).rows).toHaveLength(1)
    })

    it('amigo aceito vê pelas funções, mas não lê nem escreve as tabelas direto', async () => {
      await como(OUTRO, async () => {
        expect((await visiveis()).map((l) => l.id)).toContain(lista)
        expect((await db.query<{ proprio: boolean }>(`select proprio from lista_detalhe($1)`, [lista])).rows[0].proprio).toBe(false)
        expect(await itensDe(lista)).toHaveLength(2)
        expect((await db.query(`select id from listas where id = $1`, [lista])).rows).toEqual([])
        expect((await db.query(`select id from lista_itens where lista_id = $1`, [lista])).rows).toEqual([])
        expect(await erro(`insert into listas(user_id, titulo) values ($1, 'x')`, [OUTRO])).not.toBeNull()
        await db.query(`update listas set titulo = 'hack' where id = $1`, [lista])
        await db.query(`update lista_itens set capa = 'outro/arquivo.jpg' where lista_id = $1`, [lista])
      })
      const { rows: [l] } = await db.query<{ titulo: string }>(`select titulo from listas where id = $1`, [lista])
      expect(l.titulo).toBe('Só para amigos')
      expect((await db.query(`select id from lista_itens where lista_id = $1 and capa like 'outro/%'`, [lista])).rows).toEqual([])
    })

    it('o dono também não escreve direto: título, capa e posição só mudam pelas funções', async () => {
      expect(await erro(`insert into lista_itens(lista_id, posicao, titulo, capa) values ($1, 99, 'x', '${OUTRO}/alheia.jpg')`, [lista])).not.toBeNull()
      await db.query(`update lista_itens set capa = '${OUTRO}/alheia.jpg' where lista_id = $1`, [lista])
      expect((await db.query(`select id from lista_itens where lista_id = $1 and capa like '${OUTRO}/%'`, [lista])).rows).toEqual([])
    })

    it('quem não é amigo (e quem só pediu) não vê nada, nem a lista, nem a capa, nem comenta ou curte', async () => {
      await como(CAIO, async () => {
        expect((await visiveis()).map((l) => l.id)).not.toContain(lista)
        expect((await db.query(`select * from lista_detalhe($1)`, [lista])).rows).toEqual([])
        expect(await itensDe(lista)).toEqual([])
        expect((await db.query(`select lista_item_capa($1) c`, [itemCapa])).rows[0]).toEqual({ c: null })
        expect(await erro(`select lista_curtir($1)`, [lista])).toContain('lista_nao_encontrada')
        expect(await erro(`select lista_comentar($1, 'oi')`, [lista])).toContain('lista_nao_encontrada')
        expect((await db.query(`select * from lista_comentarios_listar($1)`, [lista])).rows).toEqual([])
      })
      // pedido pendente não vale
      await como(DANI, async () => {
        await db.query(`select amizade_solicitar('ana')`)
      })
      await como(DANI, async () => expect((await visiveis()).map((l) => l.id)).not.toContain(lista))
    })

    it('amizade desfeita corta na hora (itens, capa, curtir e comentar) e volta ao refazer', async () => {
      await como(OUTRO, async () => {
        await db.query(`select lista_curtir($1)`, [lista])
        await db.query(`select lista_comentar($1, 'Boa lista')`, [lista])
      })
      await db.query(`select amizade_desfazer($1)`, [amizade])
      await como(OUTRO, async () => {
        expect((await visiveis()).map((l) => l.id)).not.toContain(lista)
        expect(await itensDe(lista)).toEqual([])
        expect((await db.query(`select * from lista_detalhe($1)`, [lista])).rows).toEqual([])
        expect((await db.query(`select lista_item_capa($1) c`, [itemCapa])).rows[0]).toEqual({ c: null })
        expect(await erro(`select lista_curtir($1)`, [lista])).toContain('lista_nao_encontrada')
        expect(await erro(`select lista_comentar($1, 'ainda aqui?')`, [lista])).toContain('lista_nao_encontrada')
      })
      amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
      await db.query(`select amizade_responder($1, true)`, [amizade])
      await como(OUTRO, async () => expect((await visiveis()).map((l) => l.id)).toContain(lista))
    })

    it('capa: a do catálogo sai como pub/..., a privada só como nome do arquivo e só o banco autoriza o caminho', async () => {
      await como(OUTRO, async () => {
        const itens = await itensDe(lista)
        expect(itens.map((i) => i.capa)).toEqual(['privada.png', `pub/${HASH}.jpg`])
        expect(JSON.stringify(itens)).not.toContain(U)
        const { rows: [c] } = await db.query<{ c: string }>(`select lista_item_capa($1) c`, [itemCapa])
        expect(c.c).toBe(`${U}/privada.png`)
        const [pub] = (await db.query<{ id: string }>(`select id from lista_itens where false`)).rows
        expect(pub).toBeUndefined()
        const l = (await db.query<{ capa: string | null }>(`select capa from listas_listar(null) where id = $1`, [lista])).rows[0]
        expect(l.capa).toBe('privada.png')
      })
    })

    it('anônimo não executa nenhuma função e não lê as tabelas', async () => {
      await db.query(`set role anon`)
      try {
        for (const sql of [
          `select * from listas_listar(null)`,
          `select * from lista_detalhe('${lista}')`,
          `select * from lista_itens_listar('${lista}')`,
          `select lista_item_capa('${itemCapa}')`,
          `select lista_curtir('${lista}')`,
          `select lista_comentar('${lista}', 'oi')`,
          `select * from listas`,
          `select * from lista_itens`,
          `select * from lista_curtidas`,
          `select * from lista_comentarios`,
        ]) {
          expect(await erro(sql), sql).toMatch(/permission denied/)
        }
      } finally {
        await db.query(`set role authenticated`)
      }
    })

    it('"tenho" e "li": usam a chave da obra do visitante (e o vínculo manual), sem olhar desejo nem a coleção do dono', async () => {
      const lista2 = await criar('Tenho e li')
      for (const [t, ch] of [['Tenho lido', 'tl:1'], ['Tenho comprado', 'tl:2'], ['So desejo', 'tl:3'], ['Nao tenho', 'tl:4'], ['Por vinculo', 'tl:5']] as const) {
        await adicionar(lista2, await mkItem(`Dono ${t}`, { chave: ch }))
      }
      await como(OUTRO, async () => {
        await mkItem('Beto lido', { uid: OUTRO, chave: 'tl:1', estado: 'lido' })
        await mkItem('Beto comprado', { uid: OUTRO, chave: 'tl:2', estado: 'comprado' })
        await mkItem('Beto desejo', { uid: OUTRO, chave: 'tl:3', estado: 'desejo' })
        await mkItem('Beto vinculado', { uid: OUTRO, chave: 'beto:proprio', estado: 'lido' })
      })
      await admin(`insert into obra_equivalencias(user_id, obra_chave, obra_chave_amigo) values ('${OUTRO}', 'beto:proprio', 'tl:5')`)
      await como(OUTRO, async () => {
        const r = Object.fromEntries((await itensDe(lista2)).map((i) => [i.titulo, [i.tenho, i.li]]))
        expect(r).toEqual({
          'Dono Tenho lido': [true, true],
          'Dono Tenho comprado': [true, false],
          'Dono So desejo': [false, false],
          'Dono Nao tenho': [false, false],
          'Dono Por vinculo': [true, true],
        })
      })
      // Para o dono, a conta é dele mesmo (os itens que ele adicionou existem na coleção dele).
      expect((await itensDe(lista2)).every((i) => i.tenho === true)).toBe(true)
    })

    it('item sem chave nunca casa (não vira "tenho" por engano)', async () => {
      const lista3 = await criar('Sem chave')
      await adicionar(lista3, await mkItem('Sem chave', { chave: null }))
      await como(OUTRO, async () => {
        await mkItem('Beto sem chave', { uid: OUTRO, chave: null })
        expect(await itensDe(lista3)).toMatchObject([{ tenho: false, li: false }])
      })
    })
  })

  describe('curtir e comentar', () => {
    let lista = ''
    beforeAll(async () => {
      lista = await criar('Conversa')
    })

    it('curtir é idempotente, conta, e descurtir desfaz', async () => {
      await como(OUTRO, async () => {
        await db.query(`select lista_curtir($1)`, [lista])
        await db.query(`select lista_curtir($1)`, [lista])
        expect((await db.query<{ curtidas: number; curti: boolean }>(`select curtidas, curti from lista_detalhe($1)`, [lista])).rows[0]).toEqual({ curtidas: 1, curti: true })
      })
      expect((await db.query<{ curtidas: number; curti: boolean }>(`select curtidas, curti from lista_detalhe($1)`, [lista])).rows[0]).toEqual({ curtidas: 1, curti: false })
      await como(OUTRO, async () => {
        await db.query(`select lista_descurtir($1)`, [lista])
        expect((await db.query<{ curtidas: number }>(`select curtidas from lista_detalhe($1)`, [lista])).rows[0].curtidas).toBe(0)
      })
    })

    it('comentários: valida texto, lista com autor, e só autor ou dono apagam', async () => {
      await como(OUTRO, async () => {
        expect(await erro(`select lista_comentar($1, '   ')`, [lista])).toContain('comentario_vazio')
        expect(await erro(`select lista_comentar($1, $2)`, [lista, 'x'.repeat(501)])).toContain('comentario_longo')
        await db.query(`select lista_comentar($1, '  Ótima lista  ')`, [lista])
      })
      const lidos = (await db.query<{ id: string; texto: string; meu: boolean; pode_apagar: boolean; apelido: string }>(`select * from lista_comentarios_listar($1)`, [lista])).rows
      expect(lidos).toHaveLength(1)
      expect(lidos[0]).toMatchObject({ texto: 'Ótima lista', meu: false, pode_apagar: true, apelido: 'beto' })
      expect((await db.query<{ comentarios: number }>(`select comentarios from lista_detalhe($1)`, [lista])).rows[0].comentarios).toBe(1)
      await admin(`insert into amizades(solicitante, destinatario, status) values ('${DANI}', '${U}', 'aceita') on conflict (least(solicitante, destinatario), greatest(solicitante, destinatario)) do update set status = 'aceita'`)
      await como(DANI, async () => {
        const dani = (await db.query<{ id: string }>(`select lista_comentar($1, 'Eu também') id`, [lista])).rows[0].id
        expect(await erro(`select lista_apagar_comentario($1)`, [lidos[0].id])).toContain('comentario_nao_encontrado')
        await db.query(`select lista_apagar_comentario($1)`, [dani])
      })
      await como(OUTRO, async () => {
        await db.query(`select lista_apagar_comentario($1)`, [lidos[0].id])
      })
      expect((await db.query(`select * from lista_comentarios_listar($1)`, [lista])).rows).toEqual([])
    })

    it('o dono apaga comentário de qualquer um na lista dele', async () => {
      await como(OUTRO, async () => db.query(`select lista_comentar($1, 'Apague-me')`, [lista]))
      const [c] = (await db.query<{ id: string }>(`select id from lista_comentarios_listar($1)`, [lista])).rows
      await db.query(`select lista_apagar_comentario($1)`, [c.id])
      expect((await db.query(`select * from lista_comentarios_listar($1)`, [lista])).rows).toEqual([])
    })

    it('o amigo A não descobre o amigo B pelo comentário (só vê quem é dono, ele mesmo ou amigo dele)', async () => {
      // Dani e Beto são amigos da Ana, mas não entre si.
      await como(DANI, async () => db.query(`select lista_comentar($1, 'Sou a Dani')`, [lista]))
      await como(OUTRO, async () => {
        expect((await db.query(`select * from lista_comentarios_listar($1)`, [lista])).rows).toEqual([])
        expect((await db.query<{ comentarios: number }>(`select comentarios from lista_detalhe($1)`, [lista])).rows[0].comentarios).toBe(0)
      })
      expect((await db.query(`select * from lista_comentarios_listar($1)`, [lista])).rows).toHaveLength(1)
      await admin(`delete from lista_comentarios where lista_id = '${lista}'`)
    })

    it('limite de taxa no banco: 10 comentários por minuto por pessoa', async () => {
      await admin(`delete from lista_comentarios where user_id = '${OUTRO}'`)
      await como(OUTRO, async () => {
        for (let k = 0; k < 10; k++) await db.query(`select lista_comentar($1, $2)`, [lista, `c${k}`])
        expect(await erro(`select lista_comentar($1, 'o 11º')`, [lista])).toContain('comentario_rapido')
      })
      await admin(`delete from lista_comentarios where user_id = '${OUTRO}'`)
    })

    it('apagar a lista leva junto itens, curtidas e comentários', async () => {
      const l = await criar('Efêmera')
      await adicionar(l, await mkItem('Efêmero', { chave: 'efemero:1' }))
      await como(OUTRO, async () => {
        await db.query(`select lista_curtir($1)`, [l])
        await db.query(`select lista_comentar($1, 'tchau')`, [l])
      })
      await db.query(`select lista_apagar($1)`, [l])
      await admin(`select 1`)
      const { rows } = await db.query<{ n: number }>(`select (select count(*) from lista_itens where lista_id = '${l}')::int + (select count(*) from lista_curtidas where lista_id = '${l}')::int + (select count(*) from lista_comentarios where lista_id = '${l}')::int as n`)
      expect(rows[0].n).toBe(0)
    })
  })

  it('listas_listar filtra por apelido do dono e traz contagens, capa e quantidade de itens', async () => {
    const mini = await criar('Mini')
    await adicionar(mini, await mkItem('Mini 1', { chave: 'mini:1', capa: `pub/${HASH}.jpg` }))
    await como(OUTRO, async () => {
      const so = (await db.query<{ id: string; qtd: number; capa: string; apelido: string }>(`select id, qtd, capa, apelido from listas_listar('ANA')`)).rows
      expect(so.every((l) => l.apelido === 'ana')).toBe(true)
      expect(so.find((l) => l.id === mini)).toMatchObject({ qtd: 1, capa: `pub/${HASH}.jpg` })
      expect((await db.query(`select * from listas_listar('caio')`)).rows).toEqual([])
    })
  })

  it('o link público não tem lista: nenhuma função link_* nem a vitrine toca as tabelas de listas', () => {
    const anteriores = [
      '0013_compartilhamento', '0014_amigos_presentes_emprestimos', '0017_capa_variante', '0019_notas_entre_amigos', '0024_spoiler_na_critica', '0026_favoritos_series',
    ].map((f) => readFileSync(path.join(PASTA, `${f}.sql`), 'utf8'))
    expect(anteriores.some((s) => /lista_itens|lista_curtidas|listas_listar/.test(s))).toBe(false)
    const sql = readFileSync(path.join(PASTA, '0028_listas_curadas.sql'), 'utf8')
    expect(sql).not.toMatch(/\blink_[a-z_]+\(/)
    expect(sql).not.toMatch(/compartilhamentos/)
  })

  it('migration: tabelas com RLS, sem política de escrita, e as funções fechadas para anônimo', () => {
    const sql = readFileSync(path.join(PASTA, '0028_listas_curadas.sql'), 'utf8')
    for (const t of ['listas', 'lista_itens', 'lista_curtidas', 'lista_comentarios']) expect(sql).toContain(`alter table ${t} enable row level security;`)
    expect(sql).not.toMatch(/create policy [^;]+ for (insert|update|delete|all)/)
    expect(sql).toMatch(/revoke all on all functions in schema privado/)
    expect(sql).toContain('grant select on listas, lista_itens to authenticated;')
    const funcoes = [...sql.matchAll(/^create or replace function (lista[a-z_]*)\(([^)]*)\)/gm)].map((m) => `${m[1]}(${m[2].split(',').map((p) => p.trim().split(/\s+/)[1]).filter(Boolean).join(', ')})`)
    expect(funcoes.length).toBe(15)
    for (const f of funcoes) {
      expect(sql, f).toContain(`revoke all on function ${f} from public, anon;`)
      expect(sql, f).toContain(`grant execute on function ${f} to authenticated;`)
    }
  })
})

describe('leituras: blindar update e criado_em (migration 0029)', () => {
  // Ana (U) é a dona das leituras; Beto (OUTRO) é amigo dela e dono do item "alheio".
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Blindagem 1', tipo: 'manga', estado: 'lido', prioridade: 0, ...extra })])).rows[0].id
  const leitura = async (id: string) =>
    (await db.query<{ item_id: string; user_id: string; lido_em: string; releitura: boolean; criado_em: string }>(`select item_id, user_id, lido_em::text, releitura, criado_em::text from leituras where id = $1`, [id])).rows[0]
  const feed = async () => (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows

  let itemAna: string
  let itemBeto: string
  let leituraAna: string

  beforeAll(async () => {
    await admin(`
      delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos, feed_ativo) values
        ('${U}', 'ana', '{notas_criticas,lidos}', true), ('${OUTRO}', 'beto', '{notas_criticas,lidos}', true);
    `)
    const id = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [id])
    itemAna = await salvar({ titulo: 'Da Ana', lido_em: '2026-03-01' })
    itemBeto = await como(OUTRO, () => salvar({ titulo: 'Do Beto', lido_em: '2026-03-02', nota: 4 }))
    leituraAna = (await db.query<{ id: string }>(`select id from leituras where item_id = $1`, [itemAna])).rows[0].id
  })

  it('update de item_id para o item de um amigo é rejeitado (privilégio e gatilho)', async () => {
    await expect(db.query(`update leituras set item_id = $1 where id = $2`, [itemBeto, leituraAna])).rejects.toThrow()
    expect((await leitura(leituraAna)).item_id).toBe(itemAna)
    // sem o privilégio de coluna, o gatilho ainda segura (superusuário, por exemplo)
    await db.query(`reset role`)
    try {
      await expect(db.query(`update leituras set item_id = $1 where id = $2`, [itemBeto, leituraAna])).rejects.toThrow('leitura_imutavel')
    } finally {
      await db.query(`set role authenticated`)
    }
    expect((await leitura(leituraAna)).item_id).toBe(itemAna)
  })

  it('update de releitura, criado_em, user_id e id é rejeitado (privilégio e gatilho)', async () => {
    const antes = await leitura(leituraAna)
    for (const set of [`releitura = true`, `criado_em = now() + interval '30 days'`, `user_id = '${OUTRO}'`, `id = gen_random_uuid()`]) {
      await expect(db.query(`update leituras set ${set} where id = $1`, [leituraAna]), set).rejects.toThrow()
      await db.query(`reset role`)
      try {
        await expect(db.query(`update leituras set ${set} where id = $1`, [leituraAna]), set).rejects.toThrow('leitura_imutavel')
      } finally {
        await db.query(`set role authenticated`)
      }
    }
    expect(await leitura(leituraAna)).toEqual(antes)
    // o privilégio de coluna: só lido_em
    const cols = (await db.query<{ c: string; p: boolean }>(
      `select column_name c, has_column_privilege('authenticated', 'leituras', column_name, 'update') p from information_schema.columns where table_name = 'leituras'`,
    )).rows
    expect(cols.filter((x) => x.p).map((x) => x.c)).toEqual(['lido_em'])
  })

  it('update de lido_em continua funcionando e sincroniza itens.lido_em', async () => {
    await db.query(`update leituras set lido_em = '2026-04-10' where id = $1`, [leituraAna])
    expect((await leitura(leituraAna)).lido_em).toBe('2026-04-10')
    expect((await db.query<{ d: string }>(`select lido_em::text d from itens where id = $1`, [itemAna])).rows[0].d).toBe('2026-04-10')
    // e a edição do lido_em pelo item (gatilho da 0025) também passa pelo gatilho novo
    await db.query(`select item_salvar($1, $2::jsonb, '{}')`, [itemAna, JSON.stringify({ titulo: 'Da Ana', tipo: 'manga', estado: 'lido', prioridade: 0, lido_em: '2026-04-11' })])
    expect((await leitura(leituraAna)).lido_em).toBe('2026-04-11')
  })

  it('insert ignora o criado_em do cliente e grava now()', async () => {
    const futuro = '2099-01-01T00:00:00Z'
    const id = (await db.query<{ id: string }>(`insert into leituras(item_id, user_id, lido_em, criado_em, releitura) values ($1, $2, '2026-05-01', $3, false) returning id`, [itemAna, U, futuro])).rows[0].id
    const l = await leitura(id)
    expect(new Date(l.criado_em).getFullYear()).toBeLessThan(2099)
    expect(l.releitura).toBe(true)
    const dif = (await db.query<{ s: number }>(`select abs(extract(epoch from (now() - criado_em)))::float s from leituras where id = $1`, [id])).rows[0].s
    expect(dif).toBeLessThan(5)
    // o mesmo vale para o passado
    const id2 = (await db.query<{ id: string }>(`insert into leituras(item_id, user_id, lido_em, criado_em) values ($1, $2, '2026-05-02', '2000-01-01') returning id`, [itemAna, U])).rows[0].id
    expect(new Date((await leitura(id2)).criado_em).getFullYear()).toBeGreaterThanOrEqual(2026)
  })

  it('feed_listar não mostra "releu" quando o dono da leitura não é o dono do item', async () => {
    const releu = async (item: string) => (await feed()).filter((x) => x.item_id === item && x.releitura)
    // leitura legítima do Beto no item dele: aparece para a Ana
    await como(OUTRO, () => db.query(`insert into leituras(item_id, user_id, lido_em) values ($1, $2, '2026-06-01')`, [itemBeto, OUTRO]))
    expect(await releu(itemBeto)).toHaveLength(1)
    // forja (feita fora das regras, como superusuário): leitura da Ana apontando para o item do Beto
    await admin(`
      alter table leituras disable trigger trg_leituras_validar;
      alter table leituras disable trigger trg_leituras_imutaveis;
      insert into leituras(item_id, user_id, lido_em, releitura, criado_em) values ('${itemBeto}', '${U}', '2026-06-02', true, now());
      alter table leituras enable trigger trg_leituras_validar;
      alter table leituras enable trigger trg_leituras_imutaveis;
    `)
    expect((await db.query<{ n: number }>(`select count(*)::int n from leituras where item_id = $1 and releitura and user_id = auth.uid()`, [itemBeto])).rows[0].n).toBe(1)
    expect(await releu(itemBeto)).toHaveLength(1)
    // para os amigos da Ana, nada de "Ana releu" o item do Beto
    expect((await como(OUTRO, feed)).filter((x) => x.item_id === itemBeto && x.releitura && x.dono_id === U)).toHaveLength(0)
  })

  it('migration: revoga o update da tabela, libera só lido_em e recria feed_listar sem mudar o retorno', () => {
    const sql = readFileSync(path.join(PASTA, '0029_leituras_blindar_update.sql'), 'utf8')
    expect(sql).toContain('revoke update on leituras from authenticated;')
    expect(sql).toContain('grant update (lido_em) on leituras to authenticated;')
    expect(sql).toContain('new.criado_em := now();')
    expect(sql).toMatch(/and l\.releitura\s+and l\.user_id = i\.user_id/)
    expect(sql).toContain('grant execute on function feed_listar(int, timestamptz) to authenticated;')
    // nenhuma migration anterior foi tocada: a 0025 continua com a policy original e sem o gatilho novo
    const m25 = readFileSync(path.join(PASTA, '0025_releitura_e_diario.sql'), 'utf8')
    expect(m25).not.toContain('leituras_imutaveis')
  })
})

describe('melhor volume da série (migration 0030)', () => {
  // Ana (U) é a dona/visitante; Beto (OUTRO), Carla, Edu são amigos com escopo de notas; Gui é amigo SEM `notas_criticas`.
  const ID = (n: number) => `${String(n).repeat(8)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(4)}-${String(n).repeat(12)}`
  const BETO = OUTRO
  const CARLA = ID(2)
  const EDU = ID(3)
  const GUI = ID(5)
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'x', tipo: 'hq', estado: 'lido', prioridade: 0, ...extra })])).rows[0].id
  const serieDe = async (nome: string) =>
    (await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values (auth.uid(), $1, 'hq') returning id`, [nome])).rows[0].id
  const marcar = (item: string, marcar = true) => db.query(`select item_melhor_da_serie_definir($1, $2)`, [item, marcar])
  const marca = async (id: string) => (await db.query<{ m: boolean }>(`select melhor_da_serie m from itens where id = $1`, [id])).rows[0].m
  const erro = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      return null
    } catch (e) {
      return (e as Error).message
    }
  }
  /** Série da Ana com `n` volumes lidos (1..n). */
  const serieComLidos = async (nome: string, n: number) => {
    const serie = await serieDe(nome)
    const ids: string[] = []
    for (let k = 1; k <= n; k++) ids.push(await salvar({ titulo: `${nome} ${k}`, serie_id: serie, numero_volume: k }))
    return { serie, ids }
  }

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CARLA}'), ('${EDU}'), ('${GUI}') on conflict do nothing;
      delete from obra_equivalencias; delete from compartilhamentos; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, escopo_amigos) values
        ('${U}', 'ana', '{notas_criticas,lidos,colecao,series,ranking}'),
        ('${BETO}', 'beto', '{notas_criticas,lidos,colecao,series,ranking}'),
        ('${CARLA}', 'carla', '{notas_criticas,lidos,colecao,series,ranking}'),
        ('${EDU}', 'edu', '{notas_criticas,lidos,colecao,series,ranking}'),
        ('${GUI}', 'gui', '{lidos,colecao,series,ranking}');
    `)
    for (const uid of [BETO, CARLA, EDU, GUI]) {
      const id = await como(uid, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
      await db.query(`select amizade_responder($1, true)`, [id])
    }
  })

  it('1. marca com 2 lidos; com 1 lido recusa', async () => {
    const { ids } = await serieComLidos('Marca 1', 2)
    await marcar(ids[0])
    expect(await marca(ids[0])).toBe(true)
    const sozinha = await serieComLidos('Marca 1 sozinha', 1)
    expect(await erro(() => marcar(sozinha.ids[0]))).toContain('melhor_exige_dois_lidos')
    expect(await marca(sozinha.ids[0])).toBe(false)
  })

  it('2. recusa não lido, sem série e variante', async () => {
    const { serie, ids } = await serieComLidos('Marca 2', 2)
    const comprado = await salvar({ titulo: 'Marca 2 c', serie_id: serie, numero_volume: 3, estado: 'comprado' })
    const desejo = await salvar({ titulo: 'Marca 2 d', serie_id: serie, numero_volume: 4, estado: 'desejo' })
    const semSerie = await salvar({ titulo: 'Marca 2 solto' })
    const variante = await salvar({ titulo: 'Marca 2 v', serie_id: serie, numero_volume: 1, variante_de: ids[0] })
    expect(await erro(() => marcar(comprado))).toContain('melhor_exige_lido')
    expect(await erro(() => marcar(desejo))).toContain('melhor_exige_lido')
    expect(await erro(() => marcar(semSerie))).toContain('melhor_exige_serie')
    expect(await erro(() => marcar(variante))).toContain('melhor_em_variante')
  })

  it('3. marcar outro desmarca o anterior; o índice único recusa dois por update direto', async () => {
    const { ids } = await serieComLidos('Marca 3', 3)
    await marcar(ids[0])
    await marcar(ids[1])
    expect([await marca(ids[0]), await marca(ids[1]), await marca(ids[2])]).toEqual([false, true, false])
    // marcar o que já está marcado é idempotente
    await marcar(ids[1])
    expect(await marca(ids[1])).toBe(true)
    // update direto deixaria dois marcados: o índice único barra
    expect(await erro(() => db.query(`update itens set melhor_da_serie = true where id = $1`, [ids[2]]))).toMatch(/itens_melhor_da_serie_unico|duplicate key|unique/i)
    // desmarcar
    await marcar(ids[1], false)
    expect(await marca(ids[1])).toBe(false)
  })

  it('4. lido sem nota pode ser marcado; apagar a nota mantém a marca', async () => {
    const { ids } = await serieComLidos('Marca 4', 2)
    expect((await db.query<{ nota: string | null }>(`select nota from itens where id = $1`, [ids[0]])).rows[0].nota).toBeNull()
    await marcar(ids[0])
    expect(await marca(ids[0])).toBe(true)
    await db.query(`update itens set nota = 4.5 where id = $1`, [ids[0]])
    await db.query(`update itens set nota = null where id = $1`, [ids[0]])
    expect(await marca(ids[0])).toBe(true)
  })

  it('5. a marca cai ao sair de lido, mudar de série, virar variante ou a série ficar com 1 lido', async () => {
    // sair de lido
    let s = await serieComLidos('Cai 1', 3)
    await marcar(s.ids[0])
    await db.query(`update itens set estado = 'comprado' where id = $1`, [s.ids[0]])
    expect(await marca(s.ids[0])).toBe(false)
    // mudar de série (inclusive para nulo)
    s = await serieComLidos('Cai 2', 3)
    const outra = await serieDe('Cai 2 destino')
    await marcar(s.ids[0])
    await db.query(`update itens set serie_id = $1 where id = $2`, [outra, s.ids[0]])
    expect(await marca(s.ids[0])).toBe(false)
    await marcar(s.ids[1])
    await db.query(`update itens set serie_id = null where id = $1`, [s.ids[1]])
    expect(await marca(s.ids[1])).toBe(false)
    // virar variante
    s = await serieComLidos('Cai 3', 3)
    await marcar(s.ids[1])
    await db.query(`select item_definir_variante($1, $2)`, [s.ids[1], s.ids[0]])
    expect(await marca(s.ids[1])).toBe(false)
    // a série ficou com 1 lido: o outro volume sai de lido
    s = await serieComLidos('Cai 4', 2)
    await marcar(s.ids[0])
    await db.query(`update itens set estado = 'comprado' where id = $1`, [s.ids[1]])
    expect(await marca(s.ids[0])).toBe(false)
    // ... ou é apagado
    s = await serieComLidos('Cai 5', 2)
    await marcar(s.ids[0])
    await db.query(`delete from itens where id = $1`, [s.ids[1]])
    expect(await marca(s.ids[0])).toBe(false)
    // com 3 lidos, sair um deles NÃO derruba a marca de outro
    s = await serieComLidos('Cai 6', 3)
    await marcar(s.ids[0])
    await db.query(`update itens set estado = 'comprado' where id = $1`, [s.ids[2]])
    expect(await marca(s.ids[0])).toBe(true)
  })

  it('5b. a sincronização de variantes (cascata) também derruba a marca quando o principal sai de lido', async () => {
    const { serie, ids } = await serieComLidos('Cai 7', 2)
    const variante = await salvar({ titulo: 'Cai 7 v', serie_id: serie, numero_volume: 1, variante_de: ids[0] })
    await marcar(ids[0])
    expect(await marca(ids[0])).toBe(true)
    await db.query(`update itens set estado = 'comprado' where id = $1`, [variante])
    expect((await db.query<{ estado: string }>(`select estado from itens where id = $1`, [ids[0]])).rows[0].estado).toBe('comprado')
    expect(await marca(ids[0])).toBe(false)
  })

  it('6. INSERT com melhor_da_serie = true grava false', async () => {
    const { serie } = await serieComLidos('Insert', 2)
    const { rows } = await db.query<{ melhor_da_serie: boolean }>(
      `insert into itens(user_id, serie_id, titulo, numero_volume, estado, melhor_da_serie) values (auth.uid(), $1, 'ins', 9, 'lido', true) returning melhor_da_serie`,
      [serie]
    )
    expect(rows[0].melhor_da_serie).toBe(false)
  })

  it('7. outro usuário não marca item alheio; sem login recusa', async () => {
    const { ids } = await serieComLidos('Alheio', 2)
    expect(await como(BETO, () => erro(() => marcar(ids[0])))).toContain('item_nao_encontrado')
    expect(await marca(ids[0])).toBe(false)
    await db.query(`select set_config('app.uid','',false)`)
    expect(await erro(() => marcar(ids[0]))).toContain('nao_autenticado')
    await db.query(`select set_config('app.uid','${U}',false)`)
  })

  describe('vitrine e rankings', () => {
    const doBeto = (secao: string, serie: string | null = null) =>
      db.query<Record<string, unknown>>(`select * from amigo_itens('beto', $1, $2)`, [secao, serie]).then((r) => r.rows)
    const doLink = (token: string, secao: string, serie: string | null = null) =>
      db.query<Record<string, unknown>>(`select * from link_itens($1, $2, $3)`, [token, secao, serie]).then((r) => r.rows)
    const escopoDoBeto = (escopo: string) => admin(`update perfis set escopo_amigos = '${escopo}' where user_id = '${BETO}'`)
    let serieBeto: string
    let p: string
    let q: string

    beforeAll(async () => {
      await como(BETO, async () => {
        serieBeto = await serieDe('Vitrine')
        // P é mais antigo que Q: sem a marca, a ordem do ranking é Q, P (created_at desc).
        p = await salvar({ titulo: 'Vit P', serie_id: serieBeto, numero_volume: 1, nota: 4 })
        q = await salvar({ titulo: 'Vit Q', serie_id: serieBeto, numero_volume: 2, nota: 4 })
        await marcar(p)
      })
      await admin(`update itens set created_at = now() - interval '2 days' where id = '${p}'; update itens set created_at = now() - interval '1 day' where id = '${q}';`)
    })

    it('8. amigo vê a marca só com notas_criticas + lidos; o link público nunca vê', async () => {
      const marcaDe = (linhas: Record<string, unknown>[], id: string) => linhas.find((x) => x.id === id)?.melhor_da_serie
      expect(marcaDe(await doBeto('serie', serieBeto), p)).toBe(true)
      expect(marcaDe(await doBeto('serie', serieBeto), q)).toBe(false)
      expect(marcaDe(await doBeto('ranking'), p)).toBe(true)
      await escopoDoBeto('{lidos,colecao,series,ranking}')
      expect(marcaDe(await doBeto('serie', serieBeto), p)).toBe(false)
      expect(marcaDe(await doBeto('ranking'), p)).toBe(false)
      await escopoDoBeto('{notas_criticas,colecao,series,ranking}')
      expect(marcaDe(await doBeto('serie', serieBeto), p)).toBe(false)
      await escopoDoBeto('{notas_criticas,lidos,colecao,series,ranking}')
      expect(marcaDe(await doBeto('serie', serieBeto), p)).toBe(true)
      // link com todos os escopos: nunca
      const token = (await como(BETO, () => db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,lidos,notas_criticas,series,ranking}'::text[]) t`))).rows[0].t
      expect(marcaDe(await doLink(token, 'serie', serieBeto), p)).toBe(false)
      expect(marcaDe(await doLink(token, 'ranking'), p)).toBe(false)
    })

    it('10. no ranking, notas iguais: o marcado vem primeiro para o amigo; no link a ordem antiga continua', async () => {
      const ordem = (linhas: Record<string, unknown>[]) => linhas.map((x) => x.id).filter((id) => id === p || id === q)
      expect(ordem(await doBeto('ranking'))).toEqual([p, q])
      const token = (await como(BETO, () => db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,lidos,notas_criticas,series,ranking}'::text[]) t`))).rows[0].t
      expect(ordem(await doLink(token, 'ranking'))).toEqual([q, p])
      // uma nota maior nunca fica atrás da marca
      const r = await como(BETO, () => salvar({ titulo: 'Vit R', serie_id: serieBeto, numero_volume: 3, nota: 5 }))
      const geral = (await doBeto('ranking')).map((x) => x.id).filter((id) => id === p || id === q || id === r)
      expect(geral).toEqual([r, p, q])
    })

    it('9. ranking_amigos: n_melhor conta amigos com a marca, desempata e ignora quem não compartilha notas; meu_melhor', async () => {
      await admin(`delete from itens; delete from series;`)
      // Zeta e Alfa: mesmas notas, mesmos leitores. Sem a marca, Alfa vem primeiro (título). Beto e Carla marcam Zeta; Edu marca Alfa.
      const leitores = [
        { uid: BETO, marca: 'zeta' },
        { uid: CARLA, marca: 'zeta' },
        { uid: EDU, marca: 'alfa' },
      ]
      for (const { uid, marca: alvo } of leitores) {
        await como(uid, async () => {
          const serie = await serieDe(`Série ${uid.slice(0, 4)}`)
          const z = await salvar({ titulo: 'Zeta', obra_chave: 'zeta|1|hq', serie_id: serie, numero_volume: 1, nota: 4, lido_em: '2026-03-01' })
          const a = await salvar({ titulo: 'Alfa', obra_chave: 'alfa|1|hq', serie_id: serie, numero_volume: 2, nota: 4, lido_em: '2026-03-01' })
          await marcar(alvo === 'zeta' ? z : a)
        })
      }
      // Gui não compartilha notas: sua marca e sua nota não contam.
      await como(GUI, async () => {
        const serie = await serieDe('Série gui')
        const z = await salvar({ titulo: 'Zeta', obra_chave: 'zeta|1|hq', serie_id: serie, numero_volume: 1, nota: 5, lido_em: '2026-03-01' })
        await salvar({ titulo: 'Alfa', obra_chave: 'alfa|1|hq', serie_id: serie, numero_volume: 2, nota: 5, lido_em: '2026-03-01' })
        await marcar(z)
      })
      // Ana leu os dois; marcou Zeta.
      const sa = await serieDe('Série ana')
      const za = await salvar({ titulo: 'Zeta', obra_chave: 'zeta|1|hq', serie_id: sa, numero_volume: 1, nota: 2 })
      await salvar({ titulo: 'Alfa', obra_chave: 'alfa|1|hq', serie_id: sa, numero_volume: 2, nota: 2 })
      await marcar(za)

      const rank = async (ordem: string) =>
        (await db.query<Record<string, unknown>>(`select * from ranking_amigos(null, null, null, $1, false, 30, 0)`, [ordem])).rows
      for (const ordem of ['nota', 'media']) {
        const linhas = (await rank(ordem)).filter((l) => l.titulo === 'Zeta' || l.titulo === 'Alfa')
        expect(linhas.map((l) => l.titulo)).toEqual(['Zeta', 'Alfa'])
        expect(linhas[0]).toMatchObject({ n: 3, n_melhor: 2, meu_melhor: true })
        expect(linhas[1]).toMatchObject({ n: 3, n_melhor: 1, meu_melhor: false })
      }
      // `lidos` e `recentes` não mudam: Alfa vem antes de Zeta pelo título (tudo o mais igual).
      const porLidos = (await rank('lidos')).filter((l) => l.titulo === 'Zeta' || l.titulo === 'Alfa')
      expect(porLidos.map((l) => l.titulo)).toEqual(['Alfa', 'Zeta'])
      // meu_melhor só vale com o meu item lido: volta a comprado e a marca de Ana cai (e some do retorno)
      await db.query(`update itens set estado = 'comprado' where id = $1`, [za])
      const depois = (await rank('nota')).find((l) => l.titulo === 'Zeta')!
      expect(depois.meu_melhor).toBe(false)
    })
  })

  it('a 0030 não toca nas migrations 0001–0029 (nenhuma menção ao nome novo)', () => {
    for (const f of ['0023_ranking_amigos', '0024_spoiler_na_critica', '0029_leituras_blindar_update']) {
      expect(readFileSync(path.join(PASTA, `${f}.sql`), 'utf8')).not.toContain('melhor_da_serie')
    }
  })
})

describe('notificações (migration 0033)', () => {
  // Ana (U, dona dos posts), Beto (amigo), Caio (desconhecido) e Dani (pede amizade a Ana).
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const DANI = '66666666-6666-6666-6666-666666666666'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const lido = async (titulo: string) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo, tipo: 'hq', estado: 'lido', prioridade: 0 })])).rows[0].id
  const lista = async () => (await db.query<Record<string, unknown>>(`select * from notificacoes_listar()`)).rows
  const naoLidas = async () => (await db.query<{ n: number }>(`select notificacoes_contar_nao_lidas() n`)).rows[0].n
  const doTipo = async (tipo: string) => (await lista()).filter((r) => r.tipo === tipo)
  /** Conta as linhas como superusuário: como `authenticated` a RLS sem política esconde tudo. */
  const total = async () => {
    await db.query(`reset role`)
    try {
      return Number((await db.query<{ n: string }>(`select count(*) n from notificacoes`)).rows[0].n)
    } finally {
      await db.query(`set role authenticated`)
    }
  }

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DANI}') on conflict do nothing;
      delete from notificacoes; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, nome_exibicao) values ('${U}', 'ana', 'Ana'), ('${OUTRO}', 'beto', 'Beto'), ('${CAIO}', 'caio', null), ('${DANI}', 'dani', 'Dani');
    `)
    // Beto é amigo de Ana (aceito); o pedido dele já gerou aviso para Ana, que limpamos para os testes de feed.
    const idBeto = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    await db.query(`select feed_configurar(true)`)
    await admin(`delete from notificacoes`)
    // O aviso de leitura (0045) tem o bloco dele; desligado aqui para estes testes contarem só os da 0033.
    await admin(`alter table itens disable trigger trg_notificar_leitura_nova; alter table itens disable trigger trg_notificar_leitura_mudou`)
  })
  afterAll(async () => {
    await admin(`alter table itens enable trigger trg_notificar_leitura_nova; alter table itens enable trigger trg_notificar_leitura_mudou`)
  })

  it('as tabelas não têm acesso direto e ninguém lê o aviso alheio', async () => {
    const id = await lido('Decomposição')
    await como(OUTRO, () => db.query(`select feed_curtir($1)`, [id]))
    expect(await naoLidas()).toBe(1)
    // O grant em bloco do teste devolve privilégio de tabela; o que vale é a RLS sem política (nenhuma linha).
    expect((await db.query(`select * from notificacoes`)).rows).toHaveLength(0)
    // Beto (o autor) e Caio não veem o aviso de Ana.
    await como(OUTRO, async () => {
      expect(await lista()).toHaveLength(0)
      expect(await naoLidas()).toBe(0)
    })
    await como(CAIO, async () => expect(await lista()).toHaveLength(0))
    // E não conseguem marcá-lo como lido.
    await como(OUTRO, () => db.query(`select notificacoes_marcar_lidas(null)`))
    expect(await naoLidas()).toBe(1)
    await db.query(`select notificacoes_marcar_lidas(null)`)
    await admin(`delete from notificacoes; delete from feed_curtidas`)
  })

  it('curtida: uma só por autor e item, a própria não notifica, descurtir remove a não lida', async () => {
    const id = await lido('Curtida')
    await db.query(`select feed_curtir($1)`, [id]) // a própria
    expect(await total()).toBe(0)
    await como(OUTRO, async () => {
      await db.query(`select feed_curtir($1)`, [id])
      await db.query(`select feed_curtir($1)`, [id]) // repetida
    })
    const [n] = await doTipo('curtida')
    expect(await total()).toBe(1)
    expect(n).toMatchObject({ autor_apelido: 'beto', autor_nome: 'Beto', titulo: 'Curtida', lida: false })
    // Só ids e nomes: nenhuma coluna de nota, crítica ou texto.
    expect(Object.keys(n).sort()).toEqual(['autor_apelido', 'autor_nome', 'criado_em', 'id', 'item_id', 'lida', 'lote_qtd', 'numero_volume', 'reacao', 'serie_nome', 'tipo', 'titulo'])
    // Descurtir remove a não lida; curtir de novo cria outra (uma só).
    await como(OUTRO, () => db.query(`select feed_descurtir($1)`, [id]))
    expect(await total()).toBe(0)
    await como(OUTRO, () => db.query(`select feed_curtir($1)`, [id]))
    expect(await total()).toBe(1)
    // Depois de lida, descurtir e curtir de novo NÃO gera aviso novo e a lida fica.
    await db.query(`select notificacoes_marcar_lidas(null)`)
    expect(await naoLidas()).toBe(0)
    await como(OUTRO, async () => {
      await db.query(`select feed_descurtir($1)`, [id])
      await db.query(`select feed_curtir($1)`, [id])
    })
    expect(await total()).toBe(1)
    expect(await naoLidas()).toBe(0)
  })

  it('comentário: um por comentário, sem o texto; apagar remove a não lida; desconhecido não consegue comentar', async () => {
    const id = await lido('Conversa')
    await db.query(`select feed_comentar($1, 'eu mesma')`, [id])
    expect(await total()).toBe(1) // só a curtida do teste anterior (lida)
    const c1 = await como(OUTRO, async () => (await db.query<{ c: string }>(`select feed_comentar($1, 'Segredo do final!') c`, [id])).rows[0].c)
    await como(OUTRO, () => db.query(`select feed_comentar($1, 'Outro')`, [id]))
    const novos = await doTipo('comentario')
    expect(novos).toHaveLength(2)
    expect(JSON.stringify(novos)).not.toContain('Segredo')
    expect(await naoLidas()).toBe(2)
    await como(OUTRO, () => db.query(`select feed_apagar_comentario($1)`, [c1]))
    expect(await doTipo('comentario')).toHaveLength(1)
    // O comentário já lido fica como histórico mesmo se apagado.
    await db.query(`select notificacoes_marcar_lidas(null)`)
    const [resto] = await como(OUTRO, async () => (await db.query<{ id: string }>(`select id from feed_comentarios_listar($1) where meu`, [id])).rows)
    await como(OUTRO, () => db.query(`select feed_apagar_comentario($1)`, [resto.id]))
    expect(await doTipo('comentario')).toHaveLength(1)
    await como(CAIO, () => expect(db.query(`select feed_comentar($1, 'oi')`, [id])).rejects.toThrow('item_nao_encontrado'))
    expect(await doTipo('comentario')).toHaveLength(1)
  })

  it('só notifica quem podia ver o item e some se o item sai do feed', async () => {
    const id = await lido('Oculto depois')
    await como(OUTRO, () => db.query(`select feed_curtir($1)`, [id]))
    expect(await naoLidas()).toBe(1)
    await db.query(`select feed_ocultar($1, true)`, [id])
    expect(await naoLidas()).toBe(0)
    expect((await lista()).map((r) => r.titulo)).not.toContain('Oculto depois')
    await db.query(`select feed_ocultar($1, false)`, [id])
    expect(await naoLidas()).toBe(1)
    // Item oculto: o amigo nem consegue curtir, então nada é criado.
    const escondido = await lido('Escondido')
    await db.query(`select feed_ocultar($1, true)`, [escondido])
    const antes = await total()
    await como(OUTRO, () => expect(db.query(`select feed_curtir($1)`, [escondido])).rejects.toThrow('item_nao_encontrado'))
    expect(await total()).toBe(antes)
    // Ex-amigo: o aviso antigo some da lista.
    const idAmizade = (await db.query<{ amizade_id: string }>(`select amizade_id from amigos_listar() where apelido = 'beto'`)).rows[0].amizade_id
    await db.query(`select amizade_desfazer($1)`, [idAmizade])
    expect(await naoLidas()).toBe(0)
    const novo = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [novo])
    expect(await naoLidas()).toBe(1)
  })

  it('amizade: pedido avisa o destinatário, aceite avisa quem pediu, recusa remove o aviso, convite avisa quem o gerou', async () => {
    await admin(`delete from notificacoes`)
    const pedido = await como(DANI, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    const [p] = await doTipo('amizade_pedido')
    expect(p).toMatchObject({ autor_apelido: 'dani', item_id: null, lida: false })
    await como(DANI, async () => expect(await lista()).toHaveLength(0)) // quem pediu não recebe
    // Recusar remove o aviso não lido.
    await db.query(`select amizade_responder($1, false)`, [pedido])
    expect(await total()).toBe(0)
    // Pede de novo e Ana aceita: o aviso do pedido sai e Dani recebe "aceitou".
    const pedido2 = await como(DANI, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    expect(await doTipo('amizade_pedido')).toHaveLength(1)
    await db.query(`select amizade_responder($1, true)`, [pedido2])
    expect(await doTipo('amizade_pedido')).toHaveLength(0)
    await como(DANI, async () => {
      const [a] = await doTipo('amizade_aceita')
      expect(a).toMatchObject({ autor_apelido: 'ana', lida: false })
      expect(await naoLidas()).toBe(1)
    })
    // Convite por link: a amizade nasce aceita e quem gerou o convite (Caio) é avisado.
    const codigo = await como(CAIO, async () => (await db.query<{ c: string }>(`select convite_gerar() c`)).rows[0].c)
    await db.query(`select convite_aceitar($1)`, [codigo])
    await como(CAIO, async () => expect((await doTipo('amizade_aceita'))[0]).toMatchObject({ autor_apelido: 'ana' }))
    // "Pedir de volta" também é um aceite: Ana pede a Caio? Já são amigos; usa outro par (Beto ↔ Dani).
    const bd = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('dani') id`)).rows[0].id)
    await como(DANI, async () => expect(await doTipo('amizade_pedido')).toHaveLength(1))
    await como(DANI, () => db.query(`select amizade_solicitar('beto')`)) // aceita pedindo de volta
    await como(DANI, async () => expect(await doTipo('amizade_pedido')).toHaveLength(0))
    await como(OUTRO, async () => expect((await doTipo('amizade_aceita')).map((r) => r.autor_apelido)).toContain('dani'))
    expect(bd).toBeTruthy()
  })

  it('0034: o aviso "aceitou seu pedido" de quem desfez a amizade some da lista e do contador (e volta se fizerem as pazes)', async () => {
    // Dani e Ana já são amigas (teste anterior). Dani aceitou um pedido de Ana: Ana tem o aviso "Dani aceitou".
    const amizadeAtual = async () => (await db.query<{ id: string }>(`select id from amizades where status = 'aceita' and ((solicitante = '${U}' and destinatario = '${DANI}') or (solicitante = '${DANI}' and destinatario = '${U}'))`)).rows
    await admin(`delete from notificacoes; insert into notificacoes (user_id, tipo, autor_id, ref_id) values ('${U}', 'amizade_aceita', '${DANI}', gen_random_uuid())`)
    expect((await amizadeAtual()).length).toBe(1)
    expect((await doTipo('amizade_aceita')).map((r) => r.autor_apelido)).toEqual(['dani'])
    expect(await naoLidas()).toBe(1)
    // Ana desfaz a amizade: o aviso deixa de aparecer, e a lista e o contador concordam.
    await db.query(`select amizade_desfazer($1)`, [(await amizadeAtual())[0].id])
    expect(await doTipo('amizade_aceita')).toHaveLength(0)
    expect(await lista()).toHaveLength(0)
    expect(await naoLidas()).toBe(0)
    // A linha continua no banco (só fica escondida).
    expect(await total()).toBe(1)
    // O pedido de amizade de quem ainda não é amigo continua aparecendo, na lista e no contador.
    await como(DANI, () => db.query(`select amizade_solicitar('ana')`))
    expect((await doTipo('amizade_pedido')).map((r) => r.autor_apelido)).toEqual(['dani'])
    expect(await naoLidas()).toBe(1)
    expect((await lista()).filter((r) => !r.lida)).toHaveLength(await naoLidas())
    // Fazem as pazes (Ana aceita o pedido): o aviso antigo volta a valer; lista e contador seguem iguais.
    const pedido = (await db.query<{ id: string }>(`select id from amizades where status = 'pendente'`)).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [pedido])
    expect((await amizadeAtual()).length).toBe(1)
    expect((await doTipo('amizade_aceita')).map((r) => r.autor_apelido)).toEqual(['dani'])
    expect((await lista()).filter((r) => !r.lida)).toHaveLength(await naoLidas())
    await admin(`delete from notificacoes`)
  })

  it('marcar como lida: por ids ou todas, só as próprias; contador acompanha', async () => {
    await admin(`delete from notificacoes`)
    const a = await lido('Lida 1')
    const b = await lido('Lida 2')
    await como(OUTRO, async () => {
      await db.query(`select feed_curtir($1)`, [a])
      await db.query(`select feed_curtir($1)`, [b])
    })
    expect(await naoLidas()).toBe(2)
    const [primeira] = await lista()
    await como(OUTRO, async () => expect((await db.query<{ n: number }>(`select notificacoes_marcar_lidas(array[$1]::uuid[]) n`, [primeira.id])).rows[0].n).toBe(0))
    expect(await naoLidas()).toBe(2)
    expect((await db.query<{ n: number }>(`select notificacoes_marcar_lidas(array[$1]::uuid[]) n`, [primeira.id])).rows[0].n).toBe(1)
    expect(await naoLidas()).toBe(1)
    expect((await db.query<{ n: number }>(`select notificacoes_marcar_lidas(null) n`)).rows[0].n).toBe(1)
    expect(await naoLidas()).toBe(0)
    // Lidas há mais de 90 dias são apagadas na próxima marcação.
    await admin(`update notificacoes set lida_em = now() - interval '91 days'`)
    await db.query(`select notificacoes_marcar_lidas(null)`)
    expect(await total()).toBe(0)
  })

  it('apagar a conta ou o item do autor leva os avisos junto; sem login nada funciona', async () => {
    const id = await lido('Efêmero')
    await como(OUTRO, () => db.query(`select feed_curtir($1)`, [id]))
    expect(await total()).toBe(1)
    await admin(`delete from itens where id = '${id}'`)
    expect(await total()).toBe(0)
    await db.query(`select set_config('app.uid','',false)`)
    expect(await lista()).toHaveLength(0)
    expect(await naoLidas()).toBe(0)
    await expect(db.query(`select notificacoes_marcar_lidas(null)`)).rejects.toThrow('nao_autenticado')
    await db.query(`select set_config('app.uid','${U}',false)`)
  })

  describe('Web Push: assinaturas e preferências', () => {
    const assinar = (endpoint: string, ua = 'iPhone') => db.query(`select push_assinar($1, 'chave-p256dh', 'chave-auth', $2)`, [endpoint, ua])
    const meus = async () => (await db.query<{ endpoint: string }>(`select endpoint from push_assinaturas order by endpoint`)).rows.map((r) => r.endpoint)

    it('cada um vê só as suas; reassinar o mesmo aparelho não duplica; endpoint inválido é recusado', async () => {
      await admin(`delete from push_assinaturas; delete from push_preferencias`)
      await assinar('https://fcm.googleapis.com/fcm/send/a')
      await assinar('https://fcm.googleapis.com/fcm/send/a')
      await como(OUTRO, async () => {
        await assinar('https://fcm.googleapis.com/fcm/send/b')
        expect(await meus()).toEqual(['https://fcm.googleapis.com/fcm/send/b'])
      })
      expect(await meus()).toEqual(['https://fcm.googleapis.com/fcm/send/a'])
      await expect(assinar('http://inseguro/x')).rejects.toThrow('push_assinatura_invalida')
      await expect(assinar('https://push.exemplo/a')).rejects.toThrow('push_assinatura_invalida')
      await expect(db.query(`select push_assinar('https://x/y', '', 'a', null)`)).rejects.toThrow('push_assinatura_invalida')
      // Mesmo aparelho, outra conta: a assinatura muda de dono.
      await como(OUTRO, () => assinar('https://fcm.googleapis.com/fcm/send/a'))
      expect(await meus()).toEqual([])
      // Desassinar só mexe na própria.
      await db.query(`select push_desassinar('https://fcm.googleapis.com/fcm/send/b')`)
      await como(OUTRO, async () => expect(await meus()).toEqual(['https://fcm.googleapis.com/fcm/send/a', 'https://fcm.googleapis.com/fcm/send/b']))
      await como(OUTRO, () => db.query(`select push_desassinar('https://fcm.googleapis.com/fcm/send/b')`))
      await como(OUTRO, async () => expect(await meus()).toEqual(['https://fcm.googleapis.com/fcm/send/a']))
    })

    it('0034: só aceita endpoint https dos serviços de push dos navegadores (os 4 passam; http, IP, localhost e host parecido não)', async () => {
      await admin(`delete from push_assinaturas; delete from push_preferencias`)
      const validos = [
        'https://fcm.googleapis.com/fcm/send/abc',
        'https://updates.push.services.mozilla.com/wpush/v2/abc',
        'https://web.push.apple.com/QGxyz',
        'https://wns2-by3p.notify.windows.com/w/?token=abc',
        'https://FCM.googleapis.com:443/fcm/send/maiuscula',
      ]
      for (const e of validos) await assinar(e)
      expect(await meus()).toHaveLength(validos.length)
      const invalidos = [
        'http://fcm.googleapis.com/fcm/send/abc',
        'https://142.250.1.1/fcm/send/abc',
        'https://10.0.0.5/x',
        'https://[::1]/x',
        'https://localhost/x',
        'https://localhost:3000/x',
        'https://fcm.googleapis.com.evil.com/fcm/send/abc',
        'https://evilfcm.googleapis.com/x',
        'https://web.push.apple.com.evil.com/x',
        'https://push.apple.com/x',
        'https://xpush.apple.com/x',
        'https://fcm.googleapis.com@evil.com/x',
        'https://user:pass@fcm.googleapis.com/x',
        'https://fcm.googleapis.com:8443/x',
        'https://example.com/push',
        'ftp://fcm.googleapis.com/x',
        '',
      ]
      for (const e of invalidos) await expect(assinar(e), e).rejects.toThrow('push_assinatura_invalida')
      expect(await meus()).toHaveLength(validos.length)
    })

    it('preferências: padrão ligado ao assinar; cada pessoa só lê e altera as suas', async () => {
      await admin(`delete from push_assinaturas; delete from push_preferencias`)
      await assinar('https://fcm.googleapis.com/fcm/send/c')
      const { rows } = await db.query<Record<string, boolean>>(`select * from push_preferencias`)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ notif_push_curtidas: true, notif_push_comentarios: true, notif_push_amizades: true })
      await db.query(`select push_preferencias_definir(false, true, false)`)
      expect((await db.query<Record<string, boolean>>(`select * from push_preferencias`)).rows[0]).toMatchObject({ notif_push_curtidas: false, notif_push_comentarios: true, notif_push_amizades: false })
      await como(OUTRO, async () => expect((await db.query(`select * from push_preferencias`)).rows).toHaveLength(0))
      await expect(db.query(`select push_preferencias_definir(null, true, true)`)).rejects.toThrow('valor_invalido')
    })
  })

  it('a 0034 não altera migrations anteriores e não mexe em tabelas (só create or replace de duas funções)', () => {
    const sql = readFileSync(path.join(PASTA, '0034_push_endpoint_e_aviso_de_ex_amigo.sql'), 'utf8')
    expect(sql).not.toMatch(/\b(create|alter|drop)\s+table\b/i)
    expect(sql).not.toMatch(/\bdrop\s+function\b/i)
    expect(readFileSync(path.join(PASTA, '0033_notificacoes.sql'), 'utf8')).toContain("p_endpoint !~ '^https://'") // a 0033 segue como foi aplicada
  })

  it('a 0033 não altera as migrations anteriores (nenhuma menção ao nome novo)', () => {
    for (const f of ['0014_amigos_presentes_emprestimos', '0018_feed_amigos', '0031_feed_desfazer_e_nota_do_grupo', '0032_feed_capa_do_melhor_volume']) {
      expect(readFileSync(path.join(PASTA, `${f}.sql`), 'utf8')).not.toContain('notificacoes')
    }
  })
})

describe('"Li hoje": lote de leituras e card único no feed (migration 0035)', () => {
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const feed = async () => (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows
  const serie = async (nome: string) =>
    (await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true })])).rows[0].s
  const comprado = async (titulo: string, extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo, tipo: 'hq', estado: 'comprado', prioridade: 0, ...extra })])).rows[0].id
  /** Três volumes de três obras diferentes (duas séries e um avulso), todos comprados. */
  const trio = async (prefixo: string) => {
    const [sa, sb] = [await serie(`${prefixo} A`), await serie(`${prefixo} B`)]
    return [
      await comprado(`${prefixo} A 1`, { serie_id: sa, numero_volume: 1 }),
      await comprado(`${prefixo} B 7`, { serie_id: sb, numero_volume: 7 }),
      await comprado(`${prefixo} Avulso`),
    ]
  }
  const lote = (data: string | null, itens: object[]) => db.query<{ r: { marcados: number; lote_id: string | null } }>(`select itens_marcar_lidos_lote($1, $2::jsonb) r`, [data, JSON.stringify(itens)])
  const linha = async (id: string) => (await db.query<Record<string, unknown>>(`select estado, lido_em::text, nota, critica, critica_spoiler, feed_lote_id from itens where id = $1`, [id])).rows[0]
  const hoje = async () => (await db.query<{ h: string }>(`select (now() at time zone 'America/Sao_Paulo')::date::text h`)).rows[0].h
  const doCard = async (loteId: string) => (await feed()).filter((r) => r.lote_id === loteId)

  beforeAll(async () => {
    await admin(`
      delete from notificacoes; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, nome_exibicao) values ('${U}', 'ana', 'Ana'), ('${OUTRO}', 'beto', 'Beto');
    `)
    const idBeto = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    await db.query(`select feed_configurar(true)`)
  })

  describe('itens_marcar_lidos_lote', () => {
    it('grava o lote todo: lido, uma data só, nota/crítica/spoiler de cada um e o mesmo lote', async () => {
      const [a, b, c] = await trio('Grava')
      const r = (await lote('2026-11-15', [
        { item_id: a, nota: 4.5, critica: 'Muito bom', critica_spoiler: true },
        { item_id: b },
        { item_id: c, nota: 3, critica: '  ' },
      ])).rows[0].r
      expect(r.marcados).toBe(3)
      expect(r.lote_id).toBeTruthy()
      const [la, lb, lc] = [await linha(a), await linha(b), await linha(c)]
      expect([la.estado, lb.estado, lc.estado]).toEqual(['lido', 'lido', 'lido'])
      expect([la.lido_em, lb.lido_em, lc.lido_em]).toEqual(['2026-11-15', '2026-11-15', '2026-11-15'])
      expect(la).toMatchObject({ nota: '4.5', critica: 'Muito bom', critica_spoiler: true })
      expect(lb).toMatchObject({ nota: null, critica: null, critica_spoiler: false }) // "Pular": só marca
      expect(Number(lc.nota)).toBe(3)
      expect(lc.critica).toBeNull() // crítica em branco não vira crítica
      expect(new Set([la.feed_lote_id, lb.feed_lote_id, lc.feed_lote_id])).toEqual(new Set([r.lote_id]))
      // A leitura de cada volume (0025) nasce com a data do lote.
      const { rows } = await db.query<{ lido_em: string }>(`select lido_em::text from leituras where item_id = any ($1) order by lido_em`, [[a, b, c]])
      expect(rows.map((x) => x.lido_em)).toEqual(['2026-11-15', '2026-11-15', '2026-11-15'])
    })

    it('sem data vale hoje; data futura é recusada e nada é gravado', async () => {
      const [a, b] = await trio('Data')
      await lote(null, [{ item_id: a }, { item_id: b }])
      expect((await linha(a)).lido_em).toBe(await hoje())
      const [c, d] = await trio('DataFutura')
      await expect(lote('2999-01-01', [{ item_id: c }, { item_id: d }])).rejects.toThrow('data_futura')
      expect((await linha(c)).estado).toBe('comprado')
    })

    it('é tudo ou nada: um volume que não está comprado, de outra pessoa ou repetido derruba o lote inteiro', async () => {
      const [a, b, c] = await trio('Atomico')
      const lido = await comprado('Já lido', { estado: 'lido' })
      const desejo = await comprado('Desejo', { estado: 'desejo' })
      await expect(lote(null, [{ item_id: a, nota: 5 }, { item_id: lido }])).rejects.toThrow('lote_item_indisponivel')
      await expect(lote(null, [{ item_id: a }, { item_id: desejo }])).rejects.toThrow('lote_item_indisponivel')
      await expect(lote(null, [{ item_id: a }, { item_id: a }])).rejects.toThrow('lote_repetido')
      await expect(lote(null, [{ item_id: a }, { item_id: b, nota: 4.3 }])).rejects.toThrow('nota_invalida')
      await expect(lote(null, [{ item_id: a }, { item_id: b, critica: 'x'.repeat(2001) }])).rejects.toThrow('critica_longa')
      await expect(lote(null, [{ item_id: a }, { item_id: 'nao-e-uuid' }])).rejects.toThrow('lote_invalido')
      await expect(lote(null, [])).rejects.toThrow('lote_vazio')
      // Volume de outra pessoa (a RLS esconde): cai igual a um inexistente.
      const alheio = await como(OUTRO, () => comprado('Do Beto'))
      await expect(lote(null, [{ item_id: a }, { item_id: alheio }])).rejects.toThrow('lote_item_indisponivel')
      for (const id of [a, b, c]) expect(await linha(id)).toMatchObject({ estado: 'comprado', nota: null, feed_lote_id: null })
      await como(OUTRO, async () => expect((await linha(alheio)).estado).toBe('comprado'))
    })

    it('lote de 1 volume é leitura normal (sem lote)', async () => {
      const a = await comprado('Sozinho')
      const r = (await lote(null, [{ item_id: a, nota: 2 }])).rows[0].r
      expect(r).toEqual({ marcados: 1, lote_id: null })
      expect(await linha(a)).toMatchObject({ estado: 'lido', feed_lote_id: null })
      expect(Number((await linha(a)).nota)).toBe(2)
    })

    it('mantém nota e crítica que o volume já tinha quando o passo não traz nenhuma (como o "Marcar como lido")', async () => {
      const [a, b] = await trio('Mantem')
      await admin(`update itens set nota = 4, critica = 'Antiga', critica_spoiler = true where id = '${a}'`)
      await lote(null, [{ item_id: a }, { item_id: b }])
      expect(await linha(a)).toMatchObject({ critica: 'Antiga', critica_spoiler: true })
      expect(Number((await linha(a)).nota)).toBe(4)
    })

    it('o lote some quando o volume deixa de ser lido: marcar de novo é uma leitura normal', async () => {
      const [a, b] = await trio('Limpa')
      await lote(null, [{ item_id: a }, { item_id: b }])
      await db.query(`update itens set estado = 'comprado' where id = $1`, [a])
      expect((await linha(a)).feed_lote_id).toBeNull()
      await db.query(`update itens set estado = 'lido' where id = $1`, [a])
      expect((await linha(a)).feed_lote_id).toBeNull()
      expect((await linha(b)).feed_lote_id).toBeTruthy()
    })

    it('exige login', async () => {
      const a = await comprado('SemLogin')
      await db.query(`select set_config('app.uid','',false)`)
      try {
        await expect(lote(null, [{ item_id: a }])).rejects.toThrow('nao_autenticado')
      } finally {
        await db.query(`select set_config('app.uid','${U}',false)`)
      }
    })
  })

  describe('feed', () => {
    it('lote de séries diferentes vira UM card, com os volumes e a visibilidade de cada um', async () => {
      const [a, b, c] = await trio('Card')
      const r = (await lote(null, [
        { item_id: a, nota: 5, critica: 'Obra-prima', critica_spoiler: true },
        { item_id: b, nota: 3 },
        { item_id: c },
      ])).rows[0].r
      const dono = await doCard(r.lote_id!)
      expect(dono).toHaveLength(1)
      expect(dono[0]).toMatchObject({ qtd: 3, serie_nome: null, serie_nota: null, serie_critica: null, proprio: true })
      const itens = dono[0].lote_itens as { item_id: string; serie_nome: string | null; titulo: string; nota: number | null; critica: string | null; critica_spoiler: boolean }[]
      expect(itens.map((i) => i.titulo)).toEqual(['Card A 1', 'Card B 7', 'Card Avulso'])
      expect(itens.map((i) => i.serie_nome)).toEqual(['Card A', 'Card B', null])
      expect(itens.map((i) => i.nota)).toEqual([5, 3, null])
      expect(itens[0]).toMatchObject({ critica: 'Obra-prima', critica_spoiler: true })
      expect(new Set(itens.map((i) => i.item_id))).toEqual(new Set([a, b, c]))
      // Nenhum dos três aparece como card separado.
      expect((await feed()).filter((x) => [a, b, c].includes(x.item_id as string) && x.lote_id === null)).toHaveLength(0)
      // O amigo vê o mesmo card (nota e crítica estão no escopo padrão).
      await como(OUTRO, async () => {
        const amigo = await doCard(r.lote_id!)
        expect(amigo).toHaveLength(1)
        expect((amigo[0].lote_itens as { nota: number | null }[]).map((i) => i.nota)).toEqual([5, 3, null])
      })
    })

    it('escopo sem notas_criticas: o amigo vê as capas e os títulos, mas nenhuma nota nem crítica; crítica privada nunca sai', async () => {
      const [a, b, c] = await trio('Escopo')
      const r = (await lote(null, [{ item_id: a, nota: 5, critica: 'Segredo' }, { item_id: b, nota: 2, critica: 'Pública' }, { item_id: c }])).rows[0].r
      await admin(`update itens set critica_privada = true where id = '${a}'`)
      await como(OUTRO, async () => {
        const [card] = await doCard(r.lote_id!)
        const itens = card.lote_itens as { titulo: string; nota: number | null; critica: string | null }[]
        expect(itens.find((i) => i.titulo === 'Escopo A 1')).toMatchObject({ nota: 5, critica: null }) // privada: nota sim, crítica não
        expect(itens.find((i) => i.titulo === 'Escopo B 7')).toMatchObject({ nota: 2, critica: 'Pública' })
      })
      await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos}')`)
      try {
        await como(OUTRO, async () => {
          const [card] = await doCard(r.lote_id!)
          expect(card.qtd).toBe(3)
          expect(card.nota_media).toBeNull()
          for (const i of card.lote_itens as { nota: number | null; critica: string | null; critica_spoiler: boolean }[]) {
            expect(i).toMatchObject({ nota: null, critica: null, critica_spoiler: false })
          }
        })
        // O card do dono segue a mesma regra do card de um volume (0032): a visão vem do escopo, para ele também.
        const [dono] = await doCard(r.lote_id!)
        expect((dono.lote_itens as { nota: number | null }[]).map((i) => i.nota)).toEqual([null, null, null])
      } finally {
        await db.query(`select amigos_escopo_atualizar('{colecao,series,lidos,notas_criticas}')`)
      }
    })

    it('lote de uma obra só segue como o card da série; e o card de lote não engole leitura de fora do lote', async () => {
      const s = await serie('Uma Obra')
      const [v1, v2] = [await comprado('UO 1', { serie_id: s, numero_volume: 1 }), await comprado('UO 2', { serie_id: s, numero_volume: 2 })]
      await lote(null, [{ item_id: v1 }, { item_id: v2 }])
      const card = (await feed()).filter((x) => x.serie_nome === 'Uma Obra')
      expect(card).toHaveLength(1)
      expect(card[0]).toMatchObject({ qtd: 2, lote_id: null, lote_itens: null })

      const [a, b, c] = await trio('Fora')
      const fora = await comprado('Fora do lote') // marcado como lido do jeito de sempre, no mesmo dia
      await db.query(`update itens set estado = 'lido' where id = $1`, [fora])
      await lote(null, [{ item_id: a }, { item_id: b }, { item_id: c }])
      const posts = await feed()
      const solto = posts.find((x) => x.item_id === fora)!
      expect(solto).toMatchObject({ qtd: 1, lote_id: null, lote_itens: null, serie_nome: null })
      expect(posts.find((x) => x.lote_id !== null && (x.lote_itens as { titulo: string }[]).some((i) => i.titulo === 'Fora A 1'))!.qtd).toBe(3)
    })

    it('a coluna nova fica no fim: o app antigo lê o mesmo formato', async () => {
      const { rows } = await db.query<{ column_name: string }>(
        `select unnest(proargnames[array_length(proargmodes, 1) - 0:]) as column_name from pg_proc where proname = 'feed_listar' and false`
      )
      expect(rows).toHaveLength(0)
      const r = await db.query(`select * from feed_listar() limit 1`)
      const nomes = r.fields.map((f) => f.name)
      // 0043 acrescentou as colunas da foto da crítica e a 0048 as da foto da série, sempre no fim.
      expect(nomes.slice(-9)).toEqual(['capa_destaque', 'capa_destaque_item', 'lote_id', 'lote_itens', 'foto_item', 'foto_versao', 'foto_spoiler', 'serie_foto_versao', 'serie_foto_spoiler'])
      expect(nomes.slice(0, 22)).toEqual(['item_id', 'dono_id', 'apelido', 'nome_exibicao', 'avatar_url', 'proprio', 'serie_nome', 'titulo', 'numero_volume', 'tipo', 'capa', 'nota', 'critica', 'critica_spoiler', 'lido_em', 'marcado_em', 'qtd', 'curtidas', 'curti', 'comentarios', 'releitura', 'leitura_id'])
    })
  })

  describe('interações com o card de lote', () => {
    it('curtir e comentar valem para o card (item que o representa); o aviso dá a quantidade de volumes', async () => {
      const [a, b, c] = await trio('Social')
      const r = (await lote(null, [{ item_id: a }, { item_id: b }, { item_id: c }])).rows[0].r
      const [card] = await doCard(r.lote_id!)
      const alvo = card.item_id as string
      await admin(`delete from notificacoes`)
      await como(OUTRO, async () => {
        await db.query(`select feed_curtir($1)`, [alvo])
        await db.query(`select feed_comentar($1, 'Boa semana de leitura')`, [alvo])
      })
      const [c2] = await doCard(r.lote_id!)
      expect(c2).toMatchObject({ curtidas: 1, comentarios: 1, qtd: 3 })
      const avisos = (await db.query<Record<string, unknown>>(`select * from notificacoes_listar()`)).rows
      expect(avisos.map((x) => x.tipo).sort()).toEqual(['comentario', 'curtida'])
      for (const n of avisos) expect(n).toMatchObject({ item_id: alvo, lote_qtd: 3 })
      // Aviso de uma leitura comum não tem quantidade.
      const solto = await comprado('Aviso comum')
      await db.query(`update itens set estado = 'lido' where id = $1`, [solto])
      await como(OUTRO, () => db.query(`select feed_curtir($1)`, [solto]))
      const comum = (await db.query<Record<string, unknown>>(`select * from notificacoes_listar()`)).rows.find((x) => x.item_id === solto)!
      expect(comum.lote_qtd).toBeNull()
    })

    it('tirar do feed leva o card inteiro (todos os volumes do lote) e recolocar traz de volta', async () => {
      const [a, b, c] = await trio('Tirar')
      const r = (await lote(null, [{ item_id: a }, { item_id: b }, { item_id: c }])).rows[0].r
      const [card] = await doCard(r.lote_id!)
      const ids = (await db.query<{ ids: string[] }>(`select feed_ocultar_post($1, true) ids`, [card.item_id])).rows[0].ids
      expect(new Set(ids)).toEqual(new Set([a, b, c]))
      expect(await doCard(r.lote_id!)).toHaveLength(0)
      await como(OUTRO, async () => expect(await doCard(r.lote_id!)).toHaveLength(0))
      // A nota e a crítica continuam nos itens.
      expect((await linha(a)).estado).toBe('lido')

      const tirados = (await db.query<Record<string, unknown>>(`select * from feed_ocultos_listar()`)).rows.filter((x) => (x.item_ids as string[]).includes(a))
      expect(tirados).toHaveLength(1)
      expect(tirados[0]).toMatchObject({ qtd: 3, serie_nome: null })
      expect(new Set(tirados[0].item_ids as string[])).toEqual(new Set([a, b, c]))

      await db.query(`select feed_ocultar_varios($1, false)`, [ids])
      const [volta] = await doCard(r.lote_id!)
      expect(volta.qtd).toBe(3)
    })

    it('tirar do feed um volume solto da mesma série continua tirando só o dele (lote não engole o resto)', async () => {
      const s = await serie('Solto')
      const v1 = await comprado('Solto 1', { serie_id: s, numero_volume: 1 })
      const v2 = await comprado('Solto 2', { serie_id: s, numero_volume: 2 })
      await db.query(`update itens set estado = 'lido' where id = $1`, [v1])
      await db.query(`update itens set estado = 'lido' where id = $1`, [v2])
      const ids = (await db.query<{ ids: string[] }>(`select feed_ocultar_post($1, true) ids`, [v1])).rows[0].ids
      expect(new Set(ids)).toEqual(new Set([v1, v2])) // o card da série de sempre
    })
  })

  it('migration: só acrescenta (coluna nova nula, colunas no fim) e exige login', () => {
    const sql = readFileSync(path.join(PASTA, '0035_li_hoje_lote_no_feed.sql'), 'utf8')
    expect(sql).toContain('alter table itens add column feed_lote_id uuid;')
    expect(sql).toContain('revoke all on function feed_listar(int, timestamptz) from public, anon;')
    expect(sql).toContain('revoke all on function itens_marcar_lidos_lote(date, jsonb) from public, anon;')
    expect(sql).toContain('grant execute on function itens_marcar_lidos_lote(date, jsonb) to authenticated;')
    expect(sql).toContain('grant execute on function notificacoes_listar(int, timestamptz) to authenticated;')
    expect(sql.indexOf('capa_destaque_item uuid,')).toBeLessThan(sql.indexOf('lote_itens jsonb'))
    expect(sql.indexOf('lida boolean,')).toBeLessThan(sql.indexOf('lote_qtd int'))
    // Nada de editar o que já existia: só funções recriadas e a coluna nova.
    expect(sql).not.toMatch(/alter table itens (drop|alter)/)
  })
})

describe('"a caminho": comprei, ainda não chegou (migration 0038)', () => {
  // Ana (U) é a dona; Beto (OUTRO) é amigo aceito com "desejos" e "series" no escopo de amigos.
  const ARQ_CAMINHO = '44444444-5555-6666-7777-888888888888-1700000000002.jpg'
  const ARQ_DESEJO = '55555555-6666-7777-8888-999999999999-1700000000003.jpg'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const comoAnon = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','',false)`)
    await db.query(`reset role`)
    await db.query(`set role anon`)
    try {
      return await fn()
    } finally {
      await db.query(`reset role`)
      await db.query(`set role authenticated`)
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`reset role`)
    try {
      return await fn()
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (id: string | null, dados: object) =>
    (await db.query<{ id: string }>(`select item_salvar($1, $2::jsonb, '{}') id`, [id, JSON.stringify({ titulo: 'Item', tipo: 'manga', estado: 'desejo', ...dados })])).rows[0].id
  const campos = async (id: string) =>
    (await db.query<{ estado: string; pedido_em: string | null; previsao_chegada: string | null; loja: string | null; preco: string | null }>(
      `select estado, pedido_em::text, previsao_chegada::text, loja, preco::text from itens where id = $1`, [id]
    )).rows[0]
  const doAmigo = async (secao: string, serie: string | null = null) =>
    (await como(OUTRO, () => db.query<Record<string, unknown>>(`select * from amigo_itens('ana', $1, $2)`, [secao, serie]))).rows
  const doLink = async (token: string, secao: string, serie: string | null = null) =>
    (await comoAnon(() => db.query<Record<string, unknown>>(`select * from link_itens($1, $2, $3)`, [token, secao, serie]))).rows
  const titulos = (linhas: Record<string, unknown>[]) => linhas.map((l) => l.titulo).sort()

  let serie = ''
  let caminho = ''
  let desejo = ''
  let token = ''

  beforeAll(async () => {
    await admin(async () => {
      await db.exec(`
        grant usage on schema public to anon;
        delete from presentes; delete from compartilhamentos; delete from amizades; delete from favoritos;
        delete from itens; delete from series; delete from perfis;
      `)
      await db.query(`insert into perfis(user_id, apelido, escopo_amigos) values ($1, 'ana', '{colecao,series,lidos,desejos}'), ($2, 'beto', '{colecao}')`, [U, OUTRO])
    })
    const amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    serie = (await db.query<{ id: string }>(`insert into series(user_id, nome, tipo, total_volumes) values ($1, 'Vagabond', 'manga', 3) returning id`, [U])).rows[0].id
    await salvar(null, { titulo: 'Vagabond 1', serie_id: serie, numero_volume: 1, estado: 'comprado' })
    caminho = await salvar(null, {
      titulo: 'Vagabond 2', serie_id: serie, numero_volume: 2, preco: 39.9, loja: 'Amazon', pedido_em: '2026-11-20', previsao_chegada: '2026-12-05',
    })
    desejo = await salvar(null, { titulo: 'Vagabond 3', serie_id: serie, numero_volume: 3 })
    await db.query(`update itens set capa_url = $1 where id = $2`, [`${U}/${ARQ_CAMINHO}`, caminho])
    await db.query(`update itens set capa_url = $1 where id = $2`, [`${U}/${ARQ_DESEJO}`, desejo])
    token = (await db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,series,desejos}') t`)).rows[0].t
  })

  it('o item a caminho continua desejo, com data do pedido, previsão, loja e preço', async () => {
    expect(await campos(caminho)).toEqual({ estado: 'desejo', pedido_em: '2026-11-20', previsao_chegada: '2026-12-05', loja: 'Amazon', preco: '39.90' })
  })

  it('item_salvar sem as chaves novas (app antigo) não apaga a marcação; com chave vazia, apaga', async () => {
    const id = await salvar(null, { titulo: 'Temporário', pedido_em: '2026-11-01', previsao_chegada: '2026-11-10' })
    await salvar(id, { titulo: 'Temporário editado' })
    expect(await campos(id)).toMatchObject({ pedido_em: '2026-11-01', previsao_chegada: '2026-11-10' })
    await salvar(id, { titulo: 'Temporário editado', previsao_chegada: '' })
    expect(await campos(id)).toMatchObject({ pedido_em: '2026-11-01', previsao_chegada: null })
    await salvar(id, { titulo: 'Temporário editado', pedido_em: null })
    expect((await campos(id)).pedido_em).toBeNull()
    await db.query(`delete from itens where id = $1`, [id])
  })

  it('o amigo não vê o item a caminho: nem nos desejos, nem na série, nem na contagem, nem a capa', async () => {
    expect(titulos(await doAmigo('desejos'))).toEqual(['Vagabond 3'])
    expect(titulos(await doAmigo('serie', serie))).toEqual(['Vagabond 1', 'Vagabond 3'])
    const resumo = (await como(OUTRO, () => db.query<{ r: { desejos: number } }>(`select amigo_resumo('ana') r`))).rows[0].r
    expect(Number(resumo.desejos)).toBe(1)
    const capa = async (arq: string) => (await como(OUTRO, () => db.query<{ c: string | null }>(`select amigo_capa('ana', $1) c`, [arq]))).rows[0].c
    expect(await capa(ARQ_CAMINHO)).toBeNull()
    expect(await capa(ARQ_DESEJO)).toBe(`${U}/${ARQ_DESEJO}`)
  })

  it('o link público não vê o item a caminho: nem nos desejos, nem na série, nem na contagem, nem a capa', async () => {
    expect(titulos(await doLink(token, 'desejos'))).toEqual(['Vagabond 3'])
    expect(titulos(await doLink(token, 'serie', serie))).toEqual(['Vagabond 1', 'Vagabond 3'])
    const resumo = (await comoAnon(() => db.query<{ r: { desejos: number } }>(`select link_resumo($1) r`, [token]))).rows[0].r
    expect(Number(resumo.desejos)).toBe(1)
    const capa = async (arq: string) => (await comoAnon(() => db.query<{ c: string | null }>(`select link_capa($1, $2) c`, [token, arq]))).rows[0].c
    expect(await capa(ARQ_CAMINHO)).toBeNull()
    expect(await capa(ARQ_DESEJO)).toBe(`${U}/${ARQ_DESEJO}`)
  })

  it('os campos novos nunca saem para terceiros', async () => {
    const tudo = JSON.stringify([
      await doAmigo('desejos'), await doAmigo('serie', serie), await doAmigo('colecao'),
      await doLink(token, 'desejos'), await doLink(token, 'serie', serie), await doLink(token, 'colecao'),
      (await como(OUTRO, () => db.query(`select amigo_resumo('ana') r`))).rows,
      (await como(OUTRO, () => db.query(`select * from amigo_series('ana')`))).rows,
    ])
    expect(tudo).not.toMatch(/pedido_em|previsao_chegada|2026-11-20|2026-12-05/)
    const colunas = (await admin(() => db.query<{ attname: string }>(
      `select a.attname from pg_attribute a join pg_type t on t.typrelid = a.attrelid where t.typname = 'vitrine_item' and a.attnum > 0`
    ))).rows.map((r) => r.attname)
    expect(colunas).not.toContain('pedido_em')
    expect(colunas).not.toContain('previsao_chegada')
  })

  it('reservar presente recusa item a caminho (como se não existisse); desejo comum continua reservável', async () => {
    await como(OUTRO, () => expect(db.query(`select presente_marcar($1)`, [caminho])).rejects.toThrow('item_nao_encontrado'))
    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [desejo]))
    expect((await admin(() => db.query(`select 1 from presentes where item_id = $1`, [desejo]))).rows).toHaveLength(1)
  })

  it('virar "a caminho" com reserva feita apaga a reserva, sem tocar nas outras', async () => {
    const outro = await salvar(null, { titulo: 'Outro desejo' })
    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [outro]))
    expect((await admin(() => db.query(`select item_id from presentes`))).rows).toHaveLength(2)
    await salvar(desejo, { titulo: 'Vagabond 3', serie_id: serie, numero_volume: 3, pedido_em: '2026-11-27' })
    const restantes = (await admin(() => db.query<{ item_id: string }>(`select item_id from presentes`))).rows.map((r) => r.item_id)
    expect(restantes).toEqual([outro])
    // e some da lista do amigo; o desejo comum fica
    expect(titulos(await doAmigo('desejos'))).toEqual(['Outro desejo'])
    // editar outra coisa do item a caminho não dispara nada estranho; tirar a marcação devolve o desejo ao amigo
    await salvar(desejo, { titulo: 'Vagabond 3', serie_id: serie, numero_volume: 3, pedido_em: '' })
    expect(titulos(await doAmigo('desejos'))).toEqual(['Outro desejo', 'Vagabond 3'])
    await db.query(`delete from itens where id = $1`, [outro])
  })

  it('"A caminho" em lote (update direto, como marcarACaminhoEmLote): só desejos do dono, e a reserva some pelo gatilho', async () => {
    const d1 = await salvar(null, { titulo: 'Lote 1', loja: 'Loja antiga', preco: 10 })
    const d2 = await salvar(null, { titulo: 'Lote 2' })
    const comprado = await salvar(null, { titulo: 'Lote comprado', estado: 'comprado', loja: 'X' })
    const deOutro = (await admin(() => db.query<{ id: string }>(
      `insert into itens(user_id, titulo, tipo, estado) values ($1, 'Do Beto', 'manga', 'desejo') returning id`, [OUTRO]
    ))).rows[0].id
    await como(OUTRO, () => db.query(`select presente_marcar($1)`, [d2]))
    expect((await admin(() => db.query(`select 1 from presentes where item_id = $1`, [d2]))).rows).toHaveLength(1)

    // O mesmo comando da action (loja/preço vazios não entram no SET). Sem o filtro de user_id, para provar que a RLS
    // sozinha já barra o item do outro usuário; a action ainda filtra por user_id.
    const marcados = (await db.query<{ id: string }>(
      `update itens set pedido_em = '2026-11-27', previsao_chegada = '2026-12-10'
        where id = any($1::uuid[]) and estado = 'desejo' returning id`,
      [[d1, d2, comprado, deOutro]]
    )).rows.map((r) => r.id).sort()
    expect(marcados).toEqual([d1, d2].sort())
    expect(await campos(d1)).toEqual({ estado: 'desejo', pedido_em: '2026-11-27', previsao_chegada: '2026-12-10', loja: 'Loja antiga', preco: '10.00' })
    expect((await campos(comprado)).pedido_em).toBeNull()
    expect((await admin(() => db.query<{ pedido_em: string | null }>(`select pedido_em from itens where id = $1`, [deOutro]))).rows[0].pedido_em).toBeNull()
    // reserva apagada por trg_itens_limpar_presente_a_caminho (after update of pedido_em), sem passar por item_salvar
    expect((await admin(() => db.query(`select 1 from presentes where item_id = $1`, [d2]))).rows).toHaveLength(0)
    expect(titulos(await doAmigo('desejos'))).not.toContain('Lote 2')

    await db.query(`delete from itens where id = any($1::uuid[])`, [[d1, d2, comprado]])
    await admin(() => db.query(`delete from itens where id = $1`, [deOutro]))
  })

  it('"Chegou": vira comprado, entra na coleção, no progresso da série e na vitrine; o pedido fica como histórico', async () => {
    const antes = (await db.query<{ tenho: number }>(`select tenho from series_com_resumo(null) where id = $1`, [serie])).rows[0]
    expect(Number(antes.tenho)).toBe(1)
    await db.query(`update itens set estado = 'comprado', data_aquisicao = '2026-11-27' where id = $1 and estado = 'desejo' and pedido_em is not null`, [caminho])
    expect(await campos(caminho)).toEqual({ estado: 'comprado', pedido_em: '2026-11-20', previsao_chegada: '2026-12-05', loja: 'Amazon', preco: '39.90' })
    const depois = (await db.query<{ tenho: number }>(`select tenho from series_com_resumo(null) where id = $1`, [serie])).rows[0]
    expect(Number(depois.tenho)).toBe(2)
    expect(titulos(await doAmigo('colecao'))).toContain('Vagabond 2')
    expect(titulos(await doLink(token, 'serie', serie))).toContain('Vagabond 2')
    // comprado com pedido gravado não é "a caminho": a capa sai pela regra da coleção
    expect((await comoAnon(() => db.query<{ c: string | null }>(`select link_capa($1, $2) c`, [token, ARQ_CAMINHO]))).rows[0].c).toBe(`${U}/${ARQ_CAMINHO}`)
  })

  it('migration: só acrescenta (colunas novas nulas, sem mexer no enum) e não abre a camada privada', () => {
    const sql = readFileSync(path.join(PASTA, '0038_estado_a_caminho.sql'), 'utf8')
    expect(sql).toContain('alter table itens add column pedido_em date;')
    expect(sql).toContain('alter table itens add column previsao_chegada date;')
    expect(sql).not.toMatch(/alter type estado_item/)
    expect(sql).not.toMatch(/alter table itens (drop|alter)/)
    expect(sql).not.toMatch(/not null default/)
    expect(sql).not.toMatch(/grant [^;]* on function privado\./)
  })
})

describe('"a caminho" por compra (migration 0039)', () => {
  // Ana (U) é a dona; Beto (OUTRO) é amigo aceito; link público com coleção, séries e desejos.
  const COMPRA = 'cccccccc-0000-4000-8000-000000000039'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const comoAnon = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','',false)`)
    await db.query(`reset role`)
    await db.query(`set role anon`)
    try {
      return await fn()
    } finally {
      await db.query(`reset role`)
      await db.query(`set role authenticated`)
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async <T,>(fn: () => Promise<T>): Promise<T> => {
    await db.query(`reset role`)
    try {
      return await fn()
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (id: string | null, dados: object) =>
    (await db.query<{ id: string }>(`select item_salvar($1, $2::jsonb, '{}') id`, [id, JSON.stringify({ titulo: 'Item', tipo: 'manga', estado: 'desejo', ...dados })])).rows[0].id
  const compraDe = async (id: string) =>
    (await db.query<{ compra_id: string | null }>(`select compra_id::text from itens where id = $1`, [id])).rows[0].compra_id

  let serie = ''
  let a = ''
  let b = ''
  let token = ''

  beforeAll(async () => {
    await admin(async () => {
      await db.exec(`
        grant usage on schema public to anon;
        delete from presentes; delete from compartilhamentos; delete from amizades; delete from favoritos;
        delete from itens; delete from series; delete from perfis;
      `)
      await db.query(`insert into perfis(user_id, apelido, escopo_amigos) values ($1, 'ana', '{colecao,series,lidos,desejos}'), ($2, 'beto', '{colecao}')`, [U, OUTRO])
    })
    const amizade = (await como(OUTRO, () => db.query<{ id: string }>(`select amizade_solicitar('ana') id`))).rows[0].id
    await db.query(`select amizade_responder($1, true)`, [amizade])
    serie = (await db.query<{ id: string }>(`insert into series(user_id, nome, tipo, total_volumes) values ($1, 'Akira', 'manga', 3) returning id`, [U])).rows[0].id
    a = await salvar(null, { titulo: 'Akira 1', serie_id: serie, numero_volume: 1, loja: 'Amazon', preco: 50 })
    b = await salvar(null, { titulo: 'Akira 2', serie_id: serie, numero_volume: 2, loja: 'Amazon', preco: 50 })
    // "Mesma compra": o update direto da action (mesmo pedido e o mesmo compra_id nos dois)
    await db.query(`update itens set pedido_em = '2026-11-27', previsao_chegada = '2026-12-10', compra_id = $2 where id = any($1::uuid[]) and estado = 'desejo'`, [[a, b], COMPRA])
    token = (await db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,series,desejos}') t`)).rows[0].t
  })

  it('a coluna é nula por padrão e o lote grava o mesmo compra_id', async () => {
    expect(await compraDe(a)).toBe(COMPRA)
    expect(await compraDe(b)).toBe(COMPRA)
    const solto = await salvar(null, { titulo: 'Solto' })
    expect(await compraDe(solto)).toBeNull()
    await db.query(`delete from itens where id = $1`, [solto])
  })

  it('item_salvar sem a chave (app antigo, formulário com a marcação) não tira o item da compra; null tira', async () => {
    await salvar(a, { titulo: 'Akira 1', serie_id: serie, numero_volume: 1, loja: 'Amazon', preco: 50 })
    expect(await compraDe(a)).toBe(COMPRA)
    await salvar(a, { titulo: 'Akira 1', serie_id: serie, numero_volume: 1, loja: 'Amazon', preco: 50, pedido_em: '2026-11-27', previsao_chegada: '2026-12-12' })
    expect(await compraDe(a)).toBe(COMPRA)
    const tmp = await salvar(null, { titulo: 'Tmp', pedido_em: '2026-11-27', compra_id: COMPRA })
    expect(await compraDe(tmp)).toBe(COMPRA)
    // desmarcar "a caminho" no formulário: pedido e compra saem juntos
    await salvar(tmp, { titulo: 'Tmp', pedido_em: null, previsao_chegada: null, compra_id: null })
    expect(await compraDe(tmp)).toBeNull()
    await db.query(`delete from itens where id = $1`, [tmp])
  })

  it('compra_id nunca sai para amigo nem link (formato da vitrine intacto)', async () => {
    // os a caminho já não saem; depois do "Chegou" eles aparecem na coleção, ainda sem a compra
    await db.query(`update itens set estado = 'comprado', data_aquisicao = '2026-11-28' where id = $1`, [b])
    const tudo = JSON.stringify([
      (await como(OUTRO, () => db.query(`select * from amigo_itens('ana', 'colecao', null)`))).rows,
      (await como(OUTRO, () => db.query(`select * from amigo_itens('ana', 'serie', $1)`, [serie]))).rows,
      (await como(OUTRO, () => db.query(`select * from amigo_itens('ana', 'desejos', null)`))).rows,
      (await como(OUTRO, () => db.query(`select amigo_resumo('ana') r`))).rows,
      (await como(OUTRO, () => db.query(`select * from amigo_series('ana')`))).rows,
      (await comoAnon(() => db.query(`select * from link_itens($1, 'colecao', null)`, [token]))).rows,
      (await comoAnon(() => db.query(`select * from link_itens($1, 'serie', $2)`, [token, serie]))).rows,
      (await comoAnon(() => db.query(`select link_resumo($1) r`, [token]))).rows,
    ])
    expect(tudo).toContain('Akira 2')
    expect(tudo).not.toMatch(/compra_id|cccccccc-0000-4000-8000-000000000039/)
    const colunas = (await admin(() => db.query<{ attname: string }>(
      `select a.attname from pg_attribute a join pg_type t on t.typrelid = a.attrelid where t.typname = 'vitrine_item' and a.attnum > 0`
    ))).rows.map((r) => r.attname)
    expect(colunas).not.toContain('compra_id')
  })

  it('"Chegou" mantém compra_id como histórico; o outro da compra continua a caminho', async () => {
    expect(await compraDe(b)).toBe(COMPRA)
    const linhas = (await db.query<{ titulo: string; estado: string }>(`select titulo, estado::text from itens where compra_id = $1 order by titulo`, [COMPRA])).rows
    expect(linhas).toEqual([{ titulo: 'Akira 1', estado: 'desejo' }, { titulo: 'Akira 2', estado: 'comprado' }])
  })

  it('RLS: o outro usuário não enxerga nem mexe nos itens da compra', async () => {
    const vistos = (await como(OUTRO, () => db.query(`select 1 from itens where compra_id = $1`, [COMPRA]))).rows
    expect(vistos).toHaveLength(0)
    const mexidos = (await como(OUTRO, () => db.query(`update itens set compra_id = null where compra_id = $1 returning id`, [COMPRA]))).rows
    expect(mexidos).toHaveLength(0)
  })

  it('migration: só acrescenta (coluna nula, índice parcial) e não toca na camada privada nem nas funções de terceiros', () => {
    const sql = readFileSync(path.join(PASTA, '0039_a_caminho_por_compra.sql'), 'utf8')
    expect(sql).toContain('alter table itens add column compra_id uuid;')
    expect(sql).toMatch(/create index itens_compra_id_idx on itens \(user_id, compra_id\) where compra_id is not null;/)
    expect(sql).not.toMatch(/alter table itens (drop|alter)/)
    expect(sql).not.toMatch(/not null default/)
    const codigo = sql.replace(/--.*$/gm, '')
    expect(codigo).not.toMatch(/privado\.|amigo_|link_|vitrine_item|grant /)
  })
})

describe('amigos de amigos (migration 0040)', () => {
  // Ana (U) é amiga de Beto (o perfil aberto). Beto é amigo de Caio, Duda, Eva, Fabi e Gil.
  const ID = (n: number) => `40404040-0000-0000-0000-${String(n).padStart(12, '0')}`
  const [BETO, CAIO, DUDA, EVA, FABI, GIL, ESTRANHO] = [1, 2, 3, 4, 5, 6, 7].map(ID)
  const PESSOAS = [
    [U, 'ana40'], [BETO, 'beto40'], [CAIO, 'caio40'], [DUDA, 'duda40'], [EVA, 'eva40'], [FABI, 'fabi40'], [GIL, 'gil40'], [ESTRANHO, 'zeca40'],
  ] as const
  type Linha = { apelido: string; nome: string; avatar_url: string | null; relacao: string }

  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const ligar = (uid: string, v = true) => como(uid, () => db.query(`select amigos_lista_configurar($1)`, [v]))
  const listaDe = (apelido: string) => async () => (await db.query<{ l: Linha[] | null }>(`select amigo_amigos($1) l`, [apelido])).rows[0].l
  const deBeto = listaDe('beto40')
  const apelidos = async () => (await deBeto())?.map((p) => p.apelido) ?? null
  const amizade = async (de: string, para: string, aceita = true) => {
    const apelido = PESSOAS.find(([id]) => id === para)![1]
    const id = await como(de, async () => (await db.query<{ id: string }>(`select amizade_solicitar($1) id`, [apelido])).rows[0].id)
    if (aceita) await como(para, () => db.query(`select amizade_responder($1, true)`, [id]))
    return id
  }

  beforeAll(async () => {
    await db.query(`reset role`)
    await db.query(`delete from amizades`)
    await db.query(`delete from perfis`)
    for (const [id] of PESSOAS) await db.query(`insert into auth.users values ($1) on conflict do nothing`, [id])
    await db.query(`set role authenticated`)
    for (const [id, apelido] of PESSOAS) await como(id, () => db.query(`insert into perfis(user_id, apelido) values ($1, $2)`, [id, apelido]))
    await como(CAIO, () => db.query(`update perfis set nome_exibicao = 'Caio Silva' where user_id = $1`, [CAIO]))
    await amizade(U, BETO)
    for (const outro of [CAIO, DUDA, EVA, FABI, GIL]) await amizade(BETO, outro)
  })

  it('nasce desligada: ninguém vê a lista e ninguém aparece', async () => {
    const { rows } = await db.query<{ v: boolean }>(`select lista_amigos_visivel v from perfis where user_id = $1`, [U])
    expect(rows).toEqual([{ v: false }])
    expect(await deBeto()).toBeNull()
  })

  it('desligada no dono: não há lista, mesmo com os outros ligados', async () => {
    for (const id of [CAIO, DUDA, EVA, FABI]) await ligar(id)
    expect(await deBeto()).toBeNull()
  })

  it('ligada no dono: só aparece quem também ligou, nunca você', async () => {
    await ligar(BETO)
    await ligar(U) // a própria Ana é amiga de Beto: não aparece para si mesma
    expect(await apelidos()).toEqual(['caio40', 'duda40', 'eva40', 'fabi40']) // Gil não ligou
    await ligar(EVA, false)
    expect(await apelidos()).toEqual(['caio40', 'duda40', 'fabi40'])
    await ligar(EVA)
  })

  it('de cada pessoa só saem nome, apelido, foto e a relação comigo; antes da amizade nada da coleção', async () => {
    await como(CAIO, () => db.query(`select item_salvar(null, '{"titulo":"Gibi do Caio","tipo":"hq","estado":"comprado"}'::jsonb, '{}')`))
    const lista = (await deBeto())!
    expect(lista[0]).toEqual({ apelido: 'caio40', nome: 'Caio Silva', avatar_url: null, relacao: 'nenhuma' })
    for (const p of lista) expect(Object.keys(p).sort()).toEqual(['apelido', 'avatar_url', 'nome', 'relacao'])
    expect((await db.query<{ r: unknown }>(`select amigo_resumo('caio40') r`)).rows[0].r).toBeNull()
    expect((await db.query(`select * from amigo_itens('caio40', 'colecao')`)).rows).toHaveLength(0)
    expect((await db.query(`select * from perfis where user_id <> $1`, [U])).rows).toHaveLength(0) // RLS: a tabela segue fechada
  })

  it('o pedido segue o fluxo de sempre e a relação acompanha: enviada, recebida e amigo', async () => {
    const meu = await amizade(U, CAIO, false)
    await amizade(DUDA, U, false)
    await amizade(U, EVA)
    expect((await deBeto())!.map((p) => [p.apelido, p.relacao])).toEqual([
      ['caio40', 'enviada'], ['duda40', 'recebida'], ['eva40', 'amigo'], ['fabi40', 'nenhuma'],
    ])
    expect((await db.query(`select * from amigo_itens('caio40', 'colecao')`)).rows).toHaveLength(0) // pendente não libera nada
    await como(CAIO, () => db.query(`select amizade_responder($1, true)`, [meu]))
    expect((await deBeto())![0].relacao).toBe('amigo')
  })

  it('quem não é amigo aceito não vê: estranho, pedido pendente, apelido inexistente, o próprio e amizade desfeita', async () => {
    await como(ESTRANHO, async () => expect(await deBeto()).toBeNull())
    const id = await amizade(ESTRANHO, BETO, false)
    await como(ESTRANHO, async () => expect(await deBeto()).toBeNull())
    await como(ESTRANHO, () => db.query(`select amizade_desfazer($1)`, [id]))
    expect(await listaDe('ninguem40')()).toBeNull()
    expect(await listaDe('ana40')()).toBeNull()
    // Fabi ligou, mas é amiga de Beto, não da Ana: a Ana não abre a lista dela
    expect(await listaDe('fabi40')()).toBeNull()
    const { rows: [{ id: comBeto }] } = await db.query<{ id: string }>(`select amizade_id id from amigos_listar() where apelido = 'beto40'`)
    await db.query(`select amizade_desfazer($1)`, [comBeto])
    expect(await deBeto()).toBeNull()
    await amizade(U, BETO)
    expect(await deBeto()).not.toBeNull()
  })

  it('desligar corta na hora, e a opção não mexe no escopo dos amigos', async () => {
    const antes = (await como(BETO, () => db.query(`select escopo_amigos from perfis where user_id = $1`, [BETO]))).rows
    await ligar(BETO, false)
    expect(await deBeto()).toBeNull()
    expect((await como(BETO, () => db.query(`select escopo_amigos from perfis where user_id = $1`, [BETO]))).rows).toEqual(antes)
    await ligar(BETO)
  })

  it('link público e visitante sem conta nunca têm a lista', async () => {
    const token = await como(BETO, async () => (await db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,series,lidos,notas_criticas,ranking,desejos}') t`)).rows[0].t)
    const resumo = (await db.query<{ r: unknown }>(`select link_resumo($1) r`, [token])).rows[0].r
    expect(resumo).not.toBeNull()
    expect(JSON.stringify(resumo)).not.toMatch(/caio40|duda40|lista_amigos|amigos/i)
    // a opção não é uma seção: o link (e o escopo dos amigos) recusam
    await expect(db.query(`select compartilhamento_gerar('{lista_amigos}')`)).rejects.toThrow()
    const { rows: [p] } = await db.query<Record<string, boolean>>(
      `select has_function_privilege('anon', 'amigo_amigos(text)', 'execute') ver, has_function_privilege('anon', 'amigos_lista_configurar(boolean)', 'execute') ligar`
    )
    expect(p).toEqual({ ver: false, ligar: false })
  })

  it('sem sessão a função não devolve nada e não grava', async () => {
    await como('', async () => {
      expect(await deBeto()).toBeNull()
      await expect(db.query(`select amigos_lista_configurar(true)`)).rejects.toThrow('nao_autenticado')
    })
  })
})

describe('foto na crítica (migration 0043)', () => {
  // Dono (Ana, U), amigo (Beto) e desconhecido (Caio).
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const lido = async (extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Leitura', tipo: 'hq', estado: 'lido', prioridade: 0, ...extra })])).rows[0].id
  const post = async (titulo: string) =>
    (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows.find((r) => r.titulo === titulo)
  const foto = async (item: string) => (await db.query<{ f: string | null }>(`select feed_foto_critica($1) f`, [item])).rows[0].f
  const caminho = (item: string, dono = U) => `${dono}/${item}-resenha-1734000000000.webp`

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}') on conflict do nothing;
      delete from amizades; delete from itens; delete from perfis;
      insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto'), ('${CAIO}', 'caio');
    `)
    await db.query(`select set_config('app.uid','${OUTRO}',false)`)
    const { rows } = await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)
    await db.query(`select set_config('app.uid','${U}',false)`)
    await db.query(`select amizade_responder($1, true)`, [rows[0].id])
    await db.query(`select feed_configurar(true)`)
  })

  it('post sem foto continua como antes (colunas novas nulas)', async () => {
    await lido({ titulo: 'Sem foto', nota: 4, critica: 'Ok' })
    const p = await post('Sem foto')
    expect(p).toMatchObject({ foto_item: null, foto_versao: null, foto_spoiler: null, critica: 'Ok' })
  })

  it('dono e amigo veem a foto; desconhecido não consegue o arquivo', async () => {
    const id = await lido({ titulo: 'Com foto', nota: 5, critica: 'Lindo' })
    await db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(id), id])
    expect(await post('Com foto')).toMatchObject({ foto_item: id, foto_versao: `${id}-resenha-1734000000000.webp`, foto_spoiler: false })
    expect(await foto(id)).toBe(caminho(id))
    await como(OUTRO, async () => {
      expect((await post('Com foto'))?.foto_item).toBe(id)
      expect(await foto(id)).toBe(caminho(id))
    })
    await como(CAIO, async () => expect(await foto(id)).toBeNull())
  })

  it('crítica privada esconde a foto do amigo', async () => {
    const id = await lido({ titulo: 'Foto privada', critica: 'Só meu', critica_privada: true })
    await db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(id), id])
    await como(OUTRO, async () => {
      expect((await post('Foto privada'))?.foto_item).toBeNull()
      expect(await foto(id)).toBeNull()
    })
  })

  it('crítica com spoiler marca a foto como spoiler', async () => {
    const id = await lido({ titulo: 'Foto spoiler', critica: 'Morre no fim', critica_spoiler: true })
    await db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(id), id])
    await como(OUTRO, async () => expect((await post('Foto spoiler'))?.foto_spoiler).toBe(true))
  })

  it('só aceita caminho na pasta do dono e no formato da foto de crítica', async () => {
    const id = await lido({ titulo: 'Caminho' })
    await expect(db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(id, OUTRO), id])).rejects.toThrow()
    await expect(db.query(`update itens set critica_foto = $1 where id = $2`, [`${U}/${id}-1734000000000.webp`, id])).rejects.toThrow()
    await expect(db.query(`update itens set critica_foto = $1 where id = $2`, [`${U}/../x-resenha-1.webp`, id])).rejects.toThrow()
  })

  it('migration: feed_listar e feed_foto_critica exigem login', () => {
    const sql = readFileSync(path.join(PASTA, '0043_foto_na_critica.sql'), 'utf8')
    expect(sql).toContain('revoke all on function feed_listar(int, timestamptz) from public, anon;')
    expect(sql).toContain('revoke all on function feed_foto_critica(uuid) from public, anon;')
    expect(sql.indexOf('lote_itens jsonb,')).toBeLessThan(sql.indexOf('foto_item uuid,'))
  })
})

describe('foto da crítica no card de lote (migration 0044)', () => {
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const comprado = async (titulo: string) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo, tipo: 'hq', estado: 'comprado', prioridade: 0 })])).rows[0].id
  const caminho = (item: string) => `${U}/${item}-resenha-1734000000000.webp`
  type VolumeJson = { item_id: string; foto_versao: string | null; foto_spoiler: boolean }
  const volumesDoCard = async () => {
    const card = (await db.query<{ lote_itens: VolumeJson[] | null }>(`select lote_itens from feed_listar() where lote_id is not null`)).rows[0]
    return new Map((card?.lote_itens ?? []).map((v) => [v.item_id, v]))
  }

  let comFoto = ''
  let semFoto = ''
  let spoiler = ''
  let privada = ''

  beforeAll(async () => {
    await admin(`
      delete from notificacoes; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido) values ('${U}', 'ana'), ('${OUTRO}', 'beto');
    `)
    const idBeto = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [idBeto])
    await db.query(`select feed_configurar(true)`)
    ;[comFoto, semFoto, spoiler, privada] = [await comprado('Lote Foto'), await comprado('Lote Sem'), await comprado('Lote Spoiler'), await comprado('Lote Privada')]
    await db.query(`select itens_marcar_lidos_lote(null, $1::jsonb)`, [
      JSON.stringify([
        { item_id: comFoto, critica: 'Bonito' },
        { item_id: semFoto },
        { item_id: spoiler, critica: 'Morre', critica_spoiler: true },
        { item_id: privada, critica: 'Meu' },
      ]),
    ])
    await db.query(`update itens set critica_privada = true where id = $1`, [privada])
    for (const id of [comFoto, spoiler, privada]) await db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(id), id])
  })

  it('cada volume do card traz a foto dele (ou nada), e o post de lote não usa a foto do post comum', async () => {
    const vols = await volumesDoCard()
    expect(vols.size).toBe(4)
    expect(vols.get(comFoto)).toMatchObject({ foto_versao: `${comFoto}-resenha-1734000000000.webp`, foto_spoiler: false })
    expect(vols.get(semFoto)).toMatchObject({ foto_versao: null, foto_spoiler: false })
    expect(vols.get(spoiler)).toMatchObject({ foto_spoiler: true })
    const post = (await db.query<Record<string, unknown>>(`select foto_item from feed_listar() where lote_id is not null`)).rows[0]
    expect(post.foto_item).toBeNull()
  })

  it('para o amigo: crítica privada esconde a foto do volume; a rota libera os outros', async () => {
    await como(OUTRO, async () => {
      const vols = await volumesDoCard()
      expect(vols.get(privada)?.foto_versao).toBeNull()
      expect(vols.get(comFoto)?.foto_versao).toBeTruthy()
      expect((await db.query<{ f: string | null }>(`select feed_foto_critica($1) f`, [comFoto])).rows[0].f).toBe(caminho(comFoto))
      expect((await db.query<{ f: string | null }>(`select feed_foto_critica($1) f`, [privada])).rows[0].f).toBeNull()
    })
  })
})

describe('aviso "amigo leu algo" (migration 0045)', () => {
  // Ana (U) lê; Beto é amigo, Dani é amiga de Ana também, Caio é desconhecido.
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const DANI = '66666666-6666-6666-6666-666666666666'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      await db.exec(sql)
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const criar = async (titulo: string, estado: 'comprado' | 'lido', extra: object = {}) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo, tipo: 'hq', estado, prioridade: 0, ...extra })])).rows[0].id
  const marcar = (id: string) => db.query(`update itens set estado = 'lido' where id = $1`, [id])
  const desmarcar = (id: string) => db.query(`update itens set estado = 'comprado' where id = $1`, [id])
  type Aviso = { tipo: string; titulo: string | null; item_id: string | null; lote_qtd: number | null; lida: boolean; autor_apelido: string }
  const avisos = async (uid: string = OUTRO) =>
    como(uid, async () => (await db.query<Aviso>(`select * from notificacoes_listar()`)).rows.filter((r) => r.tipo === 'leitura'))
  const naoLidas = async (uid: string = OUTRO) => como(uid, async () => (await db.query<{ n: number }>(`select notificacoes_contar_nao_lidas() n`)).rows[0].n)
  /** Linhas de `leitura` na tabela, como superusuário (a RLS esconde de `authenticated`). */
  const linhas = async () => {
    await db.query(`reset role`)
    try {
      return (await db.query<{ user_id: string; autor_id: string; lida_em: string | null }>(`select user_id, autor_id, lida_em from notificacoes where tipo = 'leitura'`)).rows
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const limpar = () => admin(`delete from itens; delete from series; delete from notificacoes`)

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DANI}') on conflict do nothing;
      delete from notificacoes; delete from amizades; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, nome_exibicao) values ('${U}', 'ana', 'Ana'), ('${OUTRO}', 'beto', 'Beto'), ('${CAIO}', 'caio', 'Caio'), ('${DANI}', 'dani', 'Dani');
    `)
    for (const amigo of [OUTRO, DANI]) {
      const id = await como(amigo, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
      await db.query(`select amizade_responder($1, true)`, [id])
    }
    await db.query(`select feed_configurar(true)`)
    await limpar()
  })

  it('cada amigo que enxerga o post recebe um aviso; a própria pessoa e o desconhecido, não', async () => {
    await limpar()
    const id = await criar('Decomposição', 'comprado')
    expect(await linhas()).toHaveLength(0)
    await marcar(id)
    expect((await linhas()).map((l) => l.user_id).sort()).toEqual([DANI, OUTRO].sort())
    const [a] = await avisos()
    expect(a).toMatchObject({ autor_apelido: 'ana', titulo: 'Decomposição', item_id: id, lote_qtd: null, lida: false })
    expect(await naoLidas()).toBe(1)
    expect(await avisos(U)).toHaveLength(0)
    expect(await avisos(CAIO)).toHaveLength(0)
    // Criado já como lido (formulário, CSV) também avisa.
    await limpar()
    await criar('Direto', 'lido')
    expect(await avisos()).toHaveLength(1)
  })

  it('não avisa com o feed desligado, item oculto, variante ou fora da janela do feed', async () => {
    await limpar()
    await db.query(`select feed_configurar(false)`)
    await criar('Sem feed', 'lido')
    expect(await linhas()).toHaveLength(0)
    await db.query(`select feed_configurar(true)`)
    // Ligar depois não avisa sobre o que já estava marcado.
    expect(await linhas()).toHaveLength(0)

    const oculto = await criar('Oculto', 'comprado')
    await db.query(`update itens set feed_oculto = true where id = $1`, [oculto])
    await marcar(oculto)
    expect(await linhas()).toHaveLength(0)

    await limpar()
    const principal = await criar('Principal', 'comprado')
    const variante = await criar('Variante', 'comprado')
    await db.query(`select item_definir_variante($1, $2)`, [variante, principal])
    await marcar(principal)
    // O principal avisa; a variante (que acompanha o estado) não conta.
    expect((await avisos())[0]).toMatchObject({ titulo: 'Principal', lote_qtd: null })

    // Fora da janela de 90 dias: o aviso some junto com o post.
    await admin(`update itens set lido_marcado_em = now() - interval '91 days'`)
    expect(await avisos()).toHaveLength(0)
    expect(await naoLidas()).toBe(0)
  })

  it('"Li hoje" com N volumes e marcações seguidas no mesmo dia viram UM aviso que se atualiza', async () => {
    await limpar()
    const ids = [await criar('Um', 'comprado'), await criar('Dois', 'comprado'), await criar('Três', 'comprado')]
    await db.query(`select itens_marcar_lidos_lote(null, $1::jsonb)`, [JSON.stringify(ids.map((item_id) => ({ item_id })))])
    expect(await linhas()).toHaveLength(2) // um por amigo
    expect(await avisos()).toEqual([expect.objectContaining({ lote_qtd: 3 })])
    const quarto = await criar('Quatro', 'comprado')
    await marcar(quarto)
    expect(await linhas()).toHaveLength(2)
    expect(await avisos()).toEqual([expect.objectContaining({ lote_qtd: 4, titulo: 'Quatro', item_id: quarto })])
    expect(await naoLidas()).toBe(1)
  })

  it('aviso já lido continua lido com mais leituras no mesmo dia (não reapita)', async () => {
    await limpar()
    await criar('Primeiro', 'lido')
    await como(OUTRO, () => db.query(`select notificacoes_marcar_lidas(null)`))
    await criar('Segundo', 'lido')
    expect((await linhas()).filter((l) => l.user_id === OUTRO)).toHaveLength(1)
    expect(await naoLidas()).toBe(0)
    expect(await avisos()).toEqual([expect.objectContaining({ lote_qtd: 2, lida: true })])
  })

  it('desmarcar, tirar do feed e apagar desfazem o aviso NÃO lido só quando não sobra leitura no dia', async () => {
    await limpar()
    const a = await criar('A', 'lido')
    const b = await criar('B', 'lido')
    await desmarcar(a)
    expect(await avisos()).toEqual([expect.objectContaining({ titulo: 'B', lote_qtd: null })])
    await desmarcar(b)
    expect(await linhas()).toHaveLength(0)

    // Tirar do feed, e recolocar traz o aviso de volta.
    await marcar(a)
    await db.query(`select feed_ocultar($1, true)`, [a])
    expect(await linhas()).toHaveLength(0)
    await db.query(`select feed_ocultar($1, false)`, [a])
    expect(await avisos()).toHaveLength(1)

    // Apagar o item (mesmo o mais recente) mantém o aviso se sobra outro.
    await marcar(b)
    await db.query(`delete from itens where id = $1`, [b])
    expect(await avisos()).toEqual([expect.objectContaining({ titulo: 'A' })])
    await db.query(`delete from itens where id = $1`, [a])
    expect(await linhas()).toHaveLength(0)

    // O já lido fica na tabela como histórico, mas não aparece sem post.
    const c = await criar('C', 'lido')
    await como(OUTRO, () => db.query(`select notificacoes_marcar_lidas(null)`))
    await desmarcar(c)
    expect((await linhas()).map((l) => l.user_id)).toEqual([OUTRO])
    expect(await avisos()).toHaveLength(0)
  })

  it('releitura vira aviso; apagar a releitura desfaz', async () => {
    await limpar()
    const id = await criar('Reli', 'lido')
    await admin(`update itens set lido_marcado_em = now() - interval '10 days'; delete from notificacoes`)
    const { rows } = await db.query<{ id: string }>(`insert into leituras (item_id, user_id, lido_em) values ($1, $2, (now() at time zone 'America/Sao_Paulo')::date) returning id`, [id, U])
    expect(await avisos()).toEqual([expect.objectContaining({ titulo: 'Reli', lote_qtd: null })])
    await db.query(`delete from leituras where id = $1`, [rows[0].id])
    expect(await linhas()).toHaveLength(0)
  })

  it('desfazer a amizade esconde o aviso', async () => {
    await limpar()
    await criar('Antes', 'lido')
    expect(await avisos(DANI)).toHaveLength(1)
    const amizade = (await como(DANI, async () => db.query<{ amizade_id: string }>(`select amizade_id from amigos_listar() where apelido = 'ana'`))).rows[0].amizade_id
    await db.query(`select amizade_desfazer($1)`, [amizade])
    expect(await avisos(DANI)).toHaveLength(0)
    expect(await naoLidas(DANI)).toBe(0)
    expect(await avisos()).toHaveLength(1)
  })

  it('push de leituras nasce desligado; a chamada antiga de três parâmetros não mexe nele', async () => {
    const pref = async () => (await db.query<{ notif_push_leituras: boolean; notif_push_curtidas: boolean }>(`select notif_push_leituras, notif_push_curtidas from push_preferencias where user_id = auth.uid()`)).rows[0]
    await admin(`delete from push_preferencias`)
    await db.query(`select push_preferencias_definir(true, true, true)`)
    expect(await pref()).toMatchObject({ notif_push_leituras: false })
    await db.query(`select push_preferencias_definir(true, true, true, true)`)
    expect(await pref()).toMatchObject({ notif_push_leituras: true })
    await db.query(`select push_preferencias_definir(false, true, true)`)
    expect(await pref()).toMatchObject({ notif_push_leituras: true, notif_push_curtidas: false })
  })

  it('comentário com emoji grava e lista inteiro, contando por caractere como o app (500)', async () => {
    await limpar()
    const id = await criar('Emoji', 'lido')
    const texto = 'Amei 😍🔥 👨‍👩‍👧‍👦 🇧🇷 👍🏽'
    await como(OUTRO, () => db.query(`select feed_comentar($1, $2)`, [id, texto]))
    const lidos = (await db.query<{ texto: string }>(`select texto from feed_comentarios_listar($1)`, [id])).rows
    expect(lidos.map((r) => r.texto)).toEqual([texto])
    expect((await db.query<{ n: number }>(`select char_length($1::text) n`, [texto])).rows[0].n).toBe(Array.from(texto).length)
    await como(OUTRO, async () => {
      await db.query(`select feed_comentar($1, $2)`, [id, '😀'.repeat(500)])
      await expect(db.query(`select feed_comentar($1, $2)`, [id, '😀'.repeat(501)])).rejects.toThrow('comentario_longo')
    })
    expect((await db.query<{ tipo: string }>(`select tipo from notificacoes_listar() where tipo = 'comentario'`)).rows).toHaveLength(2)
  })
})

describe('reações (migration 0046)', () => {
  // Ana (U) é dona do post e da lista; Beto e Dani são amigos dela (não entre si); Caio é desconhecido.
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const DANI = '66666666-6666-6666-6666-666666666666'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      return (await db.exec(sql)).at(-1)!.rows as Record<string, unknown>[]
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const lido = async (titulo: string) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo, tipo: 'hq', estado: 'lido', prioridade: 0 })])).rows[0].id
  const reagir = (uid: string, item: string, reacao: string) => como(uid, () => db.query(`select feed_reagir($1, $2)`, [item, reacao]))
  const resumo = async (uid: string, item: string) =>
    como(uid, async () => (await db.query<{ reacao: string; qtd: number; minha: boolean }>(`select reacao, qtd, minha from feed_reacoes_resumo($1) order by reacao`, [[item]])).rows)
  const quem = async (uid: string, item: string) =>
    como(uid, async () => (await db.query<{ apelido: string; reacao: string; meu: boolean }>(`select apelido, reacao, meu from feed_reacoes_listar($1) order by apelido`, [item])).rows)
  const avisos = async () => (await db.query<{ reacao: string | null; lida: boolean; autor_apelido: string }>(`select reacao, lida, autor_apelido from notificacoes_listar() where tipo = 'curtida'`)).rows
  const linhasDeAviso = () => admin(`select id, reacao, lida_em, push_enviado_em from notificacoes where tipo = 'curtida'`)
  const limpar = () => admin(`delete from itens; delete from series; delete from notificacoes`)

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}'), ('${DANI}') on conflict do nothing;
      delete from notificacoes; delete from amizades; delete from listas; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, nome_exibicao) values ('${U}', 'ana', 'Ana'), ('${OUTRO}', 'beto', 'Beto'), ('${CAIO}', 'caio', 'Caio'), ('${DANI}', 'dani', 'Dani');
    `)
    for (const amigo of [OUTRO, DANI]) {
      const id = await como(amigo, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
      await db.query(`select amizade_responder($1, true)`, [id])
    }
    await db.query(`select feed_configurar(true)`)
    await limpar()
  })

  it('uma reação por pessoa: reagir de novo troca; descurtir remove', async () => {
    await limpar()
    const id = await lido('Uma só')
    await reagir(OUTRO, id, 'fogo')
    await reagir(OUTRO, id, 'riso')
    expect(await resumo(OUTRO, id)).toEqual([{ reacao: 'riso', qtd: 1, minha: true }])
    await como(OUTRO, () => db.query(`select feed_descurtir($1)`, [id]))
    expect(await resumo(OUTRO, id)).toEqual([])
    for (const r of ['coracao', 'fogo', 'riso', 'surpresa', 'triste', 'pow', 'palmas']) await reagir(OUTRO, id, r)
    expect(await resumo(U, id)).toEqual([{ reacao: 'palmas', qtd: 1, minha: false }])
    await expect(reagir(OUTRO, id, 'coco')).rejects.toThrow('valor_invalido')
    await expect(admin(`update feed_curtidas set reacao = 'coco'`)).rejects.toThrow('feed_curtidas_reacao_check')
  })

  it('o app antigo (feed_curtir) grava coração e não troca uma reação que já existe', async () => {
    await limpar()
    const id = await lido('Antigo')
    await como(OUTRO, () => db.query(`select feed_curtir($1)`, [id]))
    expect(await resumo(OUTRO, id)).toEqual([{ reacao: 'coracao', qtd: 1, minha: true }])
    await reagir(OUTRO, id, 'pow')
    await como(OUTRO, () => db.query(`select feed_curtir($1)`, [id]))
    expect(await resumo(OUTRO, id)).toEqual([{ reacao: 'pow', qtd: 1, minha: true }])
    const feed = await como(OUTRO, async () => (await db.query<{ curtidas: number; curti: boolean }>(`select curtidas, curti from feed_listar()`)).rows)
    expect(feed).toEqual([{ curtidas: 1, curti: true }])
  })

  it('visibilidade: cada um só vê o autor que pode ver; desconhecido não vê nem reage', async () => {
    await limpar()
    const id = await lido('Visível')
    await reagir(OUTRO, id, 'fogo')
    await reagir(DANI, id, 'palmas')
    await reagir(U, id, 'fogo')
    expect((await quem(U, id)).map((q) => [q.apelido, q.reacao])).toEqual([['ana', 'fogo'], ['beto', 'fogo'], ['dani', 'palmas']])
    // Beto não é amigo de Dani: vê a dona e a si mesmo, nem o nome nem a contagem dela.
    expect((await quem(OUTRO, id)).map((q) => [q.apelido, q.meu])).toEqual([['ana', false], ['beto', true]])
    expect(await resumo(OUTRO, id)).toEqual([{ reacao: 'fogo', qtd: 2, minha: true }])
    expect(await quem(CAIO, id)).toEqual([])
    expect(await resumo(CAIO, id)).toEqual([])
    await expect(reagir(CAIO, id, 'fogo')).rejects.toThrow('item_nao_encontrado')
    // Tirou do feed: some para todo mundo.
    await db.query(`select feed_ocultar($1, true)`, [id])
    expect(await quem(OUTRO, id)).toEqual([])
    await expect(reagir(OUTRO, id, 'riso')).rejects.toThrow('item_nao_encontrado')
  })

  it('aviso guarda a reação; trocar atualiza o não lido sem criar outro nem liberar novo push; remover desfaz', async () => {
    await limpar()
    const id = await lido('Aviso')
    await reagir(OUTRO, id, 'fogo')
    expect(await avisos()).toEqual([{ reacao: 'fogo', lida: false, autor_apelido: 'beto' }])
    await admin(`update notificacoes set push_enviado_em = now() where tipo = 'curtida'`)
    const [antes] = await linhasDeAviso()
    await reagir(OUTRO, id, 'palmas')
    const depois = await linhasDeAviso()
    expect(depois).toHaveLength(1)
    expect(depois[0]).toMatchObject({ id: antes.id, reacao: 'palmas', push_enviado_em: antes.push_enviado_em })
    await como(OUTRO, () => db.query(`select feed_descurtir($1)`, [id]))
    expect(await linhasDeAviso()).toHaveLength(0)

    // Já lido fica como histórico: trocar (ou remover e reagir de novo) não muda nem cria outro.
    await reagir(OUTRO, id, 'riso')
    await db.query(`select notificacoes_marcar_lidas(null)`)
    await reagir(OUTRO, id, 'triste')
    await como(OUTRO, () => db.query(`select feed_descurtir($1)`, [id]))
    await reagir(OUTRO, id, 'pow')
    expect(await avisos()).toEqual([{ reacao: 'riso', lida: true, autor_apelido: 'beto' }])

    // A própria reação não avisa.
    await limpar()
    await reagir(U, await lido('Minha'), 'fogo')
    expect(await linhasDeAviso()).toHaveLength(0)
  })

  it('listas: uma por pessoa, trocar, remover, app antigo e visibilidade', async () => {
    const lista = (await db.query<{ id: string }>(`select lista_salvar(null, 'Top', null, false, null) id`)).rows[0].id
    const reagirNaLista = (uid: string, r: string) => como(uid, () => db.query(`select lista_reagir($1, $2)`, [lista, r]))
    const resumoDaLista = (uid: string) =>
      como(uid, async () => (await db.query(`select reacao, qtd, minha from lista_reacoes_resumo($1) order by reacao`, [[lista]])).rows)
    const quemNaLista = (uid: string) => como(uid, async () => (await db.query<{ apelido: string }>(`select apelido from lista_reacoes_listar($1) order by apelido`, [lista])).rows.map((r) => r.apelido))

    await como(OUTRO, () => db.query(`select lista_curtir($1)`, [lista]))
    expect(await resumoDaLista(OUTRO)).toEqual([{ reacao: 'coracao', qtd: 1, minha: true }])
    await reagirNaLista(OUTRO, 'surpresa')
    await reagirNaLista(DANI, 'fogo')
    expect(await resumoDaLista(OUTRO)).toEqual([{ reacao: 'surpresa', qtd: 1, minha: true }])
    expect(await quemNaLista(U)).toEqual(['beto', 'dani'])
    expect(await quemNaLista(OUTRO)).toEqual(['beto'])
    expect(await quemNaLista(CAIO)).toEqual([])
    expect(await resumoDaLista(CAIO)).toEqual([])
    await expect(reagirNaLista(CAIO, 'fogo')).rejects.toThrow('lista_nao_encontrada')
    await expect(reagirNaLista(OUTRO, 'coco')).rejects.toThrow('valor_invalido')
    await como(OUTRO, () => db.query(`select lista_descurtir($1)`, [lista]))
    expect(await resumoDaLista(OUTRO)).toEqual([])
  })

  it('sem login nada é concedido ao anônimo', async () => {
    const r = await admin(`
      select bool_or(has_function_privilege('anon', f, 'execute')) as algum
        from unnest(array['feed_reagir(uuid,text)', 'lista_reagir(uuid,text)', 'feed_reacoes_resumo(uuid[])', 'lista_reacoes_resumo(uuid[])',
                          'feed_reacoes_listar(uuid)', 'lista_reacoes_listar(uuid)', 'notificacoes_listar(integer,timestamptz)']) f
    `)
    expect(r[0].algum).toBe(false)
  })
})

describe('reações: backfill das curtidas de antes (0046)', () => {
  it('curtida de feed e de lista vira coração, e o aviso antigo também', async () => {
    const velho = new PGlite()
    await velho.exec(`
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true),'')::uuid $$;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(bucket_id text, name text);
      create function storage.foldername(n text) returns text[] language sql as $$ select string_to_array(n,'/') $$;
      create role authenticated; create role anon;
    `)
    const arquivos = readdirSync(PASTA).filter((f) => f.endsWith('.sql')).sort()
    for (const f of arquivos.filter((x) => x < '0046')) await velho.exec(readFileSync(path.join(PASTA, f), 'utf8'))
    await velho.exec(`
      insert into auth.users values ('${U}'), ('${OUTRO}');
      insert into itens(id, user_id, titulo, estado) values ('a0000000-0000-0000-0000-000000000001', '${U}', 'Akira', 'lido');
      insert into listas(id, user_id, titulo) values ('b0000000-0000-0000-0000-000000000001', '${U}', 'Top');
      insert into feed_curtidas(item_id, user_id) values ('a0000000-0000-0000-0000-000000000001', '${OUTRO}');
      insert into lista_curtidas(lista_id, user_id) values ('b0000000-0000-0000-0000-000000000001', '${OUTRO}');
      delete from notificacoes;
      insert into notificacoes(user_id, tipo, autor_id, item_id) values ('${U}', 'curtida', '${OUTRO}', 'a0000000-0000-0000-0000-000000000001');
    `)
    await velho.exec(readFileSync(path.join(PASTA, arquivos.find((x) => x.startsWith('0046'))!), 'utf8'))
    for (const tabela of ['feed_curtidas', 'lista_curtidas', 'notificacoes']) {
      expect((await velho.query(`select reacao from ${tabela}`)).rows).toEqual([{ reacao: 'coracao' }])
    }
    await velho.close()
  }, 60_000)
})

describe('leitura antiga: registrar sem publicar no feed (migration 0047)', () => {
  // Ana (U) registra; Beto é amigo.
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      return (await db.exec(sql)).at(-1)!.rows as Record<string, unknown>[]
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const salvar = async (id: string | null, dados: object) =>
    (await db.query<{ id: string }>(`select item_salvar($1, $2::jsonb, '{}') id`, [id, JSON.stringify({ tipo: 'hq', prioridade: 0, ...dados })])).rows[0].id
  const comprado = (titulo: string) => salvar(null, { titulo, estado: 'comprado' })
  const marcarAntiga = (id: string, critica = 'Boa', nota = 4) =>
    db.query(`update itens set estado = 'lido', nota = $2, critica = $3, feed_sem_post = true where id = $1`, [id, nota, critica])
  const marcar = (id: string) => db.query(`update itens set estado = 'lido' where id = $1`, [id])
  const reler = (id: string, data: string, semPost = false) =>
    db.query(`insert into leituras(item_id, user_id, lido_em, sem_post) values ($1, $2, $3, $4)`, [id, U, data, semPost])
  type Post = { item_id: string; releitura: boolean; critica: string | null; marcado_em: string; qtd: number }
  const feed = (uid: string = OUTRO) => como(uid, async () => (await db.query<Post>(`select * from feed_listar()`)).rows)
  const tirados = async () => (await db.query(`select * from feed_ocultos_listar()`)).rows
  const avisos = () => admin(`select * from notificacoes where tipo = 'leitura'`)
  const itemDe = async (id: string) =>
    (await db.query<{ estado: string; lido_em: string | null; lido_marcado_em: string | null; nota: string | null; critica: string | null; feed_oculto: boolean; feed_sem_post: boolean }>(
      `select estado, lido_em::text, lido_marcado_em, nota, critica, feed_oculto, feed_sem_post from itens where id = $1`,
      [id]
    )).rows[0]
  const limpar = () => admin(`delete from itens; delete from series; delete from notificacoes`)

  beforeAll(async () => {
    await admin(`
      delete from notificacoes; delete from amizades; delete from listas; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, nome_exibicao) values ('${U}', 'ana', 'Ana'), ('${OUTRO}', 'beto', 'Beto');
    `)
    const id = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [id])
    await db.query(`select feed_configurar(true)`)
    await db.query(`select amigos_escopo_atualizar('{colecao,lidos,notas_criticas}')`)
    await limpar()
  })

  it('10 leituras antigas com nota e crítica: nada no feed, nos tirados nem nos avisos; nota e crítica ficam', async () => {
    await limpar()
    const ids: string[] = []
    for (let n = 1; n <= 10; n++) {
      const id = await comprado(`Antigo ${n}`)
      await marcarAntiga(id, `Crítica ${n}`)
      ids.push(id)
    }
    expect(await feed()).toEqual([])
    expect(await feed(U)).toEqual([])
    expect(await tirados()).toEqual([])
    expect(await avisos()).toEqual([])
    for (const id of ids) expect(await itemDe(id)).toMatchObject({ estado: 'lido', lido_marcado_em: null, feed_oculto: false })
    const doAmigo = await como(OUTRO, async () => (await db.query<{ critica: string | null }>(`select critica from amigo_itens('ana', 'lidos')`)).rows)
    expect(doAmigo.filter((r) => r.critica?.startsWith('Crítica '))).toHaveLength(10)
    // Página pública (link): as 10 com nota e crítica.
    const token = (await db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,lidos,notas_criticas}') t`)).rows[0].t
    const publico = (await db.query<{ critica: string | null; nota: string | null }>(`select critica, nota from link_itens($1, 'lidos')`, [token])).rows
    expect(publico.filter((r) => r.critica?.startsWith('Crítica ') && Number(r.nota) === 4)).toHaveLength(10)
    const leituras = (await db.query<{ n: number }>(`select count(*)::int n from leituras`)).rows[0].n
    expect(leituras).toBe(10)
  })

  it('sem a opção o post aparece; desmarcar e marcar de novo sem a opção publica', async () => {
    await limpar()
    const id = await comprado('Volta')
    await marcarAntiga(id)
    await db.query(`update itens set estado = 'comprado' where id = $1`, [id])
    expect((await itemDe(id)).feed_sem_post).toBe(false)
    await marcar(id)
    expect((await feed()).map((p) => p.item_id)).toEqual([id])
    expect(await avisos()).toHaveLength(1)
  })

  it('editar nota, crítica e data depois não cria post', async () => {
    await limpar()
    const id = await comprado('Editada')
    await marcarAntiga(id)
    await salvar(id, { titulo: 'Editada', estado: 'lido', nota: 5, critica: 'Nova', lido_em: '2020-01-02' })
    expect(await feed()).toEqual([])
    expect(await avisos()).toEqual([])
    expect(await itemDe(id)).toMatchObject({ lido_marcado_em: null, critica: 'Nova', lido_em: '2020-01-02' })
  })

  it('post visível: editar a avaliação atualiza no lugar, sem trocar o carimbo', async () => {
    await limpar()
    const id = await comprado('No lugar')
    await marcar(id)
    const [antes] = await feed()
    await salvar(id, { titulo: 'No lugar', estado: 'lido', nota: 3, critica: 'Depois' })
    const [depois] = await feed()
    expect(depois).toMatchObject({ item_id: id, critica: 'Depois' })
    expect(depois.marcado_em).toEqual(antes.marcado_em)
  })

  it('releitura antiga não publica e não esconde o post que já existe; a releitura seguinte publica', async () => {
    await limpar()
    const id = await comprado('Relida')
    await marcar(id)
    await reler(id, '2019-05-05', true)
    let posts = await feed()
    expect(posts.map((p) => p.releitura)).toEqual([false])
    expect(await tirados()).toEqual([])
    await reler(id, '2021-05-05')
    posts = await feed()
    expect(posts.map((p) => p.releitura).sort()).toEqual([false, true])
  })

  it('volume só com leitura antiga: curtir e reagir não alcançam; "Reli" normal publica', async () => {
    await limpar()
    const id = await comprado('Só antiga')
    await marcarAntiga(id)
    await reler(id, '2018-01-01', true)
    await como(OUTRO, () => expect(db.query(`select feed_reagir($1, 'fogo')`, [id])).rejects.toThrow('item_nao_encontrado'))
    await reler(id, '2022-01-01')
    expect((await feed()).map((p) => [p.item_id, p.releitura])).toEqual([[id, true]])
  })

  it('item criado já como lido pelo formulário respeita a opção', async () => {
    await limpar()
    const id = await salvar(null, { titulo: 'Direto', estado: 'lido', critica: 'x', feed_sem_post: true })
    expect(await feed()).toEqual([])
    expect((await itemDe(id)).lido_marcado_em).toBeNull()
    // Editar sem a chave mantém.
    await salvar(id, { titulo: 'Direto', estado: 'lido', critica: 'y' })
    expect((await itemDe(id)).feed_sem_post).toBe(true)
    expect(await feed()).toEqual([])
  })

  it('crítica privada em leitura antiga não sai para o amigo', async () => {
    await limpar()
    const id = await salvar(null, { titulo: 'Segredo', estado: 'lido', critica: 'só minha', critica_privada: true, feed_sem_post: true })
    const doAmigo = await como(OUTRO, async () => (await db.query<{ id: string; critica: string | null }>(`select id, critica from amigo_itens('ana', 'lidos')`)).rows)
    expect(doAmigo).toEqual([{ id, critica: null }])
    const token = (await db.query<{ t: string }>(`select compartilhamento_gerar('{colecao,lidos,notas_criticas}') t`)).rows[0].t
    expect((await db.query<{ critica: string | null }>(`select critica from link_itens($1, 'lidos')`, [token])).rows).toEqual([{ critica: null }])
    expect(await feed()).toEqual([])
  })

  it('série inteira com a opção: nenhum post; volumes com nota e crítica da série; avaliar depois não publica', async () => {
    await limpar()
    const serie = (await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values ($1, 'Antiga', 'hq') returning id`, [U])).rows[0].id
    for (let n = 1; n <= 3; n++) await salvar(null, { titulo: `v${n}`, estado: 'comprado', serie_id: serie, numero_volume: n })
    await db.query(`select serie_marcar_lida($1, 4.5, 'Ótima', 'serie_e_sem_nota', true, true)`, [serie])
    expect(await feed()).toEqual([])
    expect(await avisos()).toEqual([])
    const vols = (await db.query<{ estado: string; critica: string; nota: string }>(`select estado, critica, nota from itens where serie_id = $1`, [serie])).rows
    expect(vols.map((v) => [v.estado, v.critica, Number(v.nota)])).toEqual(Array(3).fill(['lido', 'Ótima', 4.5]))
    await db.query(`select serie_marcar_lida($1, 2, 'Mudei', 'serie_e_todos', false)`, [serie])
    expect(await feed()).toEqual([])
    expect(await avisos()).toEqual([])
  })

  it('série inteira sem a opção (chamada do app antigo, 5 parâmetros) continua agrupada', async () => {
    await limpar()
    const serie = (await db.query<{ id: string }>(`insert into series(user_id, nome, tipo) values ($1, 'Normal', 'hq') returning id`, [U])).rows[0].id
    for (let n = 1; n <= 3; n++) await salvar(null, { titulo: `v${n}`, estado: 'comprado', serie_id: serie, numero_volume: n })
    await db.query(`select serie_marcar_lida(p_serie := $1, p_nota := null, p_critica := null, p_modo := 'serie', p_marcar_lidos := true)`, [serie])
    expect((await feed()).map((p) => p.qtd)).toEqual([3])
  })

  it('"Li hoje" com a opção: nenhum post nem lote; sem a opção, card de lote', async () => {
    await limpar()
    const a = await comprado('A')
    const b = await comprado('B')
    await db.query(`select itens_marcar_lidos_lote('2020-03-03', $1::jsonb, true)`, [JSON.stringify([{ item_id: a, nota: 4, critica: 'ca' }, { item_id: b }])])
    expect(await feed()).toEqual([])
    expect(await avisos()).toEqual([])
    expect((await db.query<{ n: number }>(`select count(*)::int n from itens where feed_lote_id is not null`)).rows[0].n).toBe(0)
    const c = await comprado('C')
    const d = await comprado('D')
    await db.query(`select itens_marcar_lidos_lote(null, $1::jsonb)`, [JSON.stringify([{ item_id: c }, { item_id: d }])])
    expect((await feed()).map((p) => p.qtd)).toEqual([2])
  })

  it('exemplar que acompanha a leitura antiga não publica ao ser desvinculado', async () => {
    await limpar()
    const principal = await comprado('Principal')
    const variante = await comprado('Variante')
    await db.query(`select item_definir_variante($1, $2)`, [variante, principal])
    await marcarAntiga(principal)
    await db.query(`select item_definir_variante($1, null)`, [variante])
    expect((await itemDe(variante)).lido_marcado_em).toBeNull()
    expect(await feed()).toEqual([])
  })

  it('o anônimo não executa as assinaturas novas', async () => {
    const r = await admin(`
      select bool_or(has_function_privilege('anon', f, 'execute')) as algum
        from unnest(array['serie_marcar_lida(uuid,numeric,text,text,boolean,boolean)', 'itens_marcar_lidos_lote(date,jsonb,boolean)']) f
    `)
    expect(r[0].algum).toBe(false)
  })
})

describe('foto da leitura da série (migration 0048)', () => {
  // Dono (Ana, U), amigo (Beto) e desconhecido (Caio).
  const CAIO = '88888888-8888-8888-8888-888888888888'
  const como = async <T,>(uid: string, fn: () => Promise<T>): Promise<T> => {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const admin = async (sql: string) => {
    await db.query(`reset role`)
    try {
      return (await db.exec(sql)).at(-1)!.rows as Record<string, unknown>[]
    } finally {
      await db.query(`set role authenticated`)
    }
  }
  const caminho = (id: string, dono = U) => `${dono}/${id}-resenha-1734000000000.webp`
  const versao = (id: string) => `${id}-resenha-1734000000000.webp`
  /** Série com `n` volumes comprados. */
  const serie = async (nome: string, n: number) => {
    const s = (await db.query<{ s: string }>(`select serie_salvar(null, $1::jsonb, '{}') s`, [JSON.stringify({ nome, tipo: 'hq', tem_numeracao: true })])).rows[0].s
    const itens: string[] = []
    for (let k = 1; k <= n; k++) {
      itens.push((await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: `${nome} ${k}`, tipo: 'hq', estado: 'comprado', prioridade: 0, serie_id: s, numero_volume: k })])).rows[0].id)
    }
    return { s, itens }
  }
  const marcarSerie = (s: string, semPost = false) => db.query(`select serie_marcar_lida($1, null, null, 'serie', true, $2)`, [s, semPost])
  const porFoto = (s: string, spoiler = false) => db.query(`update series set critica_foto = $1, critica_foto_spoiler = $2 where id = $3`, [caminho(s), spoiler, s])
  const post = async (serieNome: string) =>
    (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows.find((r) => r.serie_nome === serieNome)
  const rota = async (item: string) => (await db.query<{ f: string | null }>(`select feed_foto_serie($1) f`, [item])).rows[0].f

  beforeAll(async () => {
    await admin(`
      insert into auth.users values ('${CAIO}') on conflict do nothing;
      delete from notificacoes; delete from amizades; delete from listas; delete from itens; delete from series; delete from perfis;
      insert into perfis(user_id, apelido, nome_exibicao) values ('${U}', 'ana', 'Ana'), ('${OUTRO}', 'beto', 'Beto'), ('${CAIO}', 'caio', 'Caio');
    `)
    const id = await como(OUTRO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [id])
    await db.query(`select feed_configurar(true)`)
    await db.query(`select amigos_escopo_atualizar('{colecao,lidos,notas_criticas}')`)
  })

  it('o card agrupado traz a foto da série; a dos volumes continua como antes', async () => {
    const { s, itens } = await serie('Akira', 3)
    await marcarSerie(s)
    expect(await post('Akira')).toMatchObject({ qtd: 3, serie_foto_versao: null, serie_foto_spoiler: null, foto_item: null })
    await db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(itens[0]), itens[0]])
    await porFoto(s)
    for (const uid of [U, OUTRO]) {
      await como(uid, async () => {
        const p = (await post('Akira'))!
        expect(p).toMatchObject({ serie_foto_versao: versao(s), serie_foto_spoiler: false, foto_item: itens[0], foto_versao: versao(itens[0]) })
        expect(await rota(p.item_id as string)).toBe(caminho(s))
      })
    }
    await como(CAIO, async () => expect(await rota(itens[0])).toBeNull())
  })

  it('post de um volume só não mostra a foto da série, nem pela rota', async () => {
    const { s, itens } = await serie('Solo', 1)
    await marcarSerie(s)
    await porFoto(s)
    expect(await post('Solo')).toMatchObject({ qtd: 1, serie_foto_versao: null })
    expect(await rota(itens[0])).toBeNull()
  })

  it('card com parte dos volumes (marcados em dias diferentes) também traz a foto; o volume sozinho não', async () => {
    const { s, itens } = await serie('Parte', 3)
    await db.query(`update itens set estado = 'lido' where id = $1`, [itens[0]])
    await admin(`update itens set lido_marcado_em = now() - interval '3 days' where id = '${itens[0]}'`)
    await marcarSerie(s)
    await porFoto(s)
    const posts = (await db.query<Record<string, unknown>>(`select * from feed_listar()`)).rows.filter((r) => r.serie_nome === 'Parte')
    expect(posts.map((p) => [p.qtd, p.serie_foto_versao])).toEqual([[2, versao(s)], [1, null]])
    await como(OUTRO, async () => expect(await rota(itens[0])).toBeNull())
  })

  it('spoiler marca a foto; crítica privada e escopo sem notas escondem', async () => {
    const { s } = await serie('Regras', 2)
    await marcarSerie(s)
    await porFoto(s, true)
    const item = (await post('Regras'))!.item_id as string
    await como(OUTRO, async () => expect(await post('Regras')).toMatchObject({ serie_foto_spoiler: true }))

    await db.query(`update series set critica_privada = true where id = $1`, [s])
    expect(await post('Regras')).toMatchObject({ serie_foto_versao: null })
    await como(OUTRO, async () => {
      expect(await post('Regras')).toMatchObject({ serie_foto_versao: null, serie_foto_spoiler: null })
      expect(await rota(item)).toBeNull()
    })
    await db.query(`update series set critica_privada = false where id = $1`, [s])

    await db.query(`select amigos_escopo_atualizar('{colecao,lidos}')`)
    await como(OUTRO, async () => {
      expect(await post('Regras')).toMatchObject({ serie_foto_versao: null })
      expect(await rota(item)).toBeNull()
    })
    await db.query(`select amigos_escopo_atualizar('{colecao,lidos,notas_criticas}')`)
  })

  it('leitura antiga com foto: nenhum post e nenhum aviso', async () => {
    await admin(`delete from notificacoes`)
    const { s, itens } = await serie('Antiga', 2)
    await marcarSerie(s, true)
    await porFoto(s)
    expect(await post('Antiga')).toBeUndefined()
    await como(OUTRO, async () => {
      expect(await post('Antiga')).toBeUndefined()
      expect(await rota(itens[0])).toBeNull()
    })
    expect(await admin(`select * from notificacoes`)).toEqual([])
  })

  it('pôr, trocar e tirar a foto (volume e série) não cria post, não muda posição nem horário e não avisa', async () => {
    const avulso = (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Avulso editado', tipo: 'hq', estado: 'lido', prioridade: 0 })])).rows[0].id
    const { s } = await serie('Edita', 2)
    await marcarSerie(s)
    await admin(`update itens set lido_marcado_em = now() - interval '2 days' where id = '${avulso}' or serie_id = '${s}'`)
    const retrato = async () => ({
      feed: (await db.query<{ item_id: string; marcado_em: string; qtd: number }>(`select item_id, marcado_em, qtd from feed_listar()`)).rows,
      avisos: await admin(`select * from notificacoes order by id`),
      carimbos: (await db.query(`select id, lido_em::text, lido_marcado_em from itens order by id`)).rows,
    })
    const antes = await retrato()
    for (const c of [caminho(avulso), caminho(avulso).replace('000.webp', '001.webp'), null]) {
      await db.query(`update itens set critica_foto = $1 where id = $2`, [c, avulso])
      expect(await retrato()).toEqual(antes)
    }
    for (const c of [caminho(s), caminho(s).replace('000.webp', '001.webp'), null]) {
      await db.query(`update series set critica_foto = $1 where id = $2`, [c, s])
      expect(await retrato()).toEqual(antes)
    }
  })

  it('outra pessoa (amiga ou não) não consegue alterar nem apagar minhas fotos', async () => {
    const { s, itens } = await serie('Alheia', 2)
    await marcarSerie(s)
    await porFoto(s)
    await db.query(`update itens set critica_foto = $1 where id = $2`, [caminho(itens[0]), itens[0]])
    for (const uid of [OUTRO, CAIO]) {
      await como(uid, async () => {
        expect((await db.query(`update series set critica_foto = null where id = $1 returning id`, [s])).rows).toEqual([])
        expect((await db.query(`update series set critica_foto = $1 where id = $2 returning id`, [caminho(s, uid), s])).rows).toEqual([])
        expect((await db.query(`update series set critica_foto_spoiler = true where id = $1 returning id`, [s])).rows).toEqual([])
        expect((await db.query(`update itens set critica_foto = null where id = $1 returning id`, [itens[0]])).rows).toEqual([])
        expect((await db.query(`select id from series where id = $1`, [s])).rows).toEqual([])
      })
    }
    const fotos = await admin(`select s.critica_foto serie, s.critica_foto_spoiler spoiler, i.critica_foto volume from series s join itens i on i.id = '${itens[0]}' where s.id = '${s}'`)
    expect(fotos).toEqual([{ serie: caminho(s), spoiler: false, volume: caminho(itens[0]) }])
  })

  it('a série só aceita caminho na pasta do dono e no formato de foto', async () => {
    const { s } = await serie('Caminho 48', 1)
    for (const c of [caminho(s, OUTRO), `${U}/${s}-1734000000000.webp`, `${U}/../x-resenha-1.webp`]) {
      await expect(db.query(`update series set critica_foto = $1 where id = $2`, [c, s])).rejects.toThrow()
    }
  })

  it('migration: feed_listar e feed_foto_serie exigem login', () => {
    const sql = readFileSync(path.join(PASTA, '0048_foto_na_leitura_da_serie.sql'), 'utf8')
    expect(sql).toContain('revoke all on function feed_listar(int, timestamptz) from public, anon;')
    expect(sql).toContain('revoke all on function feed_foto_serie(uuid) from public, anon;')
  })
})

describe('ver como amigo (migration 0049)', () => {
  const PREVIA_AMIGO = '88888888-8888-8888-8888-888888888888'
  let serie: string

  async function como<T>(uid: string, fn: () => Promise<T>): Promise<T> {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const mkItem = async (extra: object) =>
    (await db.query<{ id: string }>(`select item_salvar(null, $1::jsonb, '{}') id`, [JSON.stringify({ titulo: 'Item', tipo: 'hq', ...extra })])).rows[0].id
  const linhas = async (sql: string, args: unknown[] = []) => (await db.query<Record<string, unknown>>(sql, args)).rows

  beforeAll(async () => {
    await db.query(`reset role`)
    await db.query(`insert into auth.users values ('${PREVIA_AMIGO}') on conflict do nothing`)
    await db.exec(`delete from amizades; delete from itens; delete from series; delete from perfis;`)
    await db.query(`set role authenticated`)
    await db.query(`insert into perfis(user_id, apelido, nome_exibicao) values ($1, 'ana', 'Ana')`, [U])
    await como(PREVIA_AMIGO, () => db.query(`insert into perfis(user_id, apelido) values ($1, 'duda')`, [PREVIA_AMIGO]))
    const pedido = await como(PREVIA_AMIGO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [pedido])
    serie = (await db.query<{ id: string }>(`insert into series(user_id,nome,tipo) values ($1,'Saga','hq') returning id`, [U])).rows[0].id
    await mkItem({ titulo: 'Na estante', estado: 'comprado', serie_id: serie, numero_volume: 1 })
    const desejo = await mkItem({ titulo: 'Quero', estado: 'desejo' })
    await db.query(`select amigos_escopo_atualizar(array['colecao','series','desejos'])`)
    await como(PREVIA_AMIGO, () => db.query(`select presente_marcar($1)`, [desejo]))
  })

  it('mostra o mesmo que o amigo vê, sem nunca revelar a reserva do presente', async () => {
    const doAmigo = await como(PREVIA_AMIGO, () => linhas(`select * from amigo_itens('ana', 'desejos')`))
    const meus = await linhas(`select * from previa_itens('desejos')`)
    expect(doAmigo[0].reservado).toBe(true)
    expect(meus.map((r) => r.titulo)).toEqual(doAmigo.map((r) => r.titulo))
    expect(meus.every((r) => r.reservado === false && r.reservado_por_mim === false)).toBe(true)
  })

  it('respeita o escopo dos amigos, seção por seção', async () => {
    expect((await linhas(`select * from previa_itens('colecao')`)).map((r) => r.titulo)).toEqual(['Na estante'])
    expect(await linhas(`select * from previa_itens('lidos')`)).toEqual([])
    expect((await linhas(`select * from previa_series()`)).map((r) => r.nome)).toEqual(['Saga'])
    const { r } = (await linhas(`select previa_resumo() r`))[0] as { r: { nome: string; escopo: string[]; lidos: number | null } }
    expect(r.nome).toBe('Ana')
    expect(r.lidos).toBeNull()
  })

  it('favoritos seguem as regras do perfil do amigo', async () => {
    await db.query(`select favoritos_salvar($1::jsonb)`, [JSON.stringify([{ tipo: 'serie', id: serie }])])
    expect((await linhas(`select * from previa_favoritos()`)).map((r) => r.nome)).toEqual(['Saga'])
  })

  it('cada um só vê a própria prévia; sem perfil, nada', async () => {
    await como(PREVIA_AMIGO, async () => expect(await linhas(`select * from previa_itens('colecao')`)).toEqual([]))
    await como(OUTRO, async () => {
      expect((await linhas(`select previa_resumo() r`))[0].r).toBeNull()
      expect(await linhas(`select * from previa_itens('colecao')`)).toEqual([])
    })
  })
})

describe('última visita ao feed (migration 0050)', () => {
  const VISTO_AMIGO = '77777777-7777-7777-7777-777777777777'

  async function como<T>(uid: string, fn: () => Promise<T>): Promise<T> {
    await db.query(`select set_config('app.uid','${uid}',false)`)
    try {
      return await fn()
    } finally {
      await db.query(`select set_config('app.uid','${U}',false)`)
    }
  }
  const novos = async () => (await db.query<{ n: number }>(`select feed_novos_contar() n`)).rows[0].n

  beforeAll(async () => {
    await db.query(`reset role`)
    await db.query(`insert into auth.users values ('${VISTO_AMIGO}') on conflict do nothing`)
    await db.exec(`delete from amizades; delete from itens; delete from series; delete from perfis;`)
    await db.query(`set role authenticated`)
    await db.query(`insert into perfis(user_id, apelido) values ($1, 'ana')`, [U])
    await como(VISTO_AMIGO, () => db.query(`insert into perfis(user_id, apelido) values ($1, 'edu')`, [VISTO_AMIGO]))
    const pedido = await como(VISTO_AMIGO, async () => (await db.query<{ id: string }>(`select amizade_solicitar('ana') id`)).rows[0].id)
    await db.query(`select amizade_responder($1, true)`, [pedido])
    await como(VISTO_AMIGO, async () => {
      await db.query(`select feed_configurar(true)`)
      await db.query(`select item_salvar(null, $1::jsonb, '{}')`, [JSON.stringify({ titulo: 'Lido pelo amigo', tipo: 'hq', estado: 'lido' })])
    })
  })

  it('sem visita registrada, nada é contado como novo', async () => {
    expect(await novos()).toBe(0)
  })

  it('conta só o que os amigos marcaram depois da visita', async () => {
    await db.query(`update perfis set feed_visto_em = now() - interval '1 day' where user_id = $1`, [U])
    expect(await novos()).toBe(1)
    await db.query(`update perfis set feed_visto_em = now() + interval '1 minute' where user_id = $1`, [U])
    expect(await novos()).toBe(0)
  })

  it('os próprios posts não contam, e ninguém marca a visita de outra pessoa', async () => {
    await como(VISTO_AMIGO, async () => {
      await db.query(`update perfis set feed_visto_em = now() - interval '1 day' where user_id = $1`, [VISTO_AMIGO])
      expect(await novos()).toBe(0)
      const r = await db.query(`update perfis set feed_visto_em = null where user_id = $1`, [U])
      expect(r.affectedRows).toBe(0)
    })
  })
})
