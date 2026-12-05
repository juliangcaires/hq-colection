/** Os enfeites do "Não sei o que ler": tempos, frases e confete. Funções puras; a tela é que anima. */

/** Quanto a roleta gira (ms) até parar na sorteada. */
export const DURACAO_DA_ROLETA = 3200
/** Respiro com a roleta já parada, antes da carta virar. */
export const PAUSA_NA_PARADA = 450

export const FRASES_DO_SORTEIO = [
  'O destino escolheu!',
  'É essa. Sem choro!',
  'A estante falou!',
  'Bora ler!',
  'Missão aceita?',
  'Essa estava te esperando!',
  'Santa leitura!',
  'Próxima parada: página um!',
] as const

/** Uma frase ao acaso, diferente da anterior. */
export function sortearFrase(anterior: string | null = null, aleatorio: () => number = Math.random): string {
  const frases = FRASES_DO_SORTEIO.filter((f) => f !== anterior)
  return frases[Math.min(frases.length - 1, Math.floor(aleatorio() * frases.length))]
}

const CORES_DO_CONFETE = ['#ffd23f', '#ff5c6c', '#8b6cf5', '#2fbf9a', '#4cc9f0', '#ffffff'] as const

export type Confete = {
  /** Deslocamento horizontal final e altura do estouro (px, a partir do centro da capa; `sobe` é negativo). */
  vaiAoLado: number
  sobe: number
  giro: number
  atraso: number
  duracao: number
  largura: number
  altura: number
  cor: string
}

/** Papéis de uma explosão: saem do mesmo ponto, um para cada lado, e caem girando. */
export function gerarConfete(quantos = 70, aleatorio: () => number = Math.random): Confete[] {
  const entre = (min: number, max: number) => Math.round(min + aleatorio() * (max - min))
  return Array.from({ length: quantos }, (_, i) => ({
    vaiAoLado: entre(-190, 190),
    sobe: entre(-170, -20),
    giro: entre(-900, 900),
    atraso: entre(0, 140),
    duracao: entre(1300, 2300),
    largura: entre(6, 10),
    altura: entre(8, 16),
    cor: CORES_DO_CONFETE[i % CORES_DO_CONFETE.length],
  }))
}
