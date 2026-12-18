/** Contas e textos da página `/perfil`. Funções puras: a página só busca os dados. */

import { nomeDoMes, type EntradaDoDiario } from '@/lib/diario'
import type { EstatisticasDoAno } from '@/lib/estatisticas'

/** Ano em que a coleção começou: o mais antigo entre as datas de aquisição e de cadastro. Sem nenhuma data, null. */
export function anoDeInicio(datas: (string | null | undefined)[]): number | null {
  const anos = datas.map((d) => Number(d?.slice(0, 4))).filter((a) => Number.isInteger(a) && a > 1900)
  return anos.length > 0 ? Math.min(...anos) : null
}

/** "@ana · coleciona desde 2019", sem as partes que faltam. */
export function linhaDoPerfil(apelido: string | null, ano: number | null): string {
  return [apelido ? `@${apelido}` : null, ano ? `coleciona desde ${ano}` : null].filter(Boolean).join(' · ')
}

/** As últimas leituras, um volume por vez (releitura recente não repete a capa). Espera a lista da mais recente para a mais antiga. */
export function lidosRecentes(entradas: EntradaDoDiario[], limite: number): EntradaDoDiario[] {
  const vistos = new Set<string>()
  return entradas.filter((e) => !vistos.has(e.itemId) && vistos.add(e.itemId)).slice(0, limite)
}

/** Altura de cada barra do mini-gráfico, em % do mês mais cheio. Mês sem leitura fica com um traço mínimo. */
export function alturasDoGrafico(porMes: number[], minimo = 6): number[] {
  const maior = Math.max(1, ...porMes)
  return porMes.map((n) => (n === 0 ? minimo : Math.max(minimo, Math.round((n / maior) * 100))))
}

/** "Mês mais ativo: julho · Berserk lidera". */
export function destaqueDoAno(e: Pick<EstatisticasDoAno, 'ano' | 'mesMaisAtivo' | 'serieMaisLida'>): string {
  const partes: string[] = []
  if (e.mesMaisAtivo) partes.push(`Mês mais ativo: ${nomeDoMes(`${e.ano}-${String(e.mesMaisAtivo.mes).padStart(2, '0')}`)}`)
  if (e.serieMaisLida) partes.push(`${e.serieMaisLida.nome} lidera`)
  return partes.join(' · ')
}
