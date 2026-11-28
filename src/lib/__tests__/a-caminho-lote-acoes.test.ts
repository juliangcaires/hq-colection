import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * As ações de lote de verdade ("A caminho" e "Adquirir") com o banco de mentira: o que cada uma grava em quem.
 * A RLS e o gatilho da reserva de presente estão no teste PGlite da 0038 (migrations-sql.test.ts).
 */

const EU = '11111111-1111-4111-8111-111111111111'
const OUTRO = '22222222-2222-4222-8222-222222222222'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

type Linha = Record<string, unknown>
let itens: Linha[]

/** Query builder mínimo (update + filtros) sobre a tabela `itens` em memória. */
function bancoFalso() {
  return {
    auth: { getUser: async () => ({ data: { user: { id: EU } } }) },
    from() {
      let patch: Linha = {}
      const filtros: ((r: Linha) => boolean)[] = []
      const b = {
        update(p: Linha) { patch = p; return b },
        select() { return b },
        eq(c: string, v: unknown) { filtros.push((r) => r[c] === v); return b },
        in(c: string, vs: unknown[]) { filtros.push((r) => vs.includes(r[c])); return b },
        is(c: string, v: unknown) { filtros.push((r) => (r[c] ?? null) === v); return b },
        not(c: string, op: string, v: unknown) {
          if (op !== 'is') throw new Error('op não suportada')
          filtros.push((r) => (r[c] ?? null) !== v)
          return b
        },
        then(ok: (v: unknown) => void) {
          const achadas = itens.filter((r) => filtros.every((f) => f(r)))
          achadas.forEach((r) => Object.assign(r, patch))
          ok({ data: achadas.map((r) => ({ id: r.id })), error: null })
        },
      }
      return b
    },
  }
}

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => bancoFalso() }))

let acoes: typeof import('@/app/(app)/itens/actions')
beforeAll(async () => {
  acoes = await import('@/app/(app)/itens/actions')
}, 60_000)

const item = (n: number, extra: Linha = {}): Linha => ({
  id: id(n), user_id: EU, estado: 'desejo', pedido_em: null, previsao_chegada: null, loja: null, preco: null, data_aquisicao: null, compra_id: null, ...extra,
})
const achar = (n: number) => itens.find((i) => i.id === id(n))!

beforeEach(() => {
  itens = [
    item(1, { loja: 'Amazon', preco: 39.9 }), // desejo com loja/preço (anotados no desejo)
    item(2), // desejo sem nada
    item(3, { estado: 'comprado', loja: 'Panini' }), // não é desejo
    item(4, { user_id: OUTRO }), // de outro usuário
    item(5, { pedido_em: '2026-11-01', previsao_chegada: '2026-11-30', loja: 'Comix', preco: 25 }), // já a caminho
  ]
})

