import Link from 'next/link'
import { Search } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { detalhesDaProximaLeitura, listarFilaDeLeitura, listarSeriesComFuros, listarUltimosItens } from '@/lib/queries'
import { urlsDeCapas } from '@/lib/supabase/capas'
import { ItemCard } from '@/components/itens/item-card'
import { ProximaLeitura } from '@/components/inicio/proxima-leitura'
import { AmigosRecentes } from '@/components/inicio/amigos-recentes'
import { Sino } from '@/components/shell/sino'
import { nomeDaConta } from '@/components/shell/conta'
import { ProgressBar } from '@/components/ui/progress-bar'
import { ScrollRestore } from '@/components/ui/scroll-restore'
import { FUSO_DO_APP, hojeIso } from '@/lib/datas'
import { anoCandidatoAoDestaque } from '@/lib/estatisticas'
import { carregarFeed } from '@/lib/feed'
import { porcentagemLida, reguaDeFuros, saudacao, tempoNaFila, textoFuros } from '@/lib/inicio'
import { rotuloDeVolume } from '@/lib/vitrine'
import { cn } from '@/lib/utils'

// Faixas de capas em UMA linha, sem rolagem: 4 capas no celular, 6 no tablet (sm), 8 no desktop largo (xl).
// As que não cabem ficam ocultas; o "Ver tudo" do cabeçalho cobre o resto.
const FAIXA_UMA_LINHA = 'grid grid-cols-4 gap-2.5 sm:grid-cols-6 lg:gap-x-[18px] xl:grid-cols-8'
function classeDaPosicao(i: number): string | undefined {
  if (i >= 6) return 'hidden xl:block'
  if (i >= 4) return 'hidden sm:block'
  return undefined
}

function SectionHeader({ titulo, href, rotulo = 'Ver tudo' }: { titulo: string; href?: string; rotulo?: string }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="font-heading text-[19px] font-bold text-foreground">{titulo}</h2>
      {href && (
        <Link href={href} className="flex min-h-11 items-center text-sm text-link hover:underline">
          {rotulo}
        </Link>
      )}
    </div>
  )
}

