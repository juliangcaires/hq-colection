import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { CardSemanal } from '@/components/feed/card-semanal'
import { ColunaLateral } from '@/components/feed/coluna-lateral'
import { TelaDoFeed } from '@/components/feed/tela-do-feed'
import { FUSO_DO_APP, hojeIso } from '@/lib/datas'
import { carregarFeed, carregarOcultos, carregarResumoSemanal, TAMANHO_PAGINA_FEED } from '@/lib/feed'
import { capasDaSemana, fileiraDeAmigos, melhoresDaSemana, naSuaFilaENoFeed, type ItemDaFila } from '@/lib/feed-tela'
import { carregarListas } from '@/lib/listas'
import { lerTodasAsLinhas } from '@/lib/paginar'
import { urlsDeCapas } from '@/lib/supabase/capas'

export const metadata = { title: 'Feed' }

/** A coluna lateral ("Melhores da semana", "Na sua fila") olha mais que a primeira página do feed. */
const POSTS_DO_RESUMO = 60
const LISTA_RECENTE_MS = 14 * 86_400_000

type LinhaDaFila = { id: string; titulo: string; numero_volume: number | null; capa_url: string | null; serie: { nome: string } | null }

export default async function FeedPage() {
  const supabase = await createClient()
  const { data: claims } = await supabase.auth.getClaims()
  const userId = claims?.claims.sub

  const [posts, resumo, ocultos, { data: perfil }, listas, fila, { data: amizades }, { data: visita }] = await Promise.all([
    carregarFeed(supabase, null, POSTS_DO_RESUMO),
    carregarResumoSemanal(supabase),
    carregarOcultos(supabase),
    userId ? supabase.from('perfis').select('feed_ativo, apelido, avatar_url').eq('user_id', userId).maybeSingle() : Promise.resolve({ data: null }),
    // Listas e fila são extras: se falharem, o feed abre sem elas.
    carregarListas(supabase).catch(() => []),
    lerTodasAsLinhas<LinhaDaFila>((de, ate) =>
      supabase.from('itens').select('id, titulo, numero_volume, capa_url, serie:series(nome)').eq('estado', 'comprado').order('id').range(de, ate).returns<LinhaDaFila[]>()
    ).catch(() => [] as LinhaDaFila[]),
    supabase.rpc('amigos_listar'),
    // Separada de propósito: sem a coluna (0050), o resto do perfil continua vindo.
    userId ? supabase.from('perfis').select('feed_visto_em').eq('user_id', userId).maybeSingle() : Promise.resolve({ data: null }),
  ])
  const ativo = perfil?.feed_ativo === true

  const itensDaFila: ItemDaFila[] = fila.map((i) => ({
    id: i.id,
    titulo: i.titulo,
    serieNome: i.serie?.nome ?? null,
    numeroVolume: i.numero_volume === null ? null : Number(i.numero_volume),
    capaUrl: i.capa_url,
  }))
  const cruzados = naSuaFilaENoFeed(posts, itensDaFila)
  const capaMap = urlsDeCapas(cruzados.map((i) => i.capaUrl))
  const naFila = cruzados.map((i) => ({ ...i, capaUrl: capaMap.get(i.capaUrl ?? '') ?? null }))
  // eslint-disable-next-line react-hooks/purity -- componente de servidor: o "agora" é o do pedido
  const desde = Date.now() - LISTA_RECENTE_MS
  const recentes = listas.filter((l) => !l.proprio && Date.parse(l.atualizadaEm) >= desde && l.qtd > 0)
  type Amizade = { status: string; apelido: string | null; nome_exibicao: string | null; avatar_url: string | null }
  const amigos = fileiraDeAmigos(
    ((amizades ?? []) as Amizade[])
      .filter((a) => a.status === 'aceita' && a.apelido)
      .map((a) => ({ apelido: a.apelido!, nome: a.nome_exibicao, avatarUrl: a.avatar_url })),
    posts,
    visita?.feed_visto_em ?? null
  )

  return (
    <div className="mx-auto grid w-full gap-8 xl:grid-cols-[minmax(0,640px)_320px] xl:justify-center">
      <TelaDoFeed
        posts={posts.slice(0, TAMANHO_PAGINA_FEED)}
        ocultos={ocultos}
        listas={recentes}
        hoje={hojeIso(FUSO_DO_APP)}
        amigos={amigos}
        eu={perfil?.apelido ? { apelido: perfil.apelido, avatarUrl: perfil.avatar_url ?? null } : null}
        avisos={
          <>
            {resumo && <CardSemanal resumo={resumo} capas={capasDaSemana(posts)} className="xl:hidden" />}
            {!ativo && (
              <p className="rounded-2xl border border-border bg-card p-4 text-sm text-muted-foreground">
                Suas leituras não estão sendo compartilhadas. Para os amigos verem o que você lê, ligue o feed em{' '}
                <Link href="/configuracoes" className="font-medium text-foreground underline underline-offset-2">
                  Configurações
                </Link>
                .
              </p>
            )}
          </>
        }
      />
      <ColunaLateral resumo={resumo} melhores={melhoresDaSemana(posts)} naFila={naFila} />
    </div>
  )
}
