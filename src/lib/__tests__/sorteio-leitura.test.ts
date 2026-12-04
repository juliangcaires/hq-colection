import { describe, expect, it } from 'vitest'
import { candidatosDeLeitura, quadrosDoSorteio, sortearCandidato, type ItemParaSorteio } from '@/lib/sorteio-leitura'

function item(id: string, extra: Partial<ItemParaSorteio> = {}): ItemParaSorteio {
  return { id, serie_id: null, numero_volume: null, estado: 'comprado', variante_de: null, created_at: '2026-01-01T00:00:00Z', ...extra }
}

function volume(n: number, extra: Partial<ItemParaSorteio> = {}) {
  return item(`v${n}`, { serie_id: 's', numero_volume: n, ...extra })
}

const ids = (itens: ItemParaSorteio[], emprestados: string[] = []) =>
  candidatosDeLeitura(itens, new Set(emprestados)).map((c) => c.item.id).sort()

describe('candidatosDeLeitura', () => {
  it('tem do 1 ao 5 e leu o 1 e o 2: a série só recomenda o 3', () => {
    const itens = [volume(5), volume(3), volume(1, { estado: 'lido' }), volume(4), volume(2, { estado: 'lido' })]
    expect(candidatosDeLeitura(itens, new Set())).toEqual([{ chave: 's', item: itens[1] }])
  })

  it('compara o número como número, mesmo vindo como texto (10 vem depois do 9)', () => {
    expect(ids([volume(10, { numero_volume: '10' }), volume(9, { numero_volume: '9' })])).toEqual(['v9'])
  })

  it('série toda lida fica de fora', () => {
    expect(ids([volume(1, { estado: 'lido' }), volume(2, { estado: 'lido' })])).toEqual([])
  })

  it('desejo não é candidato, e não segura o próximo volume que a pessoa tem', () => {
    expect(ids([item('a', { estado: 'desejo' }), volume(1, { estado: 'desejo' }), volume(2)])).toEqual(['v2'])
  })

  it('volume único emprestado fica de fora', () => {
    expect(ids([item('a'), item('b')], ['a'])).toEqual(['b'])
  })

  it('próximo da série emprestado: a série espera, sem pular para o seguinte', () => {
    expect(ids([volume(1, { estado: 'lido' }), volume(2), volume(3)], ['v2'])).toEqual([])
  })

  it('volume mais à frente emprestado não atrapalha', () => {
    expect(ids([volume(2), volume(3)], ['v3'])).toEqual(['v2'])
  })

  it('com dois exemplares do próximo número, o que está em casa serve', () => {
    expect(ids([volume(2), volume(2, { id: 'outro' }), volume(3)], ['v2'])).toEqual(['outro'])
  })

  it('variante não é candidata separada (com ou sem série)', () => {
    expect(ids([item('a'), item('b', { variante_de: 'a' }), volume(1), volume(1, { id: 'var', variante_de: 'v1' })])).toEqual(['a', 'v1'])
  })

  it('número já lido em outro cadastro não volta', () => {
    expect(ids([volume(1, { estado: 'lido' }), volume(1, { id: 'repetido' }), volume(2)])).toEqual(['v2'])
  })

  it('cada volume único não lido vale um candidato; o lido não', () => {
    expect(ids([item('a'), item('b'), item('c', { estado: 'lido' })])).toEqual(['a', 'b'])
  })

  it('cada série vale um candidato', () => {
    expect(ids([volume(1), volume(2), item('x1', { serie_id: 't', numero_volume: 7 }), item('x2', { serie_id: 't', numero_volume: 8 })])).toEqual(['v1', 'x1'])
  })

  it('série sem número: o mais antigo na coleção, em qualquer ordem de chegada', () => {
    const novo = item('a', { serie_id: 's', created_at: '2026-03-01T00:00:00Z' })
    const antigo = item('b', { serie_id: 's', created_at: '2026-02-01T00:00:00Z' })
    expect(ids([novo, antigo])).toEqual(['b'])
    expect(ids([antigo, novo])).toEqual(['b'])
  })

  it('numerados vêm antes dos sem número, ainda que estes sejam mais antigos', () => {
    expect(ids([item('especial', { serie_id: 's', created_at: '2020-01-01T00:00:00Z' }), volume(4)])).toEqual(['v4'])
  })

  it('volume sem número lido não marca os outros sem número como lidos', () => {
    expect(ids([item('a', { serie_id: 's', estado: 'lido' }), item('b', { serie_id: 's' })])).toEqual(['b'])
  })

  it('lista vazia', () => {
    expect(ids([])).toEqual([])
  })
})

describe('sortearCandidato', () => {
  const candidatos = [{ chave: 'a' }, { chave: 'b' }, { chave: 'c' }]

  it('sem candidatos devolve null', () => {
    expect(sortearCandidato([])).toBeNull()
  })

  it('usa o número aleatório para alcançar do primeiro ao último', () => {
    expect(sortearCandidato(candidatos, null, () => 0)).toEqual({ chave: 'a' })
    expect(sortearCandidato(candidatos, null, () => 0.999)).toEqual({ chave: 'c' })
  })

  it('não repete o recém-sorteado quando há outro', () => {
    for (const x of [0, 0.5, 0.999]) expect(sortearCandidato(candidatos, 'b', () => x)?.chave).not.toBe('b')
  })

  it('com um só candidato, ele volta', () => {
    expect(sortearCandidato([{ chave: 'a' }], 'a')).toEqual({ chave: 'a' })
  })
})

describe('quadrosDoSorteio', () => {
  const candidatos = [{ chave: 'a' }, { chave: 'b' }, { chave: 'c' }]

  it('não repete capa em batidas seguidas nem para no sorteado antes da hora', () => {
    for (const x of [0, 0.5, 0.999]) {
      const quadros = quadrosDoSorteio(candidatos, candidatos[0], 8, () => x)
      expect(quadros).toHaveLength(8)
      quadros.forEach((q, i) => expect(q.chave).not.toBe(quadros[i - 1]?.chave))
      expect(quadros[7].chave).not.toBe('a')
    }
  })

  it('com um candidato só, repete ele', () => {
    expect(quadrosDoSorteio([candidatos[0]], candidatos[0], 3)).toEqual([candidatos[0], candidatos[0], candidatos[0]])
  })
})
