'use client'

import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { arrastar, retanguloDoRecorte, SEM_AJUSTE, ZOOM_MAXIMO, type AjusteDeRecorte } from '@/lib/recorte'

const PASSO_DO_TECLADO = 12

/** Quadro 4:5: arraste (ou use as setas) para posicionar e o controle para aproximar. */
export function AjustarCorte({
  foto,
  inicial = SEM_AJUSTE,
  ocupado,
  onCancelar,
  onAplicar,
}: {
  foto: Blob
  inicial?: AjusteDeRecorte
  ocupado: boolean
  onCancelar: () => void
  onAplicar: (ajuste: AjusteDeRecorte) => void
}) {
  const [url, setUrl] = useState('')
  const [tamanho, setTamanho] = useState<{ largura: number; altura: number } | null>(null)
  const [ajuste, setAjuste] = useState(inicial)
  const quadro = useRef<HTMLDivElement>(null)
  const ponteiro = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const nova = URL.createObjectURL(foto)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a URL do blob só existe no navegador e precisa ser liberada
    setUrl(nova)
    return () => URL.revokeObjectURL(nova)
  }, [foto])

  function mover(dx: number, dy: number) {
    const larguraDoQuadro = quadro.current?.clientWidth
    if (!tamanho || !larguraDoQuadro) return
    setAjuste((a) => arrastar(a, dx, dy, tamanho.largura, tamanho.altura, larguraDoQuadro))
  }

  function teclas(e: React.KeyboardEvent) {
    const passos: Record<string, [number, number]> = {
      ArrowLeft: [PASSO_DO_TECLADO, 0],
      ArrowRight: [-PASSO_DO_TECLADO, 0],
      ArrowUp: [0, PASSO_DO_TECLADO],
      ArrowDown: [0, -PASSO_DO_TECLADO],
    }
    const passo = passos[e.key]
    if (!passo) return
    e.preventDefault()
    mover(...passo)
  }

  const r = tamanho ? retanguloDoRecorte(tamanho.largura, tamanho.altura, ajuste) : null

  return (
    <Dialog open onOpenChange={(aberto) => !aberto && onCancelar()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Ajustar corte</DialogTitle>
          <DialogDescription>Arraste a foto para posicionar.</DialogDescription>
        </DialogHeader>
        <div
          ref={quadro}
          tabIndex={0}
          role="application"
          aria-label="Quadro do corte: use as setas para mover a foto"
          onKeyDown={teclas}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            ponteiro.current = { x: e.clientX, y: e.clientY }
          }}
          onPointerMove={(e) => {
            const antes = ponteiro.current
            if (!antes) return
            ponteiro.current = { x: e.clientX, y: e.clientY }
            mover(e.clientX - antes.x, e.clientY - antes.y)
          }}
          onPointerUp={() => (ponteiro.current = null)}
          onPointerCancel={() => (ponteiro.current = null)}
          className="relative mx-auto aspect-[4/5] w-full max-w-[280px] cursor-grab touch-none overflow-hidden rounded-xl bg-surface-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 active:cursor-grabbing"
        >
          {url && (
            // eslint-disable-next-line @next/next/no-img-element -- blob local, posicionado em porcentagem
            <img
              src={url}
              alt=""
              draggable={false}
              onLoad={(e) => setTamanho({ largura: e.currentTarget.naturalWidth, altura: e.currentTarget.naturalHeight })}
              className="pointer-events-none absolute max-w-none select-none"
              style={
                r && tamanho
                  ? {
                      width: `${(tamanho.largura / r.sw) * 100}%`,
                      height: `${(tamanho.altura / r.sh) * 100}%`,
                      left: `${(-r.sx / r.sw) * 100}%`,
                      top: `${(-r.sy / r.sh) * 100}%`,
                    }
                  : { opacity: 0 }
              }
            />
          )}
        </div>
        <label className="flex min-h-11 items-center gap-3 text-sm text-muted-foreground">
          Zoom
          <input
            type="range"
            min={1}
            max={ZOOM_MAXIMO}
            step={0.05}
            value={ajuste.zoom}
            onChange={(e) => setAjuste((a) => ({ ...a, zoom: Number(e.target.value) }))}
            className="h-11 flex-1 accent-primary"
          />
        </label>
        <DialogFooter>
          <Button variant="outline" className="h-11" onClick={onCancelar} disabled={ocupado}>
            Cancelar
          </Button>
          <Button className="h-11" onClick={() => onAplicar(ajuste)} disabled={ocupado || !tamanho}>
            {ocupado ? 'Recortando…' : 'Usar este corte'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
