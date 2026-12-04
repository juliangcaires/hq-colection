import type { EstadoItem } from '@/lib/types'

/**
 * "Não sei o que ler": quem pode ser sorteado e o sorteio em si. Funções puras, sem I/O.
 *
 * - Só entra o que a pessoa tem e não leu (`comprado`). Desejo (inclusive "a caminho"), lido e variante ficam de fora.
 * - Cada série vale UM candidato: o próximo volume dela, que é o não lido de MENOR número. Item sem série vale um cada.
 * - O número manda sempre que existir, mesmo com `tem_numeracao` desligado (a flag nasceu desligada na 0004, e ignorar
 *   o número faria uma série antiga recomendar o #5 antes do #3). Sem número, vem o mais antigo na coleção, depois dos numerados.
 * - Número repetido na série vale um volume só (como no progresso da série): se um deles foi lido, o número está lido.
 * - Volume emprestado não é sorteado. Se o próximo da série está emprestado (e não há outro exemplar do mesmo número em
 *   casa), a série inteira espera: pular para o seguinte quebraria a ordem de leitura.
 */

export type ItemParaSorteio = {
  id: string
  serie_id: string | null
  numero_volume: number | string | null
  estado: EstadoItem
  variante_de: string | null
  created_at: string
}

/** O que a tela do sorteio mostra de cada candidato (vem de `listarSugestoesDeLeitura`). */
export type SugestaoDeLeitura = {
  chave: string
  id: string
  titulo: string
  serieNome: string | null
  numeroVolume: number | null
  capaUrl: string | null
}

export type Candidato<T extends ItemParaSorteio> = {
  /** Id da série, ou do item quando é volume avulso: é o que o "Sortear de novo" evita repetir. */
  chave: string
  item: T
}

function numeroDe(item: ItemParaSorteio): number | null {
  if (item.numero_volume === null || item.numero_volume === '') return null
  const n = Number(item.numero_volume)
  return Number.isFinite(n) ? n : null
}

function maisAntigoPrimeiro(a: ItemParaSorteio, b: ItemParaSorteio): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1
  if (a.id === b.id) return 0
  return a.id < b.id ? -1 : 1
}

/** O volume da série que pode ser recomendado agora, ou `null` (tudo lido, ou o próximo está emprestado). */
function proximoDaSerie<T extends ItemParaSorteio>(volumes: T[], emprestados: ReadonlySet<string>): T | null {
  const numerosLidos = new Set(volumes.filter((v) => v.estado === 'lido').map(numeroDe))
  const naoLidos = volumes.filter((v) => {
    const n = numeroDe(v)
    return v.estado === 'comprado' && (n === null || !numerosLidos.has(n))
  })

  const numerados = naoLidos.filter((v) => numeroDe(v) !== null)
  if (numerados.length > 0) {
    const menor = Math.min(...numerados.map((v) => numeroDe(v)!))
    return numerados.filter((v) => numeroDe(v) === menor && !emprestados.has(v.id)).sort(maisAntigoPrimeiro)[0] ?? null
  }

  return naoLidos.filter((v) => !emprestados.has(v.id)).sort(maisAntigoPrimeiro)[0] ?? null
}

/** `emprestados`: ids dos itens com empréstimo em aberto. */
export function candidatosDeLeitura<T extends ItemParaSorteio>(itens: T[], emprestados: ReadonlySet<string>): Candidato<T>[] {
  const candidatos: Candidato<T>[] = []
  const series = new Map<string, T[]>()

  for (const item of itens) {
    if (item.variante_de || item.estado === 'desejo') continue
    if (!item.serie_id) {
      if (item.estado === 'comprado' && !emprestados.has(item.id)) candidatos.push({ chave: item.id, item })
      continue
    }
    const volumes = series.get(item.serie_id)
    if (volumes) volumes.push(item)
    else series.set(item.serie_id, [item])
  }

  for (const [chave, volumes] of series) {
    const item = proximoDaSerie(volumes, emprestados)
    if (item) candidatos.push({ chave, item })
  }

  return candidatos
}

/**
 * Sorteia um candidato, todos com a mesma chance. `anterior` é a chave do recém-sorteado: não se repete enquanto
 * houver outro. `aleatorio` (0 ≤ x < 1) só é trocado nos testes.
 */
export function sortearCandidato<C extends { chave: string }>(
  candidatos: readonly C[],
  anterior: string | null = null,
  aleatorio: () => number = Math.random
): C | null {
  const outros = candidatos.filter((c) => c.chave !== anterior)
  const disponiveis = outros.length > 0 ? outros : candidatos
  if (disponiveis.length === 0) return null
  return disponiveis[Math.min(disponiveis.length - 1, Math.floor(aleatorio() * disponiveis.length))]
}

/** Quanto cada capa fica na tela durante o embaralhamento (ms): começa rápido e vai freando. */
export const RITMO_DO_SORTEIO = [70, 70, 75, 80, 85, 95, 105, 120, 140, 165, 195, 230, 270] as const

/**
 * As capas que passam antes de o sorteado aparecer: uma por batida do ritmo, sem repetir a mesma em batidas seguidas
 * e sem terminar no próprio sorteado (senão o "parou" não se percebe). Com um candidato só, repete ele.
 */
export function quadrosDoSorteio<C extends { chave: string }>(
  candidatos: readonly C[],
  sorteado: C,
  quantos: number = RITMO_DO_SORTEIO.length,
  aleatorio: () => number = Math.random
): C[] {
  const quadros: C[] = []
  for (let i = 0; i < quantos; i++) {
    const evitar = i === quantos - 1 ? sorteado.chave : null
    const semEles = candidatos.filter((c) => c.chave !== quadros[i - 1]?.chave && c.chave !== evitar)
    quadros.push(sortearCandidato(semEles.length > 0 ? semEles : candidatos, null, aleatorio) ?? sorteado)
  }
  return quadros
}
