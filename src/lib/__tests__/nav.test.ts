import { describe, expect, it } from 'vitest'
import { abaAtiva, itemAtivoNaSidebar } from '@/lib/nav'

describe('abaAtiva (barra de baixo)', () => {
  it('Início só na raiz', () => {
    expect(abaAtiva('/')).toBe('/')
    expect(abaAtiva('/feed')).toBe('/feed')
  })

  it('Séries, detalhe da série e Desejos acendem Coleção', () => {
    for (const rota of ['/colecao', '/series', '/serie/abc', '/desejos']) expect(abaAtiva(rota)).toBe('/colecao')
  })

  it('o Perfil e as páginas que saem dele acendem Perfil', () => {
    for (const rota of ['/perfil', '/perfil/como-amigo/series', '/diario', '/estatisticas/ano', '/ranking/obra', '/listas/1', '/amigos/ana', '/emprestimos', '/tags', '/importar', '/configuracoes']) {
      expect(abaAtiva(rota)).toBe('/perfil')
    }
  })

  it('item e notificações não acendem nada; prefixo parecido não conta', () => {
    for (const rota of ['/item/1', '/notificacoes', '/feedback']) expect(abaAtiva(rota)).toBeNull()
  })
})

describe('itemAtivoNaSidebar', () => {
  it('os itens próprios da sidebar acendem sozinhos', () => {
    expect(itemAtivoNaSidebar('/diario')).toBe('/diario')
    expect(itemAtivoNaSidebar('/estatisticas/ano')).toBe('/estatisticas')
    expect(itemAtivoNaSidebar('/listas/1')).toBe('/listas')
    expect(itemAtivoNaSidebar('/amigos/ana/series')).toBe('/amigos')
    expect(itemAtivoNaSidebar('/notificacoes')).toBe('/notificacoes')
  })

  it('o que não está na sidebar segue a barra de baixo', () => {
    for (const rota of ['/ranking', '/emprestimos', '/tags', '/importar', '/configuracoes', '/perfil']) expect(itemAtivoNaSidebar(rota)).toBe('/perfil')
    expect(itemAtivoNaSidebar('/serie/1')).toBe('/colecao')
    expect(itemAtivoNaSidebar('/item/1')).toBeNull()
  })
})
