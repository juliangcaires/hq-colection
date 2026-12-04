'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { SeletorDeSecoes } from '@/components/configuracoes/seletor-de-secoes'
import { atualizarEscopoDosAmigos, atualizarListaDeAmigos } from '@/app/(app)/amigos/actions'
import type { SecaoCompartilhavel } from '@/lib/compartilhamento'
import { desembrulhar } from '@/lib/resultado'

/**
 * Botão de configuração da tela Amigos: abre o modal "O que meus amigos veem" (escopo dos amigos e a lista de
 * amigos). A lista é uma opção à parte: não é seção da coleção e não existe no link público.
 */
export function ConfiguracaoDosAmigos({ escopo, listaVisivel }: { escopo: SecaoCompartilhavel[]; listaVisivel: boolean }) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [rascunho, setRascunho] = useState<SecaoCompartilhavel[]>(escopo)
  const [lista, setLista] = useState(listaVisivel)
  const [isPending, startTransition] = useTransition()
  const escopoMudou = [...rascunho].sort().join() !== [...escopo].sort().join()
  const listaMudou = lista !== listaVisivel

  function abrirOuFechar(abrir: boolean) {
    // Cada abertura parte do que está salvo: fechar sem salvar descarta as marcações.
    if (abrir) {
      setRascunho(escopo)
      setLista(listaVisivel)
    }
    setAberto(abrir)
  }

  function salvar() {
    startTransition(async () => {
      try {
        if (escopoMudou) desembrulhar(await atualizarEscopoDosAmigos(rascunho))
        if (listaMudou) desembrulhar(await atualizarListaDeAmigos(lista))
        toast.success(listaMudou ? 'Preferências salvas' : 'Seções atualizadas')
        setAberto(false)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Algo deu errado')
      } finally {
        router.refresh()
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
          <h3 className="pt-2 font-heading text-sm font-bold">Amigos de amigos</h3>
          <label htmlFor="amigos-lista" className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-surface-2 p-3">
            <Checkbox id="amigos-lista" className="mt-0.5" checked={lista} disabled={isPending} onCheckedChange={(v) => setLista(v === true)} />
            <span className="flex flex-col">
              <span className="text-sm font-medium text-foreground">Lista de amigos</span>
              <span className="text-xs text-muted-foreground">
                Meus amigos veem a minha lista de amigos, e eu posso aparecer na lista deles: quem é amigo deles vê meu nome, apelido e foto e pode me pedir amizade. Só aparece quem também ligou esta opção. Nunca sai no link público.
              </span>
            </span>
          </label>
        </div>
        <div className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button className="h-11 w-full" onClick={salvar} disabled={isPending || !(escopoMudou || listaMudou) || rascunho.length === 0}>
            {isPending ? 'Salvando...' : 'Salvar'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
