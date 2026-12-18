/** Recorte 4:5 da foto da leitura (funções puras). Posição de 0 a 1 em cada eixo; zoom de 1 a `ZOOM_MAXIMO`. */

export const PROPORCAO_DA_FOTO = 4 / 5
export const ZOOM_MAXIMO = 3

export type AjusteDeRecorte = { zoom: number; x: number; y: number }
export const SEM_AJUSTE: AjusteDeRecorte = { zoom: 1, x: 0.5, y: 0.5 }

export type Retangulo = { sx: number; sy: number; sw: number; sh: number }

const entre = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/** O pedaço da imagem original que aparece no quadro. */
export function retanguloDoRecorte(largura: number, altura: number, { zoom, x, y }: AjusteDeRecorte): Retangulo {
  const larga = largura / altura > PROPORCAO_DA_FOTO
  const base = larga ? { sw: altura * PROPORCAO_DA_FOTO, sh: altura } : { sw: largura, sh: largura / PROPORCAO_DA_FOTO }
  const z = entre(zoom, 1, ZOOM_MAXIMO)
  const sw = base.sw / z
  const sh = base.sh / z
  return { sx: (largura - sw) * entre(x, 0, 1), sy: (altura - sh) * entre(y, 0, 1), sw, sh }
}

/** O novo ajuste depois de arrastar `dx`, `dy` pixels num quadro de `larguraDoQuadro`: a foto acompanha o dedo. */
export function arrastar(ajuste: AjusteDeRecorte, dx: number, dy: number, largura: number, altura: number, larguraDoQuadro: number): AjusteDeRecorte {
  const { sw, sh } = retanguloDoRecorte(largura, altura, ajuste)
  const porPixel = sw / larguraDoQuadro
  const mover = (posicao: number, delta: number, folga: number) => (folga > 0 ? entre(posicao - (delta * porPixel) / folga, 0, 1) : posicao)
  return { zoom: ajuste.zoom, x: mover(ajuste.x, dx, largura - sw), y: mover(ajuste.y, dy, altura - sh) }
}
