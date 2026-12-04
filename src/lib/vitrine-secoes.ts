import type { SecaoCompartilhavel } from '@/lib/compartilhamento'

export type SecaoDeNav = { sufixo: string; rotulo: string; requer: SecaoCompartilhavel }

/**
 * Abas da vitrine, na ordem em que aparecem. Fica fora do componente de navegação (`'use client'`) porque as
 * páginas de servidor também leem a lista: importada de um módulo de cliente, ela chega só como referência.
 */
export const SECOES_DA_VITRINE: SecaoDeNav[] = [
  { sufixo: '', rotulo: 'Coleção', requer: 'colecao' },
  { sufixo: '/series', rotulo: 'Séries', requer: 'series' },
  { sufixo: '/lidos', rotulo: 'Lidos', requer: 'lidos' },
  { sufixo: '/ranking', rotulo: 'Ranking', requer: 'ranking' },
  { sufixo: '/desejos', rotulo: 'Desejos', requer: 'desejos' },
]
