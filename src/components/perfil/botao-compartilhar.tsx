'use client'

import { useRouter } from 'next/navigation'
import { Share } from 'lucide-react'
import { toast } from 'sonner'
import { caminhoDoLink } from '@/lib/compartilhamento'

/** Compartilha o link público que já existe. Sem link, leva às configurações: nunca cria um sozinho. */
export function BotaoCompartilhar({ token, className }: { token: string | null; className?: string }) {
  const router = useRouter()

  async function compartilhar() {
    if (!token) {
      toast('Crie o seu link para poder compartilhar.')
      router.push('/configuracoes#link')
      return
    }
    const url = `${window.location.origin}${caminhoDoLink(token)}`
    try {
      if (navigator.share) await navigator.share({ title: 'Minha Coleção', url })
      else {
        await navigator.clipboard.writeText(url)
        toast.success('Link copiado')
      }
    } catch (e) {
      // Fechar a folha de compartilhamento do aparelho não é erro.
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast.error('Não consegui compartilhar. Copie o link em Configurações.')
    }
  }

  return (
    <button type="button" onClick={compartilhar} aria-label="Compartilhar perfil" className={className}>
      <Share className="size-5" aria-hidden />
    </button>
  )
}