describe('marcarACaminhoEmLote', () => {
  it('marca só os desejos do usuário e diz quantos; ignora comprado e item de outro', async () => {
    const r = await acoes.marcarACaminhoEmLote([1, 2, 3, 4].map(id), { pedido_em: '2026-11-27', previsao_chegada: '2026-12-10' })
    expect(r).toEqual({ ok: true, data: 2 })
    expect(achar(1)).toMatchObject({ estado: 'desejo', pedido_em: '2026-11-27', previsao_chegada: '2026-12-10' })
    expect(achar(2)).toMatchObject({ pedido_em: '2026-11-27', previsao_chegada: '2026-12-10' })
    expect(achar(3)).toMatchObject({ estado: 'comprado', pedido_em: null, loja: 'Panini' })
    expect(achar(4)).toMatchObject({ pedido_em: null })
  })

  it('loja e preço vazios não apagam o que o item já tem; preenchidos valem para todos', async () => {
    await acoes.marcarACaminhoEmLote([id(1)], { pedido_em: '2026-11-27', loja: '', preco: null })
    expect(achar(1)).toMatchObject({ loja: 'Amazon', preco: 39.9 })
    await acoes.marcarACaminhoEmLote([id(1), id(2)], { pedido_em: '2026-11-27', loja: 'Amazon BR', preco: 30 })
    expect(achar(1)).toMatchObject({ loja: 'Amazon BR', preco: 30 })
    expect(achar(2)).toMatchObject({ loja: 'Amazon BR', preco: 30 })
  })

  it('item já a caminho: atualiza pedido e previsão, mantém loja e preço se vierem vazios', async () => {
    const r = await acoes.marcarACaminhoEmLote([id(5)], { pedido_em: '2026-11-20', previsao_chegada: '2026-12-20' })
    expect(r).toEqual({ ok: true, data: 1 })
    expect(achar(5)).toMatchObject({ estado: 'desejo', pedido_em: '2026-11-20', previsao_chegada: '2026-12-20', loja: 'Comix', preco: 25 })
  })

  it('recusa previsão antes do pedido, sem gravar nada', async () => {
    const r = await acoes.marcarACaminhoEmLote([id(2)], { pedido_em: '2026-11-27', previsao_chegada: '2026-11-20' })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toMatch(/previsão de chegada não pode ser antes do pedido/)
    expect(achar(2).pedido_em).toBeNull()
  })

  it('nenhum desejo na seleção: erro de negócio', async () => {
    const r = await acoes.marcarACaminhoEmLote([id(3), id(4)], { pedido_em: '2026-11-27' })
    expect(r).toEqual({ ok: false, erro: 'Nenhum dos itens selecionados está na lista de desejos.' })
  })
})

describe('marcarACaminhoEmLote: mesma compra (0039)', () => {
  it('liga todos os itens marcados num compra_id novo; o que já estava a caminho passa para a compra nova', async () => {
    achar(5).compra_id = 'compra-antiga'
    await acoes.marcarACaminhoEmLote([1, 2, 5].map(id), { pedido_em: '2026-11-27' })
    const compra = achar(1).compra_id
    expect(compra).toMatch(/^[0-9a-f-]{36}$/)
    expect(achar(2).compra_id).toBe(compra)
    expect(achar(5).compra_id).toBe(compra)
    // outra compra gera outro id
    await acoes.marcarACaminhoEmLote([1, 2].map(id), { pedido_em: '2026-11-27' })
    expect(achar(1).compra_id).not.toBe(compra)
    expect(achar(1).compra_id).toBe(achar(2).compra_id)
  })

  it('um item só não forma compra (e sai da que estava)', async () => {
    achar(5).compra_id = 'compra-antiga'
    await acoes.marcarACaminhoEmLote([id(5)], { pedido_em: '2026-11-27' })
    expect(achar(5).compra_id).toBeNull()
  })
})

