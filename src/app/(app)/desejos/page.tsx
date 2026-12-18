import { createClient } from '@/lib/supabase/server'
import { listarColecao } from '@/lib/colecao'
import { urlsDeCapas } from '@/lib/supabase/capas'
import { DesejosLista } from '@/components/itens/desejos-lista'
import { ScrollRestore } from '@/components/ui/scroll-restore'
import { lerAgruparPorSerie, lerFiltrosDaUrl, lerLimite } from '@/lib/filtros-url'
import { CarregarMais } from '@/components/itens/carregar-mais'
import { agruparDesejosPorSerie, lerOrdemDesejos, ordenarDesejos, type OrdemDesejos } from '@/lib/desejos-agrupados'
import { ordenarACaminho, separarACaminho } from '@/lib/a-caminho'
import { FUSO_DO_APP, hojeIso } from '@/lib/datas'
import { ACaminhoSecao } from '@/components/itens/a-caminho-secao'
import { CabecalhoDaColecao } from '@/components/colecao/cabecalho-da-colecao'

type SearchParams = {
  ordem?: string
  agrupar?: string
  limite?: string
  busca?: string
  tipo?: string
  serie?: string
  capa?: string
  editora?: string
  personagem?: string
  arco?: string
  selo?: string
  autor?: string
  universo?: string
  outro?: string
  isbn?: string
  todas?: string
}

/** Teto de desejos buscados de uma vez: os filtros, a contagem e o agrupamento precisam do recorte inteiro. */
const TETO_DESEJOS = 1000

/** Coluna do banco por onde cada ordem começa; o que o banco não resolve (preço sem valor, série) fica em `ordenarDesejos`. */
const COLUNA_DA_ORDEM: Record<OrdemDesejos, string> = {
  prioridade: 'prioridade',
  preco: 'preco',
  recentes: 'created_at',
  serie: 'created_at',
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export default async function DesejosPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const supabase = await createClient()

  const limite = lerLimite(params.limite)
  const ordem = lerOrdemDesejos(params.ordem)
  const agrupar = lerAgruparPorSerie(params.agrupar)
  // Aqui vêm todos os desejos (os "a caminho" inclusos): a tela separa os dois grupos.
  const filtros = { ...lerFiltrosDaUrl(params), estado: undefined, aCaminho: undefined, estados: undefined }

  const [{ itens: recorte, total, contagens }, { data: seriesData }, { data: tagsData }, { count: totalNaBase }] = await Promise.all([
    listarColecao(supabase, filtros, { limite: TETO_DESEJOS, estado: 'desejo', coluna: COLUNA_DA_ORDEM[ordem] }),
    supabase.from('series').select('id, nome, serie_tags(tag_id)').order('nome'),
    supabase.from('tags').select('id, nome, tipo, cor').order('nome'),
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'desejo'),
  ])

  // "A caminho" (comprado, ainda não chegou; 0038) é uma seção à parte, no topo, ordenada pela previsão de chegada.
  // Todo o resto da tela (contagem, total, prioridade, grade, grupos) fala só dos desejos de verdade.
  const { aCaminho: aCaminhoBruto, desejos: todos } = separarACaminho(ordenarDesejos(recorte, ordem))
  const aCaminho = ordenarACaminho(aCaminhoBruto)
  const totalDesejos = Math.max(0, total - aCaminho.length)
  const grupos = agrupar ? agruparDesejosPorSerie(todos) : null
  // Na grade a lista continua paginada ("Carregar mais"); no modo agrupado vão todos.
  const visiveis = agrupar ? todos : todos.slice(0, limite)
  const hoje = hojeIso(FUSO_DO_APP)

  const capaMap = urlsDeCapas([...aCaminho, ...visiveis].map((i) => i.capa_url))

  const series = (seriesData ?? []).map((s) => ({
    id: s.id,
    nome: s.nome,
    tagIds: (s.serie_tags ?? []).map((st: { tag_id: string }) => st.tag_id),
  }))

  // As pílulas falam do recorte filtrado, o mesmo que as duas visões mostram.
  const somaPrecos = todos.reduce((acc, d) => acc + (d.preco ?? 0), 0)
  const comPrioridade = todos.filter((d) => d.prioridade > 0).length
  const totalSeries = grupos ? grupos.filter((g) => g.serieId).length : 0
  const temFiltros = Boolean(
    filtros.busca ||
      filtros.tipo ||
      filtros.serieId ||
      filtros.serieIds ||
      filtros.semCapa ||
      filtros.semIsbn ||
      Object.keys(filtros.tagsPorTipo ?? {}).length > 0
  )

  return (
    <div className="flex flex-col gap-4">
      <ScrollRestore />
      <CabecalhoDaColecao ativa="/desejos" />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-warning px-3 text-warning-text">
            <strong className="font-heading">{totalDesejos}</strong> {totalDesejos === 1 ? 'item' : 'itens'}
            {agrupar && totalSeries > 0 && (
              <>
                {' '}em <strong className="font-heading">{totalSeries}</strong> {totalSeries === 1 ? 'série' : 'séries'}
              </>
            )}
          </span>
          <span className="inline-flex h-8 items-center rounded-full border border-border px-3 text-muted-foreground">
            Total {brl.format(somaPrecos)}
          </span>
          {comPrioridade > 0 && (
            <span className="inline-flex h-8 items-center rounded-full border border-border px-3 text-muted-foreground">
              {comPrioridade} com prioridade
            </span>
          )}
        </div>
      </div>

      <DesejosLista
        itens={visiveis}
        grupos={grupos}
        capas={Array.from(capaMap.entries())}
        series={series}
        tags={tagsData ?? []}
        ordem={ordem}
        agrupar={agrupar}
        temFiltros={temFiltros}
        contagens={contagens}
        total={total}
        totalGeral={totalNaBase ?? total}
        temACaminho={aCaminho.length > 0}
        topo={<ACaminhoSecao itens={aCaminho} capas={capaMap} hoje={hoje} de={qsDe(params)} />}
      />

      {!agrupar && <CarregarMais params={params} limite={limite} mostrando={visiveis.length} total={totalDesejos} />}
    </div>
  )
}

/** A mesma origem que a lista usa no Voltar da página do item (a tela com os filtros atuais). */
function qsDe(params: SearchParams): string {
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => typeof e[1] === 'string')).toString()
  return qs ? `/desejos?${qs}` : '/desejos'
}
