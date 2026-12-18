import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import type { ItemDeLista } from '@/lib/queries'
import { listarColecao, lerOrdemColecao, ORDENS_COLECAO } from '@/lib/colecao'
import { urlsDeCapas } from '@/lib/supabase/capas'
import { BarraDeFiltros } from '@/components/filtros/barra-de-filtros'
import { CabecalhoDaColecao } from '@/components/colecao/cabecalho-da-colecao'
import { NaoSeiOQueLer } from '@/components/itens/nao-sei-o-que-ler'
import { ItemCard } from '@/components/itens/item-card'
import { ScrollRestore } from '@/components/ui/scroll-restore'
import { lerFiltrosDaUrl, lerLimite } from '@/lib/filtros-url'
import { CarregarMais } from '@/components/itens/carregar-mais'
import { CardSelecionavel, SelecaoItens } from '@/components/itens/selecao-itens'
import { LiHoje } from '@/components/itens/li-hoje'

type SearchParams = {
  limite?: string
  busca?: string
  estado?: string
  tipo?: string
  serie?: string
  agrupar?: string
  capa?: string
  isbn?: string
  editora?: string
  personagem?: string
  arco?: string
  selo?: string
  autor?: string
  universo?: string
  outro?: string
  ordem?: string
  todas?: string
}

export default async function ColecaoPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>
}) {
  const params = await searchParams
  const supabase = await createClient()

  const limite = lerLimite(params.limite)

  const filtros = lerFiltrosDaUrl(params)
  const [{ itens, total, contagens }, { data: seriesData }, { data: tagsData }, { count }] = await Promise.all([
    listarColecao(supabase, filtros, { limite, ordem: lerOrdemColecao(params.ordem) }),
    supabase.from('series').select('id, nome, serie_tags(tag_id)').order('nome'),
    supabase.from('tags').select('id, nome, tipo, cor').order('nome'),
    supabase.from('itens').select('id', { count: 'exact', head: true }),
  ])
  const totalGeral = count ?? total

  const capaMap = urlsDeCapas(itens.map((i) => i.capa_url)
  )

  const series = (seriesData ?? []).map((s) => ({
    id: s.id,
    nome: s.nome,
    tagIds: (s.serie_tags ?? []).map((st: { tag_id: string }) => st.tag_id),
  }))

  const agrupar = params.agrupar === '1'
  const seletor = itens.map((i) => ({ id: i.id, estado: i.estado, titulo: i.titulo, capaUrl: capaMap.get(i.capa_url ?? '') ?? null }))

  return (
    <div className="flex flex-col gap-4">
      <ScrollRestore />
      <div className="flex flex-col gap-3.5 lg:gap-[18px]">
        <CabecalhoDaColecao
          ativa="/colecao"
          contagem={total === totalGeral ? `${total} ${total === 1 ? 'item' : 'itens'}` : `${total} de ${totalGeral}`}
          acoes={
            <>
              <NaoSeiOQueLer className="hidden h-10 w-fit px-3.5 lg:flex" />
              <LiHoje />
            </>
          }
        />
        <BarraDeFiltros
          series={series}
          tags={tagsData ?? []}
          contagens={contagens}
          total={total}
          totalGeral={totalGeral}
          ordens={ORDENS_COLECAO}
          ordemPadrao="recentes"
          valorAgrupado="1"
          comEstado
          comSemIsbn
        />
      </div>

      {itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum item encontrado com esses filtros.</p>
      ) : agrupar ? (
        <SelecaoItens itens={seletor}>
          <ColecaoAgrupada itens={itens} capaMap={capaMap} />
        </SelecaoItens>
      ) : (
        <SelecaoItens itens={seletor}>
        <div className="grid grid-cols-3 gap-x-3 gap-y-3.5 lg:grid-cols-[repeat(auto-fill,minmax(120px,1fr))] lg:gap-x-4 lg:gap-y-5">
          {itens.map((item) => (
            <CardSelecionavel key={item.id} item={{ id: item.id, estado: item.estado, titulo: item.titulo }}>
              <ItemCard item={item} capaUrl={capaMap.get(item.capa_url ?? '') ?? null} de="/colecao" />
            </CardSelecionavel>
          ))}
        </div>
        </SelecaoItens>
      )}

      <CarregarMais params={params} limite={limite} mostrando={itens.length} total={total} />
    </div>
  )
}

function ColecaoAgrupada({
  itens,
  capaMap,
}: {
  itens: ItemDeLista[]
  capaMap: Map<string, string>
}) {
  const grupos = new Map<string, { nome: string; serieId: string | null; itens: typeof itens }>()
  for (const item of itens) {
    const chave = item.serie?.id ?? '__avulsos__'
    const nome = item.serie?.nome ?? 'Avulsos'
    if (!grupos.has(chave)) grupos.set(chave, { nome, serieId: item.serie?.id ?? null, itens: [] })
    grupos.get(chave)!.itens.push(item)
  }

  return (
    <div className="flex flex-col gap-8">
      {Array.from(grupos.values()).map((grupo) => (
        <div key={grupo.nome} className="flex flex-col gap-3">
          <h2 className="font-heading text-sm font-semibold text-foreground/90">
            {grupo.serieId ? (
              <Link href={`/serie/${grupo.serieId}`} className="hover:text-primary hover:underline">
                {grupo.nome}
              </Link>
            ) : (
              grupo.nome
            )}
          </h2>
          <div className="grid grid-cols-3 gap-x-3 gap-y-3.5 lg:grid-cols-[repeat(auto-fill,minmax(120px,1fr))] lg:gap-x-4 lg:gap-y-5">
            {grupo.itens.map((item) => (
              <CardSelecionavel key={item.id} item={{ id: item.id, estado: item.estado, titulo: item.titulo }}>
                <ItemCard item={item} capaUrl={capaMap.get(item.capa_url ?? '') ?? null} de="/colecao" />
              </CardSelecionavel>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