describe('marcarACaminhoPorItem: cada um com sua data (0039)', () => {
  it('grava pedido, previsão, loja e preço de cada item; só desejos do usuário; sem compra', async () => {
    achar(5).compra_id = 'compra-antiga'
    const r = await acoes.marcarACaminhoPorItem([
      { itemId: id(1), pedido_em: '2026-11-20', previsao_chegada: '2026-12-01' },
      { itemId: id(2), pedido_em: '2026-11-25', loja: 'Panini', preco: 19.9 },
      { itemId: id(3), pedido_em: '2026-11-25' },
      { itemId: id(4), pedido_em: '2026-11-25' },
      { itemId: id(5), pedido_em: '2026-11-26', previsao_chegada: '2026-12-24', loja: '' },
    ])
    expect(r).toEqual({ ok: true, data: 3 })
    // loja/preço vazios mantêm o que o item já tem
    expect(achar(1)).toMatchObject({ estado: 'desejo', pedido_em: '2026-11-20', previsao_chegada: '2026-12-01', loja: 'Amazon', preco: 39.9, compra_id: null })
    expect(achar(2)).toMatchObject({ pedido_em: '2026-11-25', previsao_chegada: null, loja: 'Panini', preco: 19.9, compra_id: null })
    expect(achar(5)).toMatchObject({ pedido_em: '2026-11-26', previsao_chegada: '2026-12-24', loja: 'Comix', preco: 25, compra_id: null })
    expect(achar(3)).toMatchObject({ estado: 'comprado', pedido_em: null })
    expect(achar(4)).toMatchObject({ pedido_em: null })
  })

  it('previsão antes do pedido em um item recusa a lista inteira, sem gravar nada', async () => {
    const r = await acoes.marcarACaminhoPorItem([
      { itemId: id(1), pedido_em: '2026-11-20' },
      { itemId: id(2), pedido_em: '2026-11-27', previsao_chegada: '2026-11-20' },
    ])
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.erro).toMatch(/previsão de chegada não pode ser antes do pedido/)
    expect(achar(1).pedido_em).toBeNull()
    expect(achar(2).pedido_em).toBeNull()
  })

  it('nenhum desejo na lista: erro de negócio', async () => {
    const r = await acoes.marcarACaminhoPorItem([{ itemId: id(3), pedido_em: '2026-11-27' }])
    expect(r).toEqual({ ok: false, erro: 'Nenhum dos itens selecionados está na lista de desejos.' })
  })
})

describe('marcarChegou numa compra (0039)', () => {
  it('"Chegou (N)": todos viram comprados com a data de hoje, loja/preço e compra_id mantidos', async () => {
    await acoes.marcarACaminhoEmLote([id(1), id(5)], { pedido_em: '2026-11-27' })
    const compra = achar(1).compra_id
    const r = await acoes.marcarChegou([id(1), id(5)])
    expect(r).toEqual({ ok: true, data: 2 })
    for (const n of [1, 5]) expect(achar(n)).toMatchObject({ estado: 'comprado', compra_id: compra, pedido_em: '2026-11-27' })
    expect(achar(1).data_aquisicao).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(achar(1)).toMatchObject({ loja: 'Amazon', preco: 39.9 })
    expect(achar(5)).toMatchObject({ loja: 'Comix', preco: 25 })
  })
})

describe('marcarAdquiriEmLote com item a caminho', () => {
  it('diálogo vazio: o a caminho mantém loja e preço; o desejo comum fica como sempre (sem valor)', async () => {
    const r = await acoes.marcarAdquiriEmLote([id(1), id(5)], { preco: null, loja: null, data_aquisicao: '2026-11-27' })
    expect(r).toEqual({ ok: true, data: 2 })
    expect(achar(5)).toMatchObject({ estado: 'comprado', data_aquisicao: '2026-11-27', loja: 'Comix', preco: 25, pedido_em: '2026-11-01' })
    expect(achar(1)).toMatchObject({ estado: 'comprado', data_aquisicao: '2026-11-27', loja: null, preco: null })
  })

  it('diálogo preenchido: sobrescreve também no a caminho', async () => {
    await acoes.marcarAdquiriEmLote([id(5)], { preco: 30, loja: 'Amazon', data_aquisicao: '2026-11-27' })
    expect(achar(5)).toMatchObject({ estado: 'comprado', loja: 'Amazon', preco: 30 })
  })
})

