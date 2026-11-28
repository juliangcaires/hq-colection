'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  ACOES_DE_COMPRA,
  CamposACaminho,
  EscolhaSegmentada,
  useCompraACaminho,
  type VolumeACaminho,
} from '@/components/itens/a-caminho-dialog'
import { enviarPlano, planoDoEnvio, textoDoACaminho, type Chegada, type DadosACaminho } from '@/lib/aquisicao'
import { hojeIso } from '@/lib/datas'
import { cn } from '@/lib/utils'

/**
 * Marca aquisição de um item ou de vários — é o mesmo diálogo porque os campos
 * são os mesmos: preço, loja e data valem para todo o lote. Só o texto muda.
 *
 * Com `aCaminho`, o topo tem a escolha "Já chegou" (padrão, o de sempre) / "Comprei, ainda não chegou": nesta, os
 * campos viram os do "a caminho" (pedido, previsão, loja, preço; no lote, "Mesma compra" / "Cada um com sua data") e o
 * item continua desejo, na seção "A caminho" de Desejos. Loja e preço são os mesmos campos nas duas escolhas.
 */
export function AdquirirDialog({
  itemIds,
  titulo,
  aCaminho,
  open,
  onOpenChange,
  onDone,
}: {
  itemIds: string[]
  /** Título do item, quando é um só — no lote a contagem fala por si. */
  titulo?: string
  /**
   * Oferece "Comprei, ainda não chegou". `volumes` dá título e capa aos cartões do modo "cada um" (lote); `inicial`
   * preenche os campos do a caminho (item que já está a caminho: os dados atuais).
   */
  aCaminho?: { volumes?: VolumeACaminho[]; inicial?: Partial<DadosACaminho> }
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  // Um volume por id (os que não vieram em `volumes` ficam só com o título do diálogo): o lote é sempre `itemIds`.
  const porId = new Map((aCaminho?.volumes ?? []).map((v) => [v.id, v]))
  const volumes = itemIds.map((id) => porId.get(id) ?? { id, titulo: titulo ?? '' })
  const compra = useCompraACaminho(volumes, aCaminho?.inicial)
  const [chegada, setChegada] = useState<Chegada>('chegou')
  const [data, setData] = useState(() => hojeIso())
  const [isPending, startTransition] = useTransition()

  // Cada abertura começa em "Já chegou"; com dados iniciais (item já a caminho), os campos voltam a eles.
  const [abertoAntes, setAbertoAntes] = useState(open)
  if (open !== abertoAntes) {
    setAbertoAntes(open)
    if (open) {
      setChegada('chegou')
      if (aCaminho?.inicial) compra.reiniciar()
    }
  }

  const n = itemIds.length
  const lote = n > 1
  const naoChegou = Boolean(aCaminho) && chegada === 'a-caminho'
  const { comum, mudarComum } = compra

  function handleConfirm() {
    const plano = planoDoEnvio({
      chegada: naoChegou ? 'a-caminho' : 'chegou',
      modo: compra.modo,
      itens: volumes,
      comum: { ...comum, data },
      porItem: compra.porItem,
    })
    if ('erro' in plano) {
      toast.error(plano.erro)
      return
    }
    startTransition(async () => {
      try {
        const afetados = await enviarPlano(plano, ACOES_DE_COMPRA)
        toast.success(
          naoChegou
            ? textoDoACaminho(n, afetados)
            : lote
              ? `${afetados} item(ns) marcados como comprados`
              : `"${titulo}" marcado como comprado`
        )
        onOpenChange(false)
        onDone?.()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : naoChegou ? 'Erro ao marcar como a caminho' : 'Erro ao marcar aquisição')
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn('flex flex-col gap-0 overflow-hidden p-0', naoChegou && compra.cadaUm ? 'sm:max-w-lg' : 'sm:max-w-sm')}
      >
        <DialogHeader className="px-4 pt-4 pb-3 pr-12">
          <DialogTitle>{lote ? `Adquirir ${n} itens` : `Marcar aquisição — ${titulo}`}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-4">
          {aCaminho && (
            <EscolhaSegmentada
              rotulo="Já chegou?"
              opcoes={[
                ['chegou', 'Já chegou'],
                ['a-caminho', 'Comprei, ainda não chegou'],
              ]}
              valor={chegada}
              onChange={setChegada}
            />
          )}

          {naoChegou ? (
            <>
              <p className="text-sm text-muted-foreground">
                {lote ? 'Os itens ficam' : 'O item fica'} em &quot;A caminho&quot;, em Desejos, até chegar
                {lote ? 'em' : ''} — fora da coleção.
              </p>
              <CamposACaminho itens={volumes} compra={compra} prefixo="adquirir-a-caminho" />
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="preco">Preço (opcional)</Label>
                <Input
                  id="preco"
                  type="number"
                  step="0.01"
                  value={comum.preco}
                  onChange={(e) => mudarComum('preco', e.target.value)}
                  placeholder="0,00"
                />
                {lote && (
                  <p className="text-xs text-muted-foreground">
                    Preço de cada item — o mesmo valor vai para os {n}.
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="loja">Loja (opcional)</Label>
                <Input id="loja" value={comum.loja} onChange={(e) => mudarComum('loja', e.target.value)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="data">Data</Label>
                <Input id="data" type="date" value={data} onChange={(e) => setData(e.target.value)} />
              </div>
            </>
          )}
        </div>
        <div className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button className="h-11 w-full" onClick={handleConfirm} disabled={isPending || n === 0}>
            {isPending
              ? 'Salvando...'
              : naoChegou
                ? lote
                  ? `Marcar ${n} a caminho`
                  : 'Marcar a caminho'
                : lote
                  ? `Confirmar aquisição de ${n}`
                  : 'Confirmar aquisição'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Botão "Adquiri" de um desejo: abre o diálogo para um único item, com a opção "Comprei, ainda não chegou".
 * `className` ajusta o tamanho (a grade usa largura total; o modo agrupado, uma altura menor).
 */
export function AdquirirButton({
  itemId,
  titulo,
  className,
}: {
  itemId: string
  titulo: string
  className?: string
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant="outline"
        aria-label={`Marcar ${titulo} como adquirido`}
        onClick={() => setOpen(true)}
        className={cn('h-11 border-success/60 px-4 text-success-text hover:text-success-text', className)}
      >
        Adquiri
      </Button>
      <AdquirirDialog itemIds={[itemId]} titulo={titulo} aCaminho={{}} open={open} onOpenChange={setOpen} />
    </>
  )
}