export default async function Home() {
  const supabase = await createClient()
  const hoje = hojeIso(FUSO_DO_APP)
  // Em dezembro (ano corrente) e janeiro (ano anterior) o início lembra, sem alarde, do "Seu ano em HQ".
  const anoDoDestaque = anoCandidatoAoDestaque(hoje)

  const { data: claims } = await supabase.auth.getClaims()
  const userId = claims?.claims.sub
  const email = typeof claims?.claims.email === 'string' ? claims.claims.email : undefined

  const [
    { count: totalDesejos },
    { count: totalComprados },
    { count: totalLidos },
    { count: lidosPrincipais },
    { count: compradosPrincipais },
    ultimosItens,
    filaDeLeitura,
    seriesComFuros,
    { count: emprestimosAtrasados },
    { count: leiturasDoAnoEmDestaque },
    { data: perfil },
    atividades,
  ] = await Promise.all([
    // "A caminho" (0038) já foi comprado: não conta como desejo.
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'desejo').is('pedido_em', null),
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'comprado'),
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'lido'),
    // Variante (outra capa do mesmo volume) conta na estante, mas não em lidos nem no progresso.
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'lido').is('variante_de', null),
    supabase.from('itens').select('id', { count: 'exact', head: true }).eq('estado', 'comprado').is('variante_de', null),
    listarUltimosItens(supabase, 8),
    listarFilaDeLeitura(supabase, 8),
    listarSeriesComFuros(supabase, 5),
    supabase.from('emprestimos').select('id', { count: 'exact', head: true }).is('devolvido_em', null).lt('devolver_ate', hoje),
    anoDoDestaque === null
      ? Promise.resolve({ count: 0 })
      : supabase.from('leituras').select('id', { count: 'exact', head: true }).gte('lido_em', `${anoDoDestaque}-01-01`).lte('lido_em', `${anoDoDestaque}-12-31`),
    supabase.from('perfis').select('apelido, nome_exibicao, avatar_url').eq('user_id', userId ?? '').maybeSingle(),
    // Os meus também vêm no feed: pede uma folga para sobrar 3 dos amigos. Falhou, o Início abre sem o cartão.
    carregarFeed(supabase, null, 12).catch(() => []),
  ])

  const naEstante = (totalComprados ?? 0) + (totalLidos ?? 0)
  const lidos = lidosPrincipais ?? 0
  const obrasNaEstante = (compradosPrincipais ?? 0) + lidos
  const capaMap = urlsDeCapas([...filaDeLeitura, ...ultimosItens].map((i) => i.capa_url))
  const capa = (url: string | null) => capaMap.get(url ?? '') ?? null

  const [proxima, ...restoDaFila] = filaDeLeitura
  const detalhes = proxima ? await detalhesDaProximaLeitura(supabase, proxima.id) : null
  const volume = rotuloDeVolume(proxima?.numero_volume ?? null)
  const tituloDaProxima = proxima && volume && !proxima.titulo.includes(volume) ? `${proxima.titulo} ${volume}` : (proxima?.titulo ?? '')
  const amigos = atividades.filter((p) => !p.proprio).slice(0, 3)
  const nome = nomeDaConta({ email, apelido: perfil?.apelido ?? null, nome: perfil?.nome_exibicao ?? null, avatarUrl: null })
  const atrasados = emprestimosAtrasados ?? 0
  const temDestaque = anoDoDestaque !== null && (leiturasDoAnoEmDestaque ?? 0) > 0
  const porcentagem = porcentagemLida(lidos, obrasNaEstante)

  return (
    <div className="flex flex-col gap-6">
      <ScrollRestore />

      <header className="-mt-1 flex items-center justify-between gap-3">
        <h1 className="flex min-w-0 flex-col">
          <span className="text-[13px] font-normal text-muted-foreground">{saudacao()},</span>
          <span className="truncate font-heading text-2xl leading-tight font-extrabold tracking-tight text-foreground lg:text-[32px]">{nome}</span>
        </h1>
        <div className="-mr-2 flex shrink-0 items-center lg:hidden">
          <Link href="/colecao" aria-label="Buscar na coleção" className="flex size-11 items-center justify-center rounded-full text-foreground">
            <Search className="size-5" aria-hidden />
          </Link>
          <Sino />
        </div>
      </header>

      <div className={cn('grid gap-4', proxima && 'lg:grid-cols-2')}>
        {proxima && detalhes && (
          <ProximaLeitura
            itemId={proxima.id}
            titulo={tituloDaProxima}
            capaUrl={capa(proxima.capa_url)}
            detalhe={[tempoNaFila(detalhes.dataAquisicao, hoje), detalhes.editora].filter(Boolean).join(' · ')}
          />
        )}

        <section aria-label="Resumo" className="flex flex-col justify-center gap-3 rounded-[18px] border border-border bg-card px-4 py-3.5">
          <div className="grid grid-cols-3">
            {[
              { valor: naEstante, rotulo: 'na estante', href: '/colecao?estado=comprado,lido', cor: 'text-foreground' },
              { valor: lidos, rotulo: 'lidos', href: '/colecao?estado=lido', cor: 'text-success-text' },
              { valor: totalDesejos ?? 0, rotulo: 'desejos', href: '/desejos', cor: 'text-warning-text' },
            ].map((n) => (
              <Link key={n.rotulo} href={n.href} className="flex min-h-11 flex-col border-l border-border pl-3.5 first:border-l-0 first:pl-0">
                <span className={cn('font-heading text-[26px] leading-none font-extrabold tabular-nums', n.cor)}>{n.valor}</span>
                <span className="mt-1 text-xs text-muted-foreground">{n.rotulo}</span>
              </Link>
            ))}
          </div>
          <div className="flex flex-col gap-1.5">
            <ProgressBar value={lidos} max={obrasNaEstante} label="Progresso de leitura" />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{porcentagem}% lido</span>
              <span>{compradosPrincipais ?? 0} na fila</span>
            </div>
          </div>
        </section>
      </div>

      {(atrasados > 0 || temDestaque) && (
        <div className="-mx-5 -my-2 flex gap-2 overflow-x-auto px-5 py-0.5 lg:mx-0 lg:px-0">
          {atrasados > 0 && (
            <Link href="/emprestimos" className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-warning/45 bg-warning/10 px-3.5 text-[13px] text-warning-text">
              <span aria-hidden className="size-1.5 rounded-full bg-warning" />
              {atrasados} {atrasados === 1 ? 'empréstimo atrasado' : 'empréstimos atrasados'}
            </Link>
          )}
          {temDestaque && (
            <Link href={`/estatisticas/ano?ano=${anoDoDestaque}`} className="flex h-11 shrink-0 items-center rounded-full border border-border bg-card px-3.5 text-[13px] text-foreground">
              Seu {anoDoDestaque} em HQ está pronto
            </Link>
          )}
        </div>
      )}

      {restoDaFila.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHeader titulo="Na fila de leitura" href="/colecao?estado=comprado" />
          <div className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 lg:mx-0 lg:px-0">
            {restoDaFila.map((item) => (
              <div key={item.id} className="w-28 shrink-0">
                <ItemCard item={item} capaUrl={capa(item.capa_url)} de="/" />
              </div>
            ))}
          </div>
        </section>
      )}

      {(amigos.length > 0 || seriesComFuros.length > 0) && (
        <div className={cn('grid gap-6', amigos.length > 0 && seriesComFuros.length > 0 && 'lg:grid-cols-2')}>
          {amigos.length > 0 && (
            <section className="flex min-w-0 flex-col gap-2.5">
              <SectionHeader titulo="Seus amigos" href="/feed" rotulo="Abrir feed" />
              <AmigosRecentes posts={amigos} />
            </section>
          )}

          {seriesComFuros.length > 0 && (
            <section className="flex min-w-0 flex-col gap-2.5">
              <SectionHeader titulo="Furos nas séries" href="/series" />
              <ul className="-mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1 lg:mx-0 lg:px-0">
                {seriesComFuros.map((serie) => (
                  <li key={serie.id} className="w-[168px] shrink-0">
                    <Link href={`/serie/${serie.id}`} className="flex h-full flex-col justify-between gap-2 rounded-[14px] border border-dashed border-warning/60 bg-warning/[0.06] p-3">
                      <span className="line-clamp-2 text-sm leading-tight font-semibold text-foreground">{serie.nome}</span>
                      <span aria-hidden className="flex gap-1">
                        {reguaDeFuros(serie.faltantes, serie.total).map((slot) => (
                          <span key={slot.numero} className={cn('h-7 w-5 rounded-[3px]', slot.falta ? 'border-[1.5px] border-dashed border-warning' : 'bg-border-strong')} />
                        ))}
                      </span>
                      <span className="text-xs text-warning-text">{textoFuros(serie.faltantes)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <section className="flex flex-col gap-3">
        <SectionHeader titulo="Chegaram agora" href="/colecao" />
        {ultimosItens.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum item adicionado ainda.</p>
        ) : (
          <div className={FAIXA_UMA_LINHA}>
            {ultimosItens.map((item, i) => (
              <div key={item.id} className={cn('min-w-0', classeDaPosicao(i))}>
                <ItemCard item={item} capaUrl={capa(item.capa_url)} de="/" />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
