import { describe, expect, it } from 'vitest'
import {
  candidatosDeLeitura,
  chaveDaEditora,
  editorasComCandidatos,
  editorasDasTags,
  filtrarPorEditora,
  fitaDaRoleta,
  PARADA_DA_ROLETA,
  quadrosDoSorteio,
  sortearCandidato,
  TAMANHO_DA_ROLETA,
  type ItemParaSorteio,
} from '@/lib/sorteio-leitura'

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

describe('editorasDasTags', () => {
  const editora = (nome: string) => ({ nome, tipo: 'editora' })

  it('só tags do tipo editora, com o nome canônico e sem repetir', () => {
    const tags = [editora('Panini Comics'), { nome: 'Batman', tipo: 'personagem' }, editora('panini'), null, editora('  ')]
    expect(editorasDasTags(tags)).toEqual(['Panini'])
  })

  it('editora sem apelido conhecido fica como foi escrita; item e série podem somar duas', () => {
    expect(editorasDasTags([editora(' Dark Horse '), editora('Editora JBC')])).toEqual(['Dark Horse', 'JBC'])
  })
})

describe('filtro por editora', () => {
  const candidatos = [
    { chave: 'a', editoras: ['Panini'] },
    { chave: 'b', editoras: ['JBC'] },
    { chave: 'c', editoras: [] },
    { chave: 'd', editoras: ['Panini'] },
  ]
  const chaves = (editora: string | null) => filtrarPorEditora(candidatos, editora).map((c) => c.chave)

  it('"Qualquer editora" mantém todos, inclusive o sem editora', () => {
    expect(chaves(null)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('restringe à editora escolhida; o item sem editora fica de fora', () => {
    expect(chaves(chaveDaEditora('Panini'))).toEqual(['a', 'd'])
    expect(chaves(chaveDaEditora('JBC'))).toEqual(['b'])
  })

  it('casa apelidos e grafias diferentes', () => {
    expect(chaves(chaveDaEditora('Editora Panini'))).toEqual(['a', 'd'])
    expect(chaveDaEditora('DARK HORSE')).toBe(chaveDaEditora('Dark Horse'))
  })

  it('editora sem candidato e lista vazia: nada a sortear', () => {
    expect(chaves(chaveDaEditora('Devir'))).toEqual([])
    expect(filtrarPorEditora([], chaveDaEditora('Panini'))).toEqual([])
    expect(sortearCandidato(filtrarPorEditora(candidatos, 'devir'))).toBeNull()
  })

  it('só oferece editoras com candidato, em ordem alfabética e com a contagem', () => {
    expect(editorasComCandidatos(candidatos)).toEqual([
      { chave: 'jbc', nome: 'JBC', total: 1 },
      { chave: 'panini', nome: 'Panini', total: 2 },
    ])
    expect(editorasComCandidatos([])).toEqual([])
    expect(editorasComCandidatos([{ editoras: [] }])).toEqual([])
  })

  it('o nome exibido não depende da ordem de chegada', () => {
    const um = { editoras: ['dark horse'] }
    const outro = { editoras: ['Dark Horse'] }
    expect(editorasComCandidatos([um, outro])).toEqual(editorasComCandidatos([outro, um]))
  })

  it('o próximo volume é de outra editora: a série não pula para o seguinte', () => {
    const itens = [
      { ...volume(1, { estado: 'lido' }), editoras: ['Panini'] },
      { ...volume(2), editoras: ['JBC'] },
      { ...volume(3), editoras: ['Panini'] },
    ]
    const sugestoes = candidatosDeLeitura(itens, new Set()).map((c) => ({ id: c.item.id, editoras: c.item.editoras }))
    expect(filtrarPorEditora(sugestoes, chaveDaEditora('Panini'))).toEqual([])
    expect(filtrarPorEditora(sugestoes, chaveDaEditora('JBC')).map((s) => s.id)).toEqual(['v2'])
    expect(editorasComCandidatos(sugestoes).map((o) => o.nome)).toEqual(['JBC'])
  })
})

describe('fitaDaRoleta', () => {
  const candidatos = [{ chave: 'a' }, { chave: 'b' }, { chave: 'c' }]

  it.each([2, 3])('com %i candidatos: para no sorteado e não repete capa lado a lado', (quantos) => {
    const lista = candidatos.slice(0, quantos)
    for (const x of [0, 0.5, 0.999]) {
      const fita = fitaDaRoleta(lista, lista[1], () => x)
      expect(fita).toHaveLength(TAMANHO_DA_ROLETA)
      expect(fita[PARADA_DA_ROLETA]).toBe(lista[1])
      fita.forEach((q, i) => expect(q.chave).not.toBe(fita[i - 1]?.chave))
    }
  })

  it('com um candidato só, repete ele', () => {
    expect(fitaDaRoleta([candidatos[0]], candidatos[0])).toEqual(new Array(TAMANHO_DA_ROLETA).fill(candidatos[0]))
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
