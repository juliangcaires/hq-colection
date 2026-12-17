import type { SupabaseClient } from '@supabase/supabase-js'
import { carregarReacoes, SEM_REACOES, type ReacoesDoAlvo } from '@/lib/reacoes'

/**
 * Notas e críticas dos amigos para a mesma obra/série (migration 0019). Só chama `obra_amigos` e `serie_amigos`,
 * que decidem quem vê o quê (amizade aceita, escopo `notas_criticas`, crítica privada nunca sai).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any>

export type AvaliacaoDeAmigo = {
  /** Item do amigo: alvo de curtidas e comentários. Null nas séries. */
  itemId: string | null
  apelido: string | null
  nome: string | null
  avatarUrl: string | null
  nota: number | null
  critica: string | null
  /** A crítica é spoiler: o leitor vê um cartão recolhido (0024). Só vem verdadeiro junto com a crítica. */
  criticaSpoiler: boolean
  lidoEm: string | null
  /**
   * 'isbn' = mesmo ISBN; 'nome' = mesmo nome e volume; 'manual' = vínculo feito por quem está vendo (0020);
   * 'edicao' = casou com outra edição da mesma obra na coleção de quem está vendo (0042).
   */
  casouPor: 'isbn' | 'nome' | 'manual' | 'edicao' | null
  interagivel: boolean
  curtidas: number
  curti: boolean
  /** Por reação (0046). */
  reacoes: ReacoesDoAlvo
  comentarios: number
}

export type MediaDosAmigos = { media: number; qtd: number }

/** Motivo do casamento como aparece na tela. */
export function rotuloCasouPor(c: AvaliacaoDeAmigo['casouPor']): string | null {
  if (c === 'isbn') return 'mesmo ISBN'
  if (c === 'nome') return 'mesmo nome e volume'
  if (c === 'manual') return 'vínculo manual'
  if (c === 'edicao') return 'outra edição sua'
  return null
}

export function casouPorDe(v: unknown): 'isbn' | 'nome' | 'manual' {
  return v === 'isbn' ? 'isbn' : v === 'manual' ? 'manual' : 'nome'
}

export type ObraDeAmigo = {
  obraChave: string
  apelido: string | null
  nome: string | null
  titulo: string
  numeroVolume: number | null
  serieNome: string | null
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v))

/** Média só das notas presentes (arredondada a 1 casa); null se ninguém avaliou. */
export function mediaDosAmigos(avaliacoes: Pick<AvaliacaoDeAmigo, 'nota'>[]): MediaDosAmigos | null {
  const notas = avaliacoes.map((a) => a.nota).filter((n): n is number => n !== null)
  if (notas.length === 0) return null
  return { media: Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10, qtd: notas.length }
}

export async function carregarObraAmigos(supabase: Cliente, obraChave: string | null, isbn: string | null): Promise<AvaliacaoDeAmigo[]> {
  // Sem chave ainda dá para casar pelo ISBN (0020).
  if (!obraChave && !isbn) return []
  const { data, error } = await supabase.rpc('obra_amigos', { p_obra_chave: obraChave ?? '', p_isbn: isbn || null })
  if (error) throw new Error(error.message)
  const linhas = (data ?? []) as Record<string, unknown>[]
  const reacoesDe = await carregarReacoes(supabase, 'feed', linhas.filter((r) => r.interagivel === true).map((r) => String(r.item_id)))
  return linhas.map((r) => ({
    itemId: String(r.item_id),
    apelido: (r.apelido as string | null) ?? null,
    nome: (r.nome_exibicao as string | null) ?? null,
    avatarUrl: (r.avatar_url as string | null) ?? null,
    nota: num(r.nota),
    critica: (r.critica as string | null) ?? null,
    criticaSpoiler: r.critica_spoiler === true,
    lidoEm: (r.lido_em as string | null) ?? null,
    casouPor: casouPorDe(r.casou_por),
    interagivel: r.interagivel === true,
    curtidas: Number(r.curtidas ?? 0),
    curti: r.curti === true,
    reacoes: reacoesDe(String(r.item_id), Number(r.curtidas ?? 0), r.curti === true),
    comentarios: Number(r.comentarios ?? 0),
  }))
}

/** Uma linha por amigo: a do volume em questão vem primeiro; amigos novos das outras edições entram depois. */
export function juntarAmigosDasEdicoes(doVolume: AvaliacaoDeAmigo[], dasEdicoes: AvaliacaoDeAmigo[][]): AvaliacaoDeAmigo[] {
  const chave = (a: AvaliacaoDeAmigo) => a.apelido ?? a.nome ?? a.itemId ?? ''
  const vistos = new Set(doVolume.map(chave))
  const resultado = [...doVolume]
  for (const lista of dasEdicoes) {
    for (const a of lista) {
      const k = chave(a)
      if (vistos.has(k)) continue
      vistos.add(k)
      resultado.push({ ...a, casouPor: 'edicao' })
    }
  }
  return resultado
}

/**
 * Notas dos amigos para o volume e para as outras edições da mesma obra que o usuário tem (0042). Falha numa edição
 * só a deixa de fora.
 */
