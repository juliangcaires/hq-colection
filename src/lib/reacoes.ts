import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

/**
 * Reações do feed e das listas (migration 0046). A CHAVE é o que o banco guarda (com CHECK); o emoji e o rótulo de cada
 * uma vivem só aqui. A ordem é a da bandeja e desempata a contagem.
 */
export const REACOES = [
  { chave: 'coracao', emoji: '❤️', rotulo: 'Coração' },
  { chave: 'fogo', emoji: '🔥', rotulo: 'Fogo' },
  { chave: 'riso', emoji: '😂', rotulo: 'Riso' },
  { chave: 'surpresa', emoji: '😮', rotulo: 'Surpresa' },
  { chave: 'triste', emoji: '😢', rotulo: 'Tristeza' },
  { chave: 'pow', emoji: '💥', rotulo: 'POW!' },
  { chave: 'palmas', emoji: '👏', rotulo: 'Palmas' },
] as const

export type ChaveDeReacao = (typeof REACOES)[number]['chave']
/** O toque direto no botão (e a curtida do app antigo). */
export const REACAO_PADRAO: ChaveDeReacao = 'coracao'

const CHAVES = REACOES.map((r) => r.chave)
export const reacaoSchema = z.enum(CHAVES as [ChaveDeReacao, ...ChaveDeReacao[]])

/** Chave desconhecida ou ausente vale como coração (o padrão do banco). */
export function reacaoDe(chave: string | null | undefined): (typeof REACOES)[number] {
  return REACOES.find((r) => r.chave === chave) ?? REACOES[0]
}

export type ReacoesDoAlvo = {
  /** Quantas de cada, contando só quem você pode ver (a sua inclusive). */
  contagens: Partial<Record<ChaveDeReacao, number>>
  minha: ChaveDeReacao | null
}

export const SEM_REACOES: ReacoesDoAlvo = { contagens: {}, minha: null }

export function totalDeReacoes(r: ReacoesDoAlvo): number {
  return Object.values(r.contagens).reduce((soma, n) => soma + (n ?? 0), 0)
}

/** As `limite` mais usadas, da maior para a menor; empate segue a ordem de `REACOES`. */
export function maisUsadas(r: ReacoesDoAlvo, limite = 3): (typeof REACOES)[number][] {
  return REACOES.filter((x) => (r.contagens[x.chave] ?? 0) > 0)
    .sort((a, b) => (r.contagens[b.chave] ?? 0) - (r.contagens[a.chave] ?? 0))
    .slice(0, limite)
}

/** O estado depois de você passar a reagir com `nova` (null = remover). Trocar não muda o total. */
export function aplicarReacao(atual: ReacoesDoAlvo, nova: ChaveDeReacao | null): ReacoesDoAlvo {
  if (atual.minha === nova) return atual
  const contagens = { ...atual.contagens }
  if (atual.minha) {
    const resto = (contagens[atual.minha] ?? 0) - 1
    if (resto > 0) contagens[atual.minha] = resto
    else delete contagens[atual.minha]
  }
  if (nova) contagens[nova] = (contagens[nova] ?? 0) + 1
  return { contagens, minha: nova }
}

/** Só com a contagem antiga (`curtidas`/`curti`): tudo é coração. */
export function reacoesDeCurtidas(curtidas: number, curti: boolean): ReacoesDoAlvo {
  return { contagens: curtidas > 0 ? { [REACAO_PADRAO]: curtidas } : {}, minha: curti ? REACAO_PADRAO : null }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cliente = SupabaseClient<any>
export type AlvoDeReacao = 'feed' | 'lista'

/**
 * Resumo por item do feed (ou por lista). Devolve a função que dá o de cada alvo; se a consulta falhar, ela cai nas
 * contagens antigas, para a tela não quebrar.
 */
export async function carregarReacoes(
  supabase: Cliente,
  alvo: AlvoDeReacao,
  ids: string[]
): Promise<(id: string, curtidas: number, curti: boolean) => ReacoesDoAlvo> {
  if (ids.length === 0) return (_id, curtidas, curti) => reacoesDeCurtidas(curtidas, curti)
  const { data, error } = await supabase.rpc(alvo === 'feed' ? 'feed_reacoes_resumo' : 'lista_reacoes_resumo', alvo === 'feed' ? { p_itens: ids } : { p_listas: ids })
  if (error) return (_id, curtidas, curti) => reacoesDeCurtidas(curtidas, curti)
  const porAlvo = new Map<string, ReacoesDoAlvo>()
  for (const r of (data ?? []) as Record<string, unknown>[]) {
    const id = String(r.alvo_id)
    const atual = porAlvo.get(id) ?? { contagens: {}, minha: null }
    const chave = reacaoDe(r.reacao as string).chave
    atual.contagens[chave] = Number(r.qtd ?? 0)
    if (r.minha === true) atual.minha = chave
    porAlvo.set(id, atual)
  }
  return (id) => porAlvo.get(id) ?? SEM_REACOES
}

export type QuemReagiu = {
  apelido: string | null
  nome: string | null
  avatarUrl: string | null
  reacao: ChaveDeReacao
  meu: boolean
}

export async function carregarQuemReagiu(supabase: Cliente, alvo: AlvoDeReacao, id: string): Promise<QuemReagiu[]> {
  const { data, error } = await supabase.rpc(alvo === 'feed' ? 'feed_reacoes_listar' : 'lista_reacoes_listar', alvo === 'feed' ? { p_item: id } : { p_lista: id })
  if (error) throw new Error(error.message)
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    apelido: (r.apelido as string | null) ?? null,
    nome: (r.nome_exibicao as string | null) ?? null,
    avatarUrl: (r.avatar_url as string | null) ?? null,
    reacao: reacaoDe(r.reacao as string).chave,
    meu: r.meu === true,
  }))
}
