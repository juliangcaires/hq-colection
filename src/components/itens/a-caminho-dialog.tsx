'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { marcarACaminhoEmLote } from '@/app/(app)/itens/actions'
import { desembrulhar } from '@/lib/resultado'
import { numeroInvalido, parseNumeroPtBr } from '@/lib/numeros'
import { hojeIso } from '@/lib/datas'

/**
 * "A caminho" em lote (0038): comprei, ainda não chegou. Mesmo visual do `AdquirirDialog`; pedido, previsão, loja e
 * preço valem para todos. Loja e preço vazios mantêm o que cada item já tem.
 */
export function ACaminhoDialog({
  itemIds,
  open,
  onOpenChange,
  onDone,
}: {
  /** Desejos selecionados (o servidor ignora o que não for desejo). */
  itemIds: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const [pedido, setPedido] = useState(() => hojeIso())
  const [previsao, setPrevisao] = useState('')
  const [loja, setLoja] = useState('')
  const [preco, setPreco] = useState('')
  const [isPending, startTransition] = useTransition()

  const n = itemIds.length
  const lote = n > 1

  function handleConfirm() {
    if (!pedido) {
      toast.error('Informe a data do pedido')
      return
    }
    if (previsao && previsao < pedido) {
      toast.error('A previsão de chegada não pode ser antes do pedido')
      return
    }
    if (numeroInvalido(preco)) {
      toast.error('Preço inválido')
      return
    }
    startTransition(async () => {
      try {
        const marcados = desembrulhar(
          await marcarACaminhoEmLote(itemIds, {
            pedido_em: pedido,
            previsao_chegada: previsao || null,
            loja: loja || null,
            preco: parseNumeroPtBr(preco),
          })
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
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{lote ? `A caminho: ${n} itens` : 'A caminho'}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            Já comprei, mas ainda não chegou. Os itens saem da lista de desejos e vão para &quot;A caminho&quot;.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="a-caminho-pedido">Data do pedido</Label>
            <Input id="a-caminho-pedido" type="date" value={pedido} onChange={(e) => setPedido(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="a-caminho-previsao">Previsão de chegada (opcional)</Label>
            <Input
              id="a-caminho-previsao"
              type="date"
              value={previsao}
              min={pedido || undefined}
              onChange={(e) => setPrevisao(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="a-caminho-loja">Loja (opcional)</Label>
            <Input id="a-caminho-loja" value={loja} onChange={(e) => setLoja(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="a-caminho-preco">Preço (opcional)</Label>
            <Input
              id="a-caminho-preco"
              type="number"
              step="0.01"
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
              placeholder="0,00"
            />
            {lote && (
              <p className="text-xs text-muted-foreground">Preço de cada item — o mesmo valor vai para os {n}.</p>
            )}
          </div>
          {lote && (
            <p className="text-xs text-muted-foreground">Loja e preço em branco mantêm o que cada item já tem.</p>
          )}
          <Button onClick={handleConfirm} disabled={isPending || n === 0}>
            {isPending ? 'Salvando...' : lote ? `Confirmar ${n} a caminho` : 'Confirmar a caminho'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
