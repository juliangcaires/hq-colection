'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EditorDaFoto } from '@/components/itens/editor-da-foto'
import { lerFotoDaLeitura, type FotoDaLeitura } from '@/app/(app)/itens/foto-critica-actions'
import { desembrulhar } from '@/lib/resultado'
import type { MudancaDeFoto } from '@/lib/feed'

/**
 * Lápis de um post MEU no feed: edita a foto ali mesmo (a do volume, ou a da leitura da série no card da série).
 * A foto atual é lida ao abrir, porque o feed não traz a que a privacidade esconde.
 */
export function EditarFotoDoPost({
  itemId,
  alvo,
  titulo,
  onFoto,
  className,
  children,
}: {
  itemId: string
  alvo: 'volume' | 'serie'
  titulo: string
  onFoto: (m: MudancaDeFoto) => void
  className?: string
  /** Texto ao lado do lápis (nos volumes do card de lote). */
  children?: React.ReactNode
}) {
  const [dados, setDados] = useState<FotoDaLeitura | null>(null)
  const [abrindo, startTransition] = useTransition()

  function abrir() {
    startTransition(async () => {
      try {
        setDados(desembrulhar(await lerFotoDaLeitura(itemId, alvo)))
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível abrir a foto')
      }
    })
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size={children ? 'sm' : 'icon-sm'}
        className={className}
        onClick={abrir}
        disabled={abrindo}
        aria-label={`${alvo === 'serie' ? 'Editar a foto da leitura da série' : 'Editar a foto'}: ${titulo}`}
      >
        <Pencil aria-hidden />
        {children}
      </Button>

      <Dialog open={dados !== null} onOpenChange={(aberto) => !aberto && setDados(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{alvo === 'serie' ? 'Foto da leitura da série' : 'Foto da leitura'}</DialogTitle>
            <DialogDescription className="truncate">{titulo}</DialogDescription>
          </DialogHeader>
          {dados && (
            <EditorDaFoto
              alvo={{ tipo: dados.alvo, id: dados.id }}
              fotoAtual={dados.url}
              spoilerAtual={dados.spoiler}
              aviso={dados.aviso}
              onSalvo={({ versao, spoiler }) => {
                onFoto({ alvo: dados.alvo, itemId, versao: dados.aviso ? null : versao, spoiler })
                setDados(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
