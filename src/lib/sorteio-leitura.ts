import { editoraCanonica } from '@/lib/casamento'
import { normalizarTexto } from '@/lib/texto'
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
 * - O filtro por editora vem DEPOIS da escolha do próximo volume: ele nunca faz a série pular para um volume de outra editora.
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
  /** Editoras do volume sorteável (tags do item e da série), já com o nome canônico. Vazio = sem editora. */
  editoras: string[]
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

/** Chave de comparação de editora: "Panini Comics", "panini" e "Editora Panini" são a mesma. */
export function chaveDaEditora(nome: string): string {
  return normalizarTexto(editoraCanonica(nome) ?? nome) || nome.trim().toLowerCase()
}

/** Nomes canônicos, sem repetição, das tags do tipo `editora` (recebe as tags efetivas: as do item e as da série). */
export function editorasDasTags(tags: readonly ({ nome: string; tipo: string } | null)[]): string[] {
  const porChave = new Map<string, string>()
  for (const tag of tags) {
    if (tag?.tipo !== 'editora') continue
    const nome = tag.nome.trim()
    if (!nome) continue
    const chave = chaveDaEditora(nome)
    if (!porChave.has(chave)) porChave.set(chave, editoraCanonica(nome) ?? nome)
  }
  return [...porChave.values()]
}

export type OpcaoDeEditora = { chave: string; nome: string; total: number }

/** As editoras que têm ao menos um candidato, em ordem alfabética, com quantos candidatos cada uma tem. */
export function editorasComCandidatos(candidatos: readonly { editoras: readonly string[] }[]): OpcaoDeEditora[] {
  const opcoes = new Map<string, OpcaoDeEditora>()
  for (const candidato of candidatos) {
    for (const nome of candidato.editoras) {
      const chave = chaveDaEditora(nome)
      const opcao = opcoes.get(chave)
      if (!opcao) {
        opcoes.set(chave, { chave, nome, total: 1 })
        continue
      }
      opcao.total++
      // Grafias diferentes sem apelido conhecido ("Dark Horse" / "dark horse"): fica sempre a mesma, venha quem vier primeiro.
      if (nome.localeCompare(opcao.nome, 'pt-BR') > 0) opcao.nome = nome
    }
  }
  return [...opcoes.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}

/** `chave` null = "Qualquer editora". Candidato sem editora só aparece nesse caso. */
export function filtrarPorEditora<C extends { editoras: readonly string[] }>(candidatos: readonly C[], chave: string | null): C[] {
  if (chave === null) return [...candidatos]
  return candidatos.filter((c) => c.editoras.some((nome) => chaveDaEditora(nome) === chave))
}

/** Posição do sorteado na fita da roleta: tudo antes dela passa correndo pelo marcador. */
export const PARADA_DA_ROLETA = 28
/** Capas depois da parada, para a fita não acabar à direita do marcador. */
const SOBRA_DA_ROLETA = 4
export const TAMANHO_DA_ROLETA = PARADA_DA_ROLETA + 1 + SOBRA_DA_ROLETA

/**
 * A fita de capas da roleta, com o sorteado em `PARADA_DA_ROLETA`. É montada a partir da parada, para os dois lados:
 * assim não há capa igual lado a lado (nem colada no sorteado). Com um candidato só, repete ele.
 */
export function fitaDaRoleta<C extends { chave: string }>(
  candidatos: readonly C[],
  sorteado: C,
  aleatorio: () => number = Math.random
): C[] {
  const fita: C[] = new Array(TAMANHO_DA_ROLETA).fill(sorteado)
  const vizinho = (de: C) => sortearCandidato(candidatos, de.chave, aleatorio) ?? sorteado
  for (let i = PARADA_DA_ROLETA - 1; i >= 0; i--) fita[i] = vizinho(fita[i + 1])
  for (let i = PARADA_DA_ROLETA + 1; i < TAMANHO_DA_ROLETA; i++) fita[i] = vizinho(fita[i - 1])
  return fita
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
