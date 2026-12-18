/** As quatro abas da barra de baixo (o "+" não é uma rota). */
export type Aba = '/' | '/colecao' | '/feed' | '/perfil'

// Séries (inclusive `/serie/[id]`, no singular) e Desejos são abas dentro da Coleção.
const DA_COLECAO = ['colecao', 'series', 'serie', 'desejos']
// Páginas a que se chega pelo Perfil.
const DO_PERFIL = ['perfil', 'diario', 'estatisticas', 'ranking', 'listas', 'amigos', 'emprestimos', 'tags', 'importar', 'configuracoes']
// As que a sidebar lista por conta própria; as outras do Perfil acendem o próprio "Perfil".
const PROPRIOS_DA_SIDEBAR = ['notificacoes', 'diario', 'estatisticas', 'listas', 'amigos']

const primeiroSegmento = (pathname: string) => pathname.split('/')[1] ?? ''

/**
 * Aba da barra de baixo que a rota acende, ou null. `/item/[id]` fica de fora de propósito: um item se abre de vários
 * lugares, então acender uma aba erraria muitas vezes.
 */
export function abaAtiva(pathname: string): Aba | null {
  const segmento = primeiroSegmento(pathname)
  if (segmento === '') return '/'
  if (segmento === 'feed') return '/feed'
  if (DA_COLECAO.includes(segmento)) return '/colecao'
  if (DO_PERFIL.includes(segmento)) return '/perfil'
  return null
}

/** Item da sidebar que a rota acende: os itens próprios dela primeiro, senão a mesma regra da barra de baixo. */
export function itemAtivoNaSidebar(pathname: string): string | null {
  const segmento = primeiroSegmento(pathname)
  return PROPRIOS_DA_SIDEBAR.includes(segmento) ? `/${segmento}` : abaAtiva(pathname)
}

export function iniciais(email?: string): string {
  const base = (email ?? '').split('@')[0].replace(/[^a-zA-Z0-9]+/g, ' ').trim()
  if (!base) return '?'
  const partes = base.split(' ')
  const letras = partes.length > 1 ? partes[0][0] + partes[1][0] : base.slice(0, 2)
  return letras.toUpperCase()
}
