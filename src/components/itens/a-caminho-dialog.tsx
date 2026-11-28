'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { marcarACaminhoEmLote, marcarACaminhoPorItem } from '@/app/(app)/itens/actions'
import { desembrulhar } from '@/lib/resultado'
import { numeroInvalido, parseNumeroPtBr } from '@/lib/numeros'
import { hojeIso } from '@/lib/datas'
import { cn } from '@/lib/utils'

/** Volume do diálogo: o que o cartão do modo "cada um" mostra. */
export type VolumeACaminho = { id: string; titulo: string; capaUrl?: string | null }

type Dados = { pedido: string; previsao: string; loja: string; preco: string }
type Modo = 'mesma' | 'cada'

/**
 * "A caminho" em lote (0038/0039): comprei, ainda não chegou. Dois modos (com mais de um item):
 *  - "Mesma compra" (padrão): um só pedido, previsão, loja e preço para todos; o servidor liga os itens numa compra, que
 *    aparece agrupada em Desejos com "Chegou (N)".
 *  - "Cada um com sua data": um cartão por volume, com pedido, previsão, loja e preço próprios.
 * Loja e preço vazios mantêm o que cada item já tem. O corpo rola por dentro; o botão de confirmar fica sempre à vista.
 */
export function ACaminhoDialog({
  itens,
  open,
  onOpenChange,
  onDone,
}: {
  /** Desejos selecionados (o servidor ignora o que não for desejo). */
  itens: VolumeACaminho[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const [modo, setModo] = useState<Modo>('mesma')
  const [comum, setComum] = useState<Dados>(() => ({ pedido: hojeIso(), previsao: '', loja: '', preco: '' }))
  const [porItem, setPorItem] = useState<Record<string, Dados>>({})
  const [isPending, startTransition] = useTransition()

  const n = itens.length
  const lote = n > 1
  const cadaUm = lote && modo === 'cada'
  const dadosDe = (id: string): Dados => porItem[id] ?? comum

  function mudarModo(m: Modo) {
    // Ao abrir os cartões, cada volume começa com o que já estava preenchido para todos.
    if (m === 'cada') setPorItem((prev) => Object.fromEntries(itens.map((i) => [i.id, prev[i.id] ?? comum])))
    setModo(m)
  }

  function mudarItem(id: string, campo: keyof Dados, valor: string) {
    setPorItem((prev) => ({ ...prev, [id]: { ...(prev[id] ?? comum), [campo]: valor } }))
  }

  /** Mensagem do primeiro problema dos dados (com o título do volume no modo "cada um"), ou null. */
  function problema(d: Dados, titulo?: string): string | null {
    const de = titulo ? ` em "${titulo}"` : ''
    if (!d.pedido) return `Informe a data do pedido${de}`
    if (d.previsao && d.previsao < d.pedido) return `A previsão de chegada não pode ser antes do pedido${de}`
    if (numeroInvalido(d.preco)) return `Preço inválido${de}`
    return null
  }

  const paraEnvio = (d: Dados) => ({
    pedido_em: d.pedido,
    previsao_chegada: d.previsao || null,
    loja: d.loja || null,
    preco: parseNumeroPtBr(d.preco),
  })

  function handleConfirm() {
    const erro = cadaUm
      ? itens.map((i) => problema(dadosDe(i.id), i.titulo)).find(Boolean)
      : problema(comum)
    if (erro) {
      toast.error(erro)
      return
    }
    startTransition(async () => {
      try {
        const marcados = desembrulhar(
          cadaUm
            ? await marcarACaminhoPorItem(itens.map((i) => ({ itemId: i.id, ...paraEnvio(dadosDe(i.id)) })))
            : await marcarACaminhoEmLote(
                itens.map((i) => i.id),
                paraEnvio(comum)
              )
        )
        const ignorados = n - marcados
        toast.success(
          `${marcados} ${marcados === 1 ? 'item marcado' : 'itens marcados'} como a caminho` +
            (ignorados > 0 ? ` (${ignorados} não ${ignorados === 1 ? 'era desejo' : 'eram desejos'})` : '')
        )
        onOpenChange(false)
        onDone?.()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Erro ao marcar como a caminho')
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('flex flex-col gap-0 overflow-hidden p-0', cadaUm ? 'sm:max-w-lg' : 'sm:max-w-sm')}>
        <DialogHeader className="px-4 pt-4 pb-3 pr-12">
          <DialogTitle>{lote ? `A caminho: ${n} itens` : 'A caminho'}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-4">
          <p className="text-sm text-muted-foreground">
            Já comprei, mas ainda não chegou. {lote ? 'Os itens saem' : 'O item sai'} da lista de desejos e{' '}
            {lote ? 'vão' : 'vai'} para &quot;A caminho&quot;.
          </p>
          {lote && (
            <div role="radiogroup" aria-label="Foi a mesma compra?" className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-2 p-1">
              {(
                [
                  ['mesma', 'Mesma compra'],
                  ['cada', 'Cada um com sua data'],
                ] as const
              ).map(([valor, rotulo]) => (
                <button
                  key={valor}
                  type="button"
                  role="radio"
                  aria-checked={modo === valor}
                  onClick={() => mudarModo(valor)}
                  className={cn(
                    'min-h-10 rounded-lg px-2 text-sm font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    modo === valor ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {rotulo}
                </button>
              ))}
            </div>
          )}

          {cadaUm ? (
            <ul className="flex flex-col gap-2.5">
              {itens.map((item) => (
                <li key={item.id}>
                  <CartaoDoVolume item={item} dados={dadosDe(item.id)} onChange={(campo, v) => mudarItem(item.id, campo, v)} />
                </li>
              ))}
            </ul>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="a-caminho-pedido">Data do pedido</Label>
                <Input id="a-caminho-pedido" type="date" value={comum.pedido} onChange={(e) => setComum({ ...comum, pedido: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="a-caminho-previsao">Previsão de chegada (opcional)</Label>
                <Input
                  id="a-caminho-previsao"
                  type="date"
                  value={comum.previsao}
                  min={comum.pedido || undefined}
                  onChange={(e) => setComum({ ...comum, previsao: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="a-caminho-loja">Loja (opcional)</Label>
                <Input id="a-caminho-loja" value={comum.loja} onChange={(e) => setComum({ ...comum, loja: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="a-caminho-preco">Preço (opcional)</Label>
                <Input
                  id="a-caminho-preco"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={comum.preco}
                  onChange={(e) => setComum({ ...comum, preco: e.target.value })}
                  placeholder="0,00"
                />
                {lote && <p className="text-xs text-muted-foreground">Preço de cada item — o mesmo valor vai para os {n}.</p>}
              </div>
            </>
          )}
          {lote && <p className="text-xs text-muted-foreground">Loja e preço em branco mantêm o que cada item já tem.</p>}
        </div>
        <div className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button className="h-11 w-full" onClick={handleConfirm} disabled={isPending || n === 0}>
            {isPending ? 'Salvando...' : lote ? `Confirmar ${n} a caminho` : 'Confirmar a caminho'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Cartão de um volume no modo "cada um": capa pequena, título e os quatro campos em duas colunas. */
function CartaoDoVolume({
  item,
  dados,
  onChange,
}: {
  item: VolumeACaminho
  dados: Dados
  onChange: (campo: keyof Dados, valor: string) => void
}) {
  const id = (campo: string) => `a-caminho-${item.id}-${campo}`
  const campo = 'h-10 rounded-lg px-2.5'
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-2.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="relative aspect-[2/3] w-9 shrink-0 overflow-hidden rounded border-2 border-dashed border-link bg-surface-2">
          {item.capaUrl && <Image unoptimized src={item.capaUrl} alt="" fill sizes="36px" className="object-cover" />}
        </div>
        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{item.titulo}</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={id('pedido')} className="text-xs text-muted-foreground">Pedido</Label>
          <Input id={id('pedido')} className={campo} type="date" value={dados.pedido} onChange={(e) => onChange('pedido', e.target.value)} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={id('previsao')} className="text-xs text-muted-foreground">Previsão</Label>
          <Input
            id={id('previsao')}
            className={campo}
            type="date"
            value={dados.previsao}
            min={dados.pedido || undefined}
            onChange={(e) => onChange('previsao', e.target.value)}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={id('loja')} className="text-xs text-muted-foreground">Loja</Label>
          <Input id={id('loja')} className={campo} value={dados.loja} onChange={(e) => onChange('loja', e.target.value)} />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor={id('preco')} className="text-xs text-muted-foreground">Preço</Label>
          <Input
            id={id('preco')}
            className={campo}
            type="number"
            inputMode="decimal"
            step="0.01"
            placeholder="0,00"
            value={dados.preco}
            onChange={(e) => onChange('preco', e.target.value)}
          />
        </div>
      </div>
    </div>
  )
}
