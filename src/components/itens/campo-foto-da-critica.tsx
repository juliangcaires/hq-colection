'use client'

import { useRef, useState } from 'react'
import Image from 'next/image'
import { Camera, Crop, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AjustarCorte } from '@/components/itens/ajustar-corte'
import { prepararFotoDaCritica, recortarFoto } from '@/lib/foto-critica-cliente'
import type { AjusteDeRecorte } from '@/lib/recorte'

export type FotoNova = {
  blob: Blob
  url: string
  /** A foto antes do "Ajustar corte", para dar para recortar de novo. */
  original?: Blob
  ajuste?: AjusteDeRecorte
}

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
  const [ajustando, setAjustando] = useState(false)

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

  async function aplicarCorte(ajuste: AjusteDeRecorte) {
    if (!nova) return
    const original = nova.original ?? nova.blob
    setErro(null)
    setPreparando(true)
    try {
      const blob = await recortarFoto(original, ajuste)
      onNova({ blob, url: URL.createObjectURL(blob), original, ajuste })
      setAjustando(false)
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não consegui recortar essa foto.')
    } finally {
      setPreparando(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-foreground">{rotulo}</span>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={escolher} aria-label="Escolher foto da crítica" />
      {mostrada ? (
        <div className="flex gap-3">
          <div className="relative aspect-[4/5] w-[132px] shrink-0 overflow-hidden rounded-xl bg-surface-2">
            <Image unoptimized src={mostrada} alt="Foto da crítica" fill sizes="132px" className="object-cover" />
            <button
              type="button"
              aria-label="Remover foto"
              disabled={desabilitado || preparando}
              onClick={onRemover}
              className="absolute top-0 right-0 flex size-11 items-center justify-center outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-background/80">
                <X className="size-4" aria-hidden />
              </span>
            </button>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Button type="button" variant="outline" className="h-11 rounded-[10px]" disabled={desabilitado || preparando} onClick={() => inputRef.current?.click()}>
              <Camera aria-hidden /> {preparando ? 'Preparando…' : 'Trocar foto'}
            </Button>
            {nova && (
              <Button type="button" variant="outline" className="h-11 rounded-[10px]" disabled={desabilitado || preparando} onClick={() => setAjustando(true)}>
                <Crop aria-hidden /> Ajustar corte
              </Button>
            )}
            <p className="text-xs leading-snug text-muted-foreground">Sai no feed em pé (4:5), do jeito que está aqui.</p>
          </div>
        </div>
      ) : (
        <Button type="button" variant="outline" className="h-11 w-fit rounded-xl" disabled={desabilitado || preparando} onClick={() => inputRef.current?.click()}>
          <Camera aria-hidden /> {preparando ? 'Preparando…' : 'Anexar foto'}
        </Button>
      )}
      {removida && !nova && <p className="text-xs text-muted-foreground">A foto sai ao clicar em Salvar.</p>}
      {nova && ajustando && (
        <AjustarCorte foto={nova.original ?? nova.blob} inicial={nova.ajuste} ocupado={preparando} onCancelar={() => setAjustando(false)} onAplicar={aplicarCorte} />
      )}
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      )}
      <p className="text-xs text-muted-foreground">{rodape}</p>
    </div>
  )
}
