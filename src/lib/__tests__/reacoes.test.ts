import { describe, expect, it, vi } from 'vitest'
import {
  aplicarReacao,
  carregarQuemReagiu,
  carregarReacoes,
  maisUsadas,
  REACOES,
  reacaoDe,
  reacaoSchema,
  reacoesDeCurtidas,
  SEM_REACOES,
  totalDeReacoes,
  type ReacoesDoAlvo,
} from '@/lib/reacoes'

describe('conjunto de reações', () => {
  it('são as 7 decididas, com emoji; o schema recusa o resto', () => {
    expect(REACOES.map((r) => [r.chave, r.emoji])).toEqual([
      ['coracao', '❤️'], ['fogo', '🔥'], ['riso', '😂'], ['surpresa', '😮'], ['triste', '😢'], ['pow', '💥'], ['palmas', '👏'],
    ])
    expect(reacaoSchema.safeParse('pow').success).toBe(true)
    expect(reacaoSchema.safeParse('coco').success).toBe(false)
    expect(reacaoDe(null).chave).toBe('coracao')
    expect(reacaoDe('coco').chave).toBe('coracao')
  })
})

describe('aplicarReacao', () => {
  const base: ReacoesDoAlvo = { contagens: { coracao: 2, fogo: 1 }, minha: null }

  it('reagir soma, trocar move sem mudar o total, remover subtrai e some com o zero', () => {
    const reagi = aplicarReacao(base, 'fogo')
    expect(reagi).toEqual({ contagens: { coracao: 2, fogo: 2 }, minha: 'fogo' })
    const troquei = aplicarReacao(reagi, 'pow')
    expect(troquei).toEqual({ contagens: { coracao: 2, fogo: 1, pow: 1 }, minha: 'pow' })
    expect(totalDeReacoes(troquei)).toBe(totalDeReacoes(reagi))
    expect(aplicarReacao(troquei, null)).toEqual(base)
    // Não altera o objeto recebido e repetir não conta duas vezes.
    expect(base).toEqual({ contagens: { coracao: 2, fogo: 1 }, minha: null })
    expect(aplicarReacao(reagi, 'fogo')).toBe(reagi)
  })

  it('as 3 mais usadas, por quantidade e depois pela ordem da bandeja', () => {
    const r: ReacoesDoAlvo = { contagens: { palmas: 5, triste: 1, riso: 1, fogo: 3 }, minha: null }
    expect(maisUsadas(r).map((x) => x.chave)).toEqual(['palmas', 'fogo', 'riso'])
    expect(totalDeReacoes(r)).toBe(10)
    expect(maisUsadas(SEM_REACOES)).toEqual([])
  })
})

describe('carregarReacoes', () => {
  it('monta o resumo por alvo com uma consulta só; alvo sem linha fica vazio', async () => {
    const rpc = vi.fn(async () => ({
      data: [
        { alvo_id: 'a', reacao: 'fogo', qtd: 2, minha: true },
        { alvo_id: 'a', reacao: 'coracao', qtd: 1, minha: false },
      ],
      error: null,
    }))
    const de = await carregarReacoes({ rpc } as never, 'feed', ['a', 'b'])
    expect(rpc).toHaveBeenCalledWith('feed_reacoes_resumo', { p_itens: ['a', 'b'] })
    expect(de('a', 3, true)).toEqual({ contagens: { fogo: 2, coracao: 1 }, minha: 'fogo' })
    expect(de('b', 0, false)).toEqual(SEM_REACOES)
    await carregarReacoes({ rpc } as never, 'lista', ['l'])
    expect(rpc).toHaveBeenLastCalledWith('lista_reacoes_resumo', { p_listas: ['l'] })
  })

  it('se a consulta falha, as curtidas de antes viram coração; sem alvo não consulta', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: 'function does not exist' } }))
    const de = await carregarReacoes({ rpc } as never, 'feed', ['a'])
    expect(de('a', 4, true)).toEqual({ contagens: { coracao: 4 }, minha: 'coracao' })
    expect(reacoesDeCurtidas(0, false)).toEqual(SEM_REACOES)
    rpc.mockClear()
    await carregarReacoes({ rpc } as never, 'feed', [])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('quem reagiu: nomes e reação', async () => {
    const rpc = vi.fn(async () => ({ data: [{ apelido: 'beto', nome_exibicao: 'Beto', avatar_url: null, reacao: 'palmas', meu: false }], error: null }))
    expect(await carregarQuemReagiu({ rpc } as never, 'lista', 'l')).toEqual([{ apelido: 'beto', nome: 'Beto', avatarUrl: null, reacao: 'palmas', meu: false }])
    expect(rpc).toHaveBeenCalledWith('lista_reacoes_listar', { p_lista: 'l' })
  })
})
