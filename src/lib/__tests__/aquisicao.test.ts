import { describe, expect, it } from 'vitest'
import { envioACaminho, planoDoEnvio, problemaACaminho, textoDoACaminho, type DadosACaminho } from '@/lib/aquisicao'

/** Escolha do diálogo "Adquirir" ("Já chegou" / "Comprei, ainda não chegou") e regras do "a caminho", sem React. */

const A = '00000000-0000-4000-8000-000000000001'
const B = '00000000-0000-4000-8000-000000000002'
const volumes = [
  { id: A, titulo: 'Flash (Absolute) #5' },
  { id: B, titulo: 'Flash (Absolute) #6' },
]
const campos = (extra: Partial<DadosACaminho> = {}): DadosACaminho => ({ pedido: '2026-11-27', previsao: '', loja: '', preco: '', ...extra })

describe('planoDoEnvio: "Já chegou"', () => {
  it('é o Adquirir de sempre: preço (pt-BR), loja e data para todos os itens', () => {
    expect(
      planoDoEnvio({ chegada: 'chegou', modo: 'mesma', itens: volumes, comum: { ...campos({ loja: 'Amazon', preco: '39,90' }), data: '2026-11-20' } })
    ).toEqual({ acao: 'adquirir', itemIds: [A, B], dados: { preco: 39.9, loja: 'Amazon', data_aquisicao: '2026-11-20' } })
  })

  it('campos vazios viram null (sem valor), como antes; ignora o modo "cada um" e os cartões', () => {
    expect(
      planoDoEnvio({ chegada: 'chegou', modo: 'cada', itens: volumes, comum: { ...campos(), data: '' }, porItem: { [A]: campos({ loja: 'X' }) } })
    ).toEqual({ acao: 'adquirir', itemIds: [A, B], dados: { preco: null, loja: null, data_aquisicao: null } })
  })

  it('preço inválido recusa', () => {
    expect(planoDoEnvio({ chegada: 'chegou', modo: 'mesma', itens: volumes, comum: campos({ preco: '1,2,3' }) })).toEqual({ erro: 'Preço inválido' })
  })
})

describe('planoDoEnvio: "Comprei, ainda não chegou"', () => {
  it('um item: a caminho com pedido, previsão, loja e preço (os mesmos loja/preço digitados no "Já chegou")', () => {
    const comum = { ...campos({ previsao: '2026-12-10', loja: 'Amazon', preco: '39,90' }), data: '2026-11-27' }
    expect(planoDoEnvio({ chegada: 'a-caminho', modo: 'mesma', itens: [volumes[0]], comum })).toEqual({
      acao: 'a-caminho-lote',
      itemIds: [A],
      dados: { pedido_em: '2026-11-27', previsao_chegada: '2026-12-10', loja: 'Amazon', preco: 39.9 },
    })
  })

  it('um item com o modo "cada" esquecido de um lote anterior continua um envio só', () => {
    expect(planoDoEnvio({ chegada: 'a-caminho', modo: 'cada', itens: [volumes[0]], comum: campos() })).toMatchObject({ acao: 'a-caminho-lote' })
  })

  it('lote "Mesma compra": um pedido para todos', () => {
    expect(planoDoEnvio({ chegada: 'a-caminho', modo: 'mesma', itens: volumes, comum: campos() })).toEqual({
      acao: 'a-caminho-lote',
      itemIds: [A, B],
      dados: { pedido_em: '2026-11-27', previsao_chegada: null, loja: null, preco: null },
    })
  })

  it('lote "Cada um com sua data": um envio por item; quem não tem cartão usa os campos comuns', () => {
    const plano = planoDoEnvio({
      chegada: 'a-caminho',
      modo: 'cada',
      itens: volumes,
      comum: campos({ loja: 'Comix' }),
      porItem: { [A]: campos({ pedido: '2026-11-01', previsao: '2026-11-30', preco: '25' }) },
    })
    expect(plano).toEqual({
      acao: 'a-caminho-por-item',
      lista: [
        { itemId: A, pedido_em: '2026-11-01', previsao_chegada: '2026-11-30', loja: null, preco: 25 },
        { itemId: B, pedido_em: '2026-11-27', previsao_chegada: null, loja: 'Comix', preco: null },
      ],
    })
  })

  it('previsão antes do pedido recusa (no "cada um", dizendo qual volume)', () => {
    expect(planoDoEnvio({ chegada: 'a-caminho', modo: 'mesma', itens: volumes, comum: campos({ previsao: '2026-11-01' }) })).toEqual({
      erro: 'A previsão de chegada não pode ser antes do pedido',
    })
    expect(
      planoDoEnvio({ chegada: 'a-caminho', modo: 'cada', itens: volumes, comum: campos(), porItem: { [B]: campos({ previsao: '2026-11-26' }) } })
    ).toEqual({ erro: 'A previsão de chegada não pode ser antes do pedido em "Flash (Absolute) #6"' })
  })

  it('sem data do pedido ou com preço inválido recusa', () => {
    expect(problemaACaminho(campos({ pedido: '' }))).toBe('Informe a data do pedido')
    expect(problemaACaminho(campos({ preco: 'abc' }), 'X')).toBe('Preço inválido em "X"')
    expect(problemaACaminho(campos({ previsao: '2026-11-27' }))).toBeNull()
  })
})

describe('textos', () => {
  it('envioACaminho converte vazio em null', () => {
    expect(envioACaminho(campos())).toEqual({ pedido_em: '2026-11-27', previsao_chegada: null, loja: null, preco: null })
  })

  it('aviso diz quantos foram e quantos não eram desejo', () => {
    expect(textoDoACaminho(1, 1)).toBe('1 item marcado como a caminho')
    expect(textoDoACaminho(3, 2)).toBe('2 itens marcados como a caminho (1 não era desejo)')
  })
})
