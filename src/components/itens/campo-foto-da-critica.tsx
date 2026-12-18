'use client'

import { useRef, useState } from 'react'
import Image from 'next/image'
import { Camera, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { prepararFotoDaCritica } from '@/lib/foto-critica-cliente'

export type FotoNova = { blob: Blob; url: string }

/**
 * Foto da crítica (0043) no formulário: escolher (galeria ou câmera, o celular oferece as duas), ver antes de salvar,
 * trocar e remover. Só PREPARA a foto (reduzida no navegador); quem envia é o "Salvar" do formulário, junto com o texto.
 * Foto inválida é recusada aqui com mensagem, sem tocar no texto da crítica.
 */
export function CampoFotoDaCritica({
  fotoAtual,
  nova,
  removida,
  onNova,
  onRemover,
  desabilitado,
  rotulo = 'Foto',
  rodape = 'JPEG, PNG ou WebP. A foto é reduzida antes de enviar e segue a privacidade e o spoiler da crítica.',
}: {
  /** URL da foto já salva (ou null). */
  fotoAtual: string | null
  nova: FotoNova | null
  /** A foto salva foi marcada para sair no próximo "Salvar". */
  removida: boolean
  onNova: (foto: FotoNova) => void
  onRemover: () => void
  desabilitado?: boolean
  rotulo?: string
  rodape?: string
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preparando, setPreparando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const mostrada = nova?.url ?? (removida ? null : fotoAtual)

  async function escolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0]
    // Limpa o input: escolher o mesmo arquivo de novo (depois de um erro) volta a disparar o onChange.
    e.target.value = ''
    if (!arquivo) return
    setErro(null)
    setPreparando(true)
    try {
      const blob = await prepararFotoDaCritica(arquivo)
      onNova({ blob, url: URL.createObjectURL(blob) })
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não consegui usar essa foto.')
    } finally {
      setPreparando(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-foreground">{rotulo}</span>
      {mostrada && (
        <div className="relative aspect-[4/3] w-full max-w-md overflow-hidden rounded-xl bg-surface-2">
          <Image unoptimized src={mostrada} alt="Foto da crítica" fill sizes="448px" className="object-cover" />
          {nova && (
            <span className="absolute top-2 left-2 rounded-4xl bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
              Nova · salva ao clicar em Salvar
            </span>
          )}
        </div>
      )}
      {removida && !nova && <p className="text-xs text-muted-foreground">A foto sai ao clicar em Salvar.</p>}
      <div className="flex flex-wrap gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={escolher}
          aria-label="Escolher foto da crítica"
        />
        <Button
          type="button"
          variant="outline"
          className="h-10 rounded-xl"
          disabled={desabilitado || preparando}
          onClick={() => inputRef.current?.click()}
        >
          <Camera aria-hidden /> {preparando ? 'Preparando…' : mostrada ? 'Trocar foto' : 'Anexar foto'}
        </Button>
        {mostrada && (
          <Button type="button" variant="ghost" className="h-10 rounded-xl" disabled={desabilitado || preparando} onClick={onRemover}>
            <Trash2 aria-hidden /> Remover
          </Button>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{rodape}</p>
    </div>
  )
}