export async function carregarObraAmigosComEdicoes(
  supabase: Cliente,
  obraChave: string | null,
  isbn: string | null,
  edicoes: { obraChave: string | null; isbn: string | null }[]
): Promise<AvaliacaoDeAmigo[]> {
  const [doVolume, ...dasEdicoes] = await Promise.all([
    carregarObraAmigos(supabase, obraChave, isbn),
    ...edicoes
      .filter((e) => (e.obraChave && e.obraChave !== obraChave) || (e.isbn && e.isbn !== isbn))
      .map((e) => carregarObraAmigos(supabase, e.obraChave, e.isbn).catch(() => [] as AvaliacaoDeAmigo[])),
  ])
  return juntarAmigosDasEdicoes(doVolume, dasEdicoes)
}

export async function carregarSerieAmigos(supabase: Cliente, serieChave: string | null): Promise<AvaliacaoDeAmigo[]> {
  if (!serieChave) return []
  const { data, error } = await supabase.rpc('serie_amigos', { p_serie_chave: serieChave })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    itemId: null,
    apelido: (r.apelido as string | null) ?? null,
    nome: (r.nome_exibicao as string | null) ?? null,
    avatarUrl: (r.avatar_url as string | null) ?? null,
    nota: num(r.nota),
    critica: (r.critica as string | null) ?? null,
    criticaSpoiler: false,
    lidoEm: null,
    casouPor: null,
    interagivel: false,
    curtidas: 0,
    curti: false,
    reacoes: SEM_REACOES,
    comentarios: 0,
  }))
}

const obraDeAmigo = (r: Record<string, unknown>): ObraDeAmigo => ({
  obraChave: String(r.obra_chave ?? r.obra_chave_amigo),
  apelido: (r.apelido as string | null) ?? null,
  nome: (r.nome_exibicao as string | null) ?? null,
  titulo: (r.titulo as string | null) ?? '',
  numeroVolume: num(r.numero_volume),
  serieNome: (r.serie_nome as string | null) ?? null,
})

/** Vínculos manuais do usuário para a obra dele (com o item do amigo, se ainda visível). */
export async function carregarEquivalencias(supabase: Cliente, obraChave: string | null): Promise<(ObraDeAmigo & { disponivel: boolean })[]> {
  if (!obraChave) return []
  const { data, error } = await supabase.rpc('obra_equivalencias_listar', { p_obra_chave: obraChave })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({ ...obraDeAmigo(r), disponivel: r.titulo !== null && r.titulo !== undefined }))
}

/** Rótulo curto de uma obra de amigo: "Série #3 — Título (@apelido)". */
export function rotuloObraDeAmigo(o: ObraDeAmigo): string {
  const vol = o.numeroVolume === null ? '' : ` #${o.numeroVolume}`
  const base = o.serieNome ? `${o.serieNome}${vol}${o.titulo && o.titulo !== o.serieNome ? ` — ${o.titulo}` : ''}` : `${o.titulo}${vol}`
  return o.apelido ? `${base} (@${o.apelido})` : base
}

/**
 * Quase-casamento: obras de amigos com o MESMO número e tipo da obra do usuário e série parecida (uma contém a
 * outra, ou ao menos metade das palavras em comum), mas com chave diferente e ainda sem vínculo. Funciona sobre as
 * chaves (`série|número|tipo`); obra sem número (`t:título`) ou avulsa não sugere nada.
 */
export function sugerirQuaseCasamentos(minhaChave: string, candidatos: ObraDeAmigo[], jaVinculadas: string[] = []): ObraDeAmigo[] {
  const [serie, numero, tipo] = minhaChave.split('|')
  if (!serie || !numero || numero.startsWith('t:') || !tipo) return []
  const minhas = new Set(serie.split(' '))
  const vistos = new Set<string>()
  return candidatos.filter((c) => {
    const [cs, cn, ct] = c.obraChave.split('|')
    if (!cs || cn !== numero || ct !== tipo || c.obraChave === minhaChave || jaVinculadas.includes(c.obraChave)) return false
    const chaveUnica = `${c.apelido}|${c.obraChave}`
    if (vistos.has(chaveUnica)) return false
    const dela = new Set(cs.split(' '))
    const comuns = [...minhas].filter((p) => dela.has(p)).length
    const parecida = comuns > 0 && comuns / Math.min(minhas.size, dela.size) >= 0.5 && comuns / Math.max(minhas.size, dela.size) >= 0.5
    if (parecida) vistos.add(chaveUnica)
    return parecida
  })
}

/** Busca (nos itens que os amigos compartilham) obras parecidas com a do usuário. Usa a RPC de busca da 0020. */
export async function carregarQuaseCasamentos(supabase: Cliente, minhaChave: string | null, nomeParaBuscar: string, jaVinculadas: string[]): Promise<ObraDeAmigo[]> {
  if (!minhaChave) return []
  // A busca é por trecho do nome: usa a palavra mais longa da série (ex.: "Absolute Batman" -> "Absolute").
  const palavra = nomeParaBuscar.split(/\s+/).filter((p) => p.length >= 3).sort((a, b) => b.length - a.length)[0]
  if (!palavra) return []
  const { data, error } = await supabase.rpc('amigos_buscar_obras', { p_termo: palavra })
  if (error) throw new Error(error.message)
  return sugerirQuaseCasamentos(minhaChave, ((data ?? []) as Record<string, unknown>[]).map(obraDeAmigo), jaVinculadas)
}
