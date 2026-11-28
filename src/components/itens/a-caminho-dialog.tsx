'use client'

import { useState, useTransition } from 'react'
import Image from 'next/image'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { marcarAdquiriEmLote, marcarACaminhoEmLote, marcarACaminhoPorItem } from '@/app/(app)/itens/actions'
import { enviarPlano, planoDoEnvio, textoDoACaminho, type DadosACaminho, type ModoDaCompra } from '@/lib/aquisicao'
import { hojeIso } from '@/lib/datas'
import { cn } from '@/lib/utils'

/** Volume do diálogo: o que o cartão do modo "cada um" mostra. */
export type VolumeACaminho = { id: string; titulo: string; capaUrl?: string | null }

/** As ações reais, para `enviarPlano` (o diálogo "Adquirir" usa as três). */
export const ACOES_DE_COMPRA = { marcarAdquiriEmLote, marcarACaminhoEmLote, marcarACaminhoPorItem }

/**
 * Estado dos campos "a caminho" (pedido, previsão, loja, preço), do modo "Mesma compra" / "Cada um com sua data" e
 * dos cartões por volume. Usado pelo diálogo "A caminho" e pela opção "Comprei, ainda não chegou" do "Adquirir".
 */
export function useCompraACaminho(itens: VolumeACaminho[], inicial?: Partial<DadosACaminho>) {
  const vazio = (): DadosACaminho => ({
    pedido: inicial?.pedido || hojeIso(),
    previsao: inicial?.previsao ?? '',
    loja: inicial?.loja ?? '',
    preco: inicial?.preco ?? '',
  })
  const [modo, setModo] = useState<ModoDaCompra>('mesma')
  const [comum, setComum] = useState<DadosACaminho>(vazio)
  const [porItem, setPorItem] = useState<Record<string, DadosACaminho>>({})

  const lote = itens.length > 1
  return {
    modo,
    comum,
    porItem,
    lote,
    cadaUm: lote && modo === 'cada',
    dadosDe: (id: string): DadosACaminho => porItem[id] ?? comum,
    mudarComum: (campo: keyof DadosACaminho, valor: string) => setComum((c) => ({ ...c, [campo]: valor })),
    mudarModo(m: ModoDaCompra) {
      // Ao abrir os cartões, cada volume começa com o que já estava preenchido para todos.
      if (m === 'cada') setPorItem((prev) => Object.fromEntries(itens.map((i) => [i.id, prev[i.id] ?? comum])))
      setModo(m)
    },
    mudarItem: (id: string, campo: keyof DadosACaminho, valor: string) =>
      setPorItem((prev) => ({ ...prev, [id]: { ...(prev[id] ?? comum), [campo]: valor } })),
    /** Volta ao começo (pedido hoje, ou os dados atuais do item), modo "Mesma compra". */
    reiniciar() {
      setComum(vazio())
      setPorItem({})
      setModo('mesma')
    },
  }
}

export type CompraACaminho = ReturnType<typeof useCompraACaminho>

/** Botões lado a lado com cara de abas, mas semântica de rádio (uma escolha). */
export function EscolhaSegmentada<T extends string>({
  rotulo,
  opcoes,
  valor,
  onChange,
}: {
  rotulo: string
  opcoes: readonly (readonly [T, string])[]
  valor: T
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface-2 p-1">
      {opcoes.map(([v, texto]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={valor === v}
          onClick={() => onChange(v)}
          className={cn(
            'min-h-10 rounded-lg px-2 text-sm leading-tight font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
            valor === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {texto}
        </button>
      ))}
    </div>
  )
}

/**
 * Campos do "a caminho": no lote, a escolha "Mesma compra" / "Cada um com sua data"; depois os campos comuns ou um
 * cartão por volume. `prefixo` separa os ids dos inputs quando mais de um diálogo usa estes campos.
 */
export function CamposACaminho({
  itens,
  compra,
  prefixo = 'a-caminho',
}: {
  itens: VolumeACaminho[]
  compra: CompraACaminho
  prefixo?: string
}) {
  const { comum, lote, cadaUm, mudarComum } = compra
  const n = itens.length
  return (
    <>
      {lote && (
        <EscolhaSegmentada
          rotulo="Foi a mesma compra?"
          opcoes={[
            ['mesma', 'Mesma compra'],
            ['cada', 'Cada um com sua data'],
          ]}
          valor={compra.modo}
          onChange={compra.mudarModo}
        />
      )}

      {cadaUm ? (
        <ul className="flex flex-col gap-2.5">
          {itens.map((item) => (
            <li key={item.id}>
              <CartaoDoVolume
                item={item}
                prefixo={prefixo}
                dados={compra.dadosDe(item.id)}
                onChange={(campo, v) => compra.mudarItem(item.id, campo, v)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefixo}-pedido`}>Data do pedido</Label>
            <Input id={`${prefixo}-pedido`} type="date" value={comum.pedido} onChange={(e) => mudarComum('pedido', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefixo}-previsao`}>Previsão de chegada (opcional)</Label>
            <Input
              id={`${prefixo}-previsao`}
              type="date"
              value={comum.previsao}
              min={comum.pedido || undefined}
              onChange={(e) => mudarComum('previsao', e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefixo}-loja`}>Loja (opcional)</Label>
            <Input id={`${prefixo}-loja`} value={comum.loja} onChange={(e) => mudarComum('loja', e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefixo}-preco`}>Preço (opcional)</Label>
            <Input
              id={`${prefixo}-preco`}
              type="number"
              inputMode="decimal"
              step="0.01"
              value={comum.preco}
              onChange={(e) => mudarComum('preco', e.target.value)}
              placeholder="0,00"
            />
            {lote && <p className="text-xs text-muted-foreground">Preço de cada item — o mesmo valor vai para os {n}.</p>}
          </div>
        </>
      )}
      {lote && <p className="text-xs text-muted-foreground">Loja e preço em branco mantêm o que cada item já tem.</p>}
    </>
  )
}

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
  const compra = useCompraACaminho(itens)
  const [isPending, startTransition] = useTransition()

  const n = itens.length
  const { lote, cadaUm } = compra

  function handleConfirm() {
    const plano = planoDoEnvio({ chegada: 'a-caminho', modo: compra.modo, itens, comum: compra.comum, porItem: compra.porItem })
    if ('erro' in plano) {
      toast.error(plano.erro)
      return
    }
    startTransition(async () => {
      try {
        toast.success(textoDoACaminho(n, await enviarPlano(plano, ACOES_DE_COMPRA)))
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
          <CamposACaminho itens={itens} compra={compra} />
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
  prefixo,
  dados,
  onChange,
}: {
  item: VolumeACaminho
  prefixo: string
  dados: DadosACaminho
  onChange: (campo: keyof DadosACaminho, valor: string) => void
}) {
  const id = (campo: string) => `${prefixo}-${item.id}-${campo}`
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
