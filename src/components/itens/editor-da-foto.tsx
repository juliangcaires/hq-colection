'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CampoFotoDaCritica, type FotoNova } from '@/components/itens/campo-foto-da-critica'
import { OpcaoFotoComSpoiler } from '@/components/itens/opcao-foto-com-spoiler'
import { marcarSpoilerDaFotoDaSerie, removerFotoDaCritica, removerFotoDaSerie } from '@/app/(app)/itens/foto-critica-actions'
import { enviarFotoDaSerie, enviarFotoDoVolume } from '@/lib/foto-critica-envio'
import { desembrulhar } from '@/lib/resultado'

/**
 * Adiciona, troca ou remove só a FOTO de um volume ou da leitura de uma série, com o próprio "Salvar foto". Não passa
 * por nota nem crítica, não cria post e não avisa ninguém. Usado na página da série e no lápis do feed.
 */
export function EditorDaFoto({
  alvo,
  fotoAtual,
  spoilerAtual,
  aviso,
  onSalvo,
}: {
  alvo: { tipo: 'volume' | 'serie'; id: string }
  /** URL da foto já salva (rota de capas do dono) ou null. */
  fotoAtual: string | null
  spoilerAtual: boolean
  /** Por que a foto salva não aparece no feed, se for o caso. */
  aviso?: string | null
  /** `versao`: nome do arquivo que ficou salvo, ou null se saiu. */
  onSalvo?: (salvo: { versao: string | null; spoiler: boolean }) => void
}) {
  const router = useRouter()
  const serie = alvo.tipo === 'serie'
  const [nova, setNova] = useState<FotoNova | null>(null)
  const [removida, setRemovida] = useState(false)
  const [spoiler, setSpoiler] = useState(spoilerAtual)
  const [pendente, startTransition] = useTransition()

  const temFoto = Boolean(nova) || (Boolean(fotoAtual) && !removida)
  const alterado = Boolean(nova) || removida || (serie && temFoto && spoiler !== spoilerAtual)

  function trocar(foto: FotoNova | null) {
    if (nova) URL.revokeObjectURL(nova.url)
    setNova(foto)
  }

  function salvar() {
    startTransition(async () => {
      try {
        let versao = fotoAtual?.split('/').pop() ?? null
        if (nova) {
          const r = serie ? await enviarFotoDaSerie(alvo.id, nova, spoiler) : await enviarFotoDoVolume(alvo.id, nova)
          if (r.erro !== null) throw new Error(r.erro)
          versao = r.versao
        } else if (removida) {
          desembrulhar(serie ? await removerFotoDaSerie(alvo.id) : await removerFotoDaCritica(alvo.id))
          versao = null
        } else {
          desembrulhar(await marcarSpoilerDaFotoDaSerie(alvo.id, spoiler))
        }
        toast.success(versao ? 'Foto salva' : 'Foto removida')
        setNova(null)
        setRemovida(false)
        onSalvo?.({ versao, spoiler })
        router.refresh()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível salvar a foto')
      }
    })
  }

  return (
    <div className="flex flex-col gap-2">
      <CampoFotoDaCritica
        rotulo={serie ? 'Foto da leitura da série' : 'Foto'}
        rodape={
          serie
            ? 'JPEG, PNG ou WebP. Aparece no feed, no card que junta 2 ou mais volumes, e segue a privacidade da crítica da série.'
            : undefined
        }
        fotoAtual={fotoAtual}
        nova={nova}
        removida={removida}
        desabilitado={pendente}
        onNova={(f) => {
          trocar(f)
          setRemovida(false)
        }}
        onRemover={() => {
          trocar(null)
          // Só marca para remover se havia uma foto salva; descartar uma foto nova não salva basta.
          setRemovida(Boolean(fotoAtual))
        }}
      />
      {serie && temFoto && <OpcaoFotoComSpoiler marcada={spoiler} onMudar={setSpoiler} desabilitado={pendente} />}
      {aviso && <p className="text-xs text-warning-text">{aviso}</p>}
      {alterado && (
        <Button type="button" className="h-11 self-end" onClick={salvar} disabled={pendente}>
          {pendente ? 'Salvando...' : 'Salvar foto'}
        </Button>
      )}
    </div>
  )
}
