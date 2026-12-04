'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { SeletorDeSecoes } from '@/components/configuracoes/seletor-de-secoes'
import { atualizarEscopoDosAmigos } from '@/app/(app)/amigos/actions'
import type { SecaoCompartilhavel } from '@/lib/compartilhamento'
import { desembrulhar } from '@/lib/resultado'

/** Botão de configuração da tela Amigos: abre o modal "O que meus amigos veem" (escopo dos amigos). */
export function ConfiguracaoDosAmigos({ escopo }: { escopo: SecaoCompartilhavel[] }) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [rascunho, setRascunho] = useState<SecaoCompartilhavel[]>(escopo)
  const [isPending, startTransition] = useTransition()
  const escopoMudou = [...rascunho].sort().join() !== [...escopo].sort().join()

  function abrirOuFechar(abrir: boolean) {
    // Cada abertura parte do que está salvo: fechar sem salvar descarta as marcações.
    if (abrir) setRascunho(escopo)
    setAberto(abrir)
  }

  function salvar() {
    startTransition(async () => {
      try {
        desembrulhar(await atualizarEscopoDosAmigos(rascunho))
        toast.success('Seções atualizadas')
        setAberto(false)
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Algo deu errado')
      }
    })
  }

  return (
    <Dialog open={aberto} onOpenChange={abrirOuFechar}>
      <DialogTrigger render={<Button variant="outline" className="h-11 gap-2" />}>
        <Settings2 className="size-4" aria-hidden />
        O que meus amigos veem
      </DialogTrigger>
      <DialogContent className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="px-4 pt-4 pr-12 pb-3">
          <DialogTitle>O que meus amigos veem</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-4">
          <DialogDescription>
            Vale só para amigos aceitos e é separado do link público. Preço, loja e data de compra nunca aparecem. “Notas e críticas” compartilha a nota e a crítica pública; crítica privada nunca sai.
          </DialogDescription>
          <SeletorDeSecoes valor={rascunho} onChange={setRascunho} disabled={isPending} idBase="amigos" />
        </div>
        <div className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button className="h-11 w-full" onClick={salvar} disabled={isPending || !escopoMudou || rascunho.length === 0}>
            {isPending ? 'Salvando...' : 'Salvar seções'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