describe('Adquirir com a escolha "Já chegou" / "Comprei, ainda não chegou" (plano + ações reais)', () => {
  // O mesmo caminho do diálogo: planoDoEnvio monta, enviarPlano chama a ação.
  async function adquirir(p: Parameters<typeof import('@/lib/aquisicao').planoDoEnvio>[0]) {
    const { planoDoEnvio, enviarPlano } = await import('@/lib/aquisicao')
    const plano = planoDoEnvio(p)
    if ('erro' in plano) throw new Error(plano.erro)
    return enviarPlano(plano, acoes)
  }
  const campos = { pedido: '2026-11-27', previsao: '', loja: '', preco: '' }

  it('"Já chegou": vira comprado com loja, preço e data, como sempre', async () => {
    const n = await adquirir({ chegada: 'chegou', modo: 'mesma', itens: [{ id: id(2), titulo: 'B' }], comum: { ...campos, loja: 'Amazon', preco: '10', data: '2026-11-20' } })
    expect(n).toBe(1)
    expect(achar(2)).toMatchObject({ estado: 'comprado', loja: 'Amazon', preco: 10, data_aquisicao: '2026-11-20', pedido_em: null })
  })

  it('"Ainda não chegou", um item: continua desejo, a caminho com pedido, previsão, loja e preço, sem compra', async () => {
    const n = await adquirir({
      chegada: 'a-caminho',
      modo: 'mesma',
      itens: [{ id: id(2), titulo: 'B' }],
      comum: { pedido: '2026-11-27', previsao: '2026-12-10', loja: 'Amazon', preco: '39,90', data: '2026-11-27' },
    })
    expect(n).toBe(1)
    expect(achar(2)).toMatchObject({
      estado: 'desejo', pedido_em: '2026-11-27', previsao_chegada: '2026-12-10', loja: 'Amazon', preco: 39.9, data_aquisicao: null, compra_id: null,
    })
  })

  it('"Ainda não chegou" em lote, "Mesma compra": todos com o mesmo compra_id (agrupados, "Chegou (N)")', async () => {
    const n = await adquirir({ chegada: 'a-caminho', modo: 'mesma', itens: [1, 2, 3].map((k) => ({ id: id(k), titulo: `${k}` })), comum: campos })
    expect(n).toBe(2) // o 3 é comprado: ignorado
    expect(achar(1).compra_id).toBeTruthy()
    expect(achar(2).compra_id).toBe(achar(1).compra_id)
    expect(achar(1)).toMatchObject({ estado: 'desejo', pedido_em: '2026-11-27', loja: 'Amazon', preco: 39.9 }) // vazio mantém
    expect(achar(3)).toMatchObject({ estado: 'comprado', pedido_em: null })
  })

  it('"Ainda não chegou" em lote, "Cada um com sua data": dados de cada item, sem compra', async () => {
    await adquirir({
      chegada: 'a-caminho',
      modo: 'cada',
      itens: [{ id: id(1), titulo: 'A' }, { id: id(2), titulo: 'B' }],
      comum: campos,
      porItem: {
        [id(1)]: { ...campos, pedido: '2026-11-01', previsao: '2026-11-30' },
        [id(2)]: { ...campos, pedido: '2026-11-20', loja: 'Comix', preco: '25' },
      },
    })
    expect(achar(1)).toMatchObject({ estado: 'desejo', pedido_em: '2026-11-01', previsao_chegada: '2026-11-30', compra_id: null })
    expect(achar(2)).toMatchObject({ estado: 'desejo', pedido_em: '2026-11-20', previsao_chegada: null, loja: 'Comix', preco: 25, compra_id: null })
  })

  it('previsão antes do pedido: recusa antes de chamar o servidor, nada muda', async () => {
    await expect(
      adquirir({ chegada: 'a-caminho', modo: 'mesma', itens: [{ id: id(2), titulo: 'B' }], comum: { ...campos, previsao: '2026-11-01' } })
    ).rejects.toThrow('A previsão de chegada não pode ser antes do pedido')
    expect(achar(2)).toMatchObject({ pedido_em: null })
  })

  it('item já a caminho, "Já chegou" com os dados atuais: vira comprado mantendo loja, preço e pedido', async () => {
    await adquirir({ chegada: 'chegou', modo: 'mesma', itens: [{ id: id(5), titulo: 'E' }], comum: { ...campos, loja: 'Comix', preco: '25', data: '2026-11-27' } })
    expect(achar(5)).toMatchObject({ estado: 'comprado', loja: 'Comix', preco: 25, pedido_em: '2026-11-01', previsao_chegada: '2026-11-30' })
  })
})
