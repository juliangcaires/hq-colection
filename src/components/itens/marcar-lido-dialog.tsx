'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Estrelas } from '@/components/ui/estrelas'
import { marcarLidoEmLote } from '@/app/(app)/itens/actions'
import { desembrulhar } from '@/lib/resultado'
import { CampoFotoDaCritica, type FotoNova } from '@/components/itens/campo-foto-da-critica'
import { enviarFotoDaCritica } from '@/lib/foto-critica-envio'
import { OpcaoLeituraAntiga } from '@/components/itens/opcao-leitura-antiga'
import { OpcaoEmLinha } from '@/components/itens/opcao-em-linha'
import { useFeedAtivo } from '@/components/shell/feed-ativo'

/** Marca um item como lido já pedindo nota, crítica e foto (0043) — todas opcionais ("Pular" só marca). */
export function MarcarLidoDialog({
  itemId,
  titulo,
  open,
  onOpenChange,
  onDone,
}: {
  itemId: string
  titulo: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const [nota, setNota] = useState<number | null>(null)
  const [critica, setCritica] = useState('')
  const [foto, setFoto] = useState<FotoNova | null>(null)
  const [antiga, setAntiga] = useState(false)
  const [spoiler, setSpoiler] = useState(false)
  const publica = useFeedAtivo() && !antiga
  const [isPending, startTransition] = useTransition()

  function trocarFoto(nova: FotoNova | null) {
    if (foto) URL.revokeObjectURL(foto.url)
    setFoto(nova)
  }

  function salvar(comAvaliacao: boolean) {
    startTransition(async () => {
      try {
        desembrulhar(await marcarLidoEmLote([itemId], comAvaliacao ? { nota, critica: critica || null, critica_spoiler: spoiler } : undefined, antiga))
        // A foto vai depois da leitura gravada: se falhar, o "lido" e a crítica já estão salvos.
        const erroFoto = comAvaliacao && foto ? await enviarFotoDaCritica(itemId, foto) : null
        if (erroFoto) toast.error(`"${titulo}" marcado como lido, mas a foto não foi enviada: ${erroFoto}. Anexe de novo na página do item.`)
        else toast.success(`"${titulo}" marcado como lido`)
        onOpenChange(false)
        setNota(null)
        setCritica('')
        setAntiga(false)
        setSpoiler(false)
        if (foto && !erroFoto) setFoto(null)
        else trocarFoto(null)
        onDone?.()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Erro ao marcar como lido')
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Marcar como lido</DialogTitle>
          <DialogDescription className="truncate">{titulo}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>Nota</Label>
            <Estrelas valor={nota} onChange={setNota} tamanho={36} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="critica-lido">Crítica</Label>
            <Textarea
              id="critica-lido"
              rows={4}
              maxLength={2000}
              value={critica}
              onChange={(e) => setCritica(e.target.value)}
              placeholder="O que você achou da leitura? (opcional)"
              className="rounded-xl bg-surface-2"
            />
          </div>
          <CampoFotoDaCritica
            fotoAtual={null}
            nova={foto}
            removida={false}
            desabilitado={isPending}
            onNova={trocarFoto}
            onRemover={() => trocarFoto(null)}
          />
          <div className="flex flex-col">
            <OpcaoEmLinha titulo="Tem spoiler" descricao="Crítica e foto ficam borradas para os amigos" marcada={spoiler} onMudar={setSpoiler} desabilitado={isPending} />
            <OpcaoLeituraAntiga marcada={antiga} onMudar={setAntiga} desabilitado={isPending} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" className="h-11" onClick={() => salvar(false)} disabled={isPending}>
            Pular
          </Button>
          <Button className="h-11 bg-success text-primary-foreground hover:bg-success/90" onClick={() => salvar(true)} disabled={isPending}>
            {publica ? 'Marcar como lido e publicar' : 'Marcar como lido'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
