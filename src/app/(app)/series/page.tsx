import { listarSeries } from './actions'
import { SeriesManager } from '@/components/series/series-manager'
import { ScrollRestore } from '@/components/ui/scroll-restore'
import { CabecalhoDaColecao } from '@/components/colecao/cabecalho-da-colecao'

export default async function SeriesPage() {
  const series = await listarSeries('')

  return (
    <div className="flex flex-col gap-6">
      <ScrollRestore />
      <CabecalhoDaColecao ativa="/series" contagem={`${series.length} ${series.length === 1 ? 'série' : 'séries'}`} />
      <SeriesManager initialSeries={series} />
    </div>
  )
}
