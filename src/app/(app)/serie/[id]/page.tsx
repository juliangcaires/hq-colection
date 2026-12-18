import { estaACaminho } from '@/lib/a-caminho'
import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { listarItens } from '@/lib/queries'
import { urlsDeCapas } from '@/lib/supabase/capas'
import { calcularVolumesFaltantes, serieEstaCompleta, serieEstaLida } from '@/lib/volumes'
import { uuidOuNull } from '@/lib/filtros-url'
import Image from 'next/image'
import { Badge } from '@/components/ui/badge'
import { SerieResumo } from '@/components/series/serie-resumo'
import { AdicionarVolumesDialog } from '@/components/series/adicionar-volumes-dialog'
import { BuscarCapasFaltantes } from '@/components/series/buscar-capas-faltantes'
import { CriarVolumesDialog } from '@/components/series/criar-volumes-dialog'
import { TipoBadge } from '@/components/ui/tipo-badge'
import { SerieProgress } from '@/components/series/serie-progress'
import { ProgressoDaSerieBarra } from '@/components/series/progresso-da-serie'
import { calcularProgressoDaSerie } from '@/lib/progresso-serie'
import { AvaliarSerie } from '@/components/series/avaliar-serie'
import { EditorDaFoto } from '@/components/itens/editor-da-foto'
import { urlDaFotoPropria } from '@/lib/foto-critica'
import { MarcarSerieLidaDialog } from '@/components/series/marcar-serie-lida-dialog'
import { VolumesGrid } from '@/components/series/volumes-grid'
import { AmigosDaObra } from '@/components/amigos/amigos-da-obra'
import { carregarSerieAmigos } from '@/lib/notas-amigos'
import { completarChaves } from '@/lib/obra-chaves'
import { BackButton } from '@/components/ui/back-button'
import { ScrollRestore } from '@/components/ui/scroll-restore'

const MAX_FALTANTES_EXIBIDOS = 30

export default async function SeriePage({ params }: { params: Promise<{ id: string }> }) {
  const id = uuidOuNull((await params).id)
  if (!id) notFound()
  const supabase = await createClient()

  const { data: serie, error: erroSerie } = await supabase
    .from('series')
    .select('*, serie_tags(tag_id)')
    .eq('id', id)
    .maybeSingle()

  // Falha real do banco não pode virar "não encontrada": vai para o error.tsx.
  if (erroSerie) throw new Error(erroSerie.message)
  if (!serie) notFound()

  const [itens, { data: allTags }] = await Promise.all([
    listarItens(supabase, { serieId: id }, { column: 'numero_volume', ascending: true }),
    supabase.from('tags').select('id, nome, tipo, cor').order('nome'),
  ])

  const capaMap = urlsDeCapas(itens.map((i) => i.capa_url)
  )

  await completarChaves(supabase)
  const { data: chaveRow } = await supabase.from('series').select('serie_chave').eq('id', id).maybeSingle()
  const amigos = await carregarSerieAmigos(supabase, chaveRow?.serie_chave ?? null).catch(() => [])

  const tagIds = (serie.serie_tags ?? []).map((st: { tag_id: string }) => st.tag_id)

  const volumesFaltantes = calcularVolumesFaltantes(itens, serie.total_volumes)
  const completa = serieEstaCompleta({
    totalVolumes: serie.total_volumes,
    temNumeracao: Boolean(serie.tem_numeracao),
    volumes: itens,
  })
  const lida = serieEstaLida(itens)
  const numerosOcupados = itens
    .map((i) => i.numero_volume)
    .filter((n): n is number => n !== null)
  // Variante (outra capa de um volume que já está aqui) conta 2 na estante, mas 1 na posse da série, em lidos e na
  // média: tudo abaixo usa `principais`. `estante` é o que aparece como "exemplares".
  const principais = itens.filter((i) => !i.variante_de)
  const variantes = itens.filter((i) => i.variante_de && i.estado !== 'desejo').length
  const progresso = calcularProgressoDaSerie(itens, serie.total_volumes)
  const desejados = itens.filter((i) => i.estado === 'desejo').length
  // "A caminho" (0038): comprado, ainda não chegou. Continua fora do progresso (é desejo no banco); no subtítulo
  // aparece à parte, não como "na lista de desejos".
  const aCaminho = itens.filter((i) => estaACaminho(i)).length
  const lidos = principais.filter((i) => i.estado === 'lido').length
  const notasAvaliadas = principais
    .filter((i) => i.estado === 'lido' && i.nota !== null)
    .map((i) => Number(i.nota))
  const mediaVolumes = notasAvaliadas.length > 0 ? notasAvaliadas.reduce((a, b) => a + b, 0) / notasAvaliadas.length : null
  const naFila = principais.filter((i) => i.estado === 'comprado').length
  const capaHero = itens.map((i) => capaMap.get(i.capa_url ?? '')).find(Boolean) ?? null
  const aMarcar = principais.filter((i) => i.estado !== 'desejo')
  const resumoMarcacao = {
    comprados: naFila,
    desejos: desejados,
    semCritica: aMarcar.filter((i) => !i.critica).length,
    comCritica: aMarcar.filter((i) => i.critica).length,
    comNota: aMarcar.filter((i) => i.nota !== null).length,
  }
  const semCapa = itens
    .filter((i) => !i.capa_url)
    .map((i) => ({ id: i.id, titulo: i.titulo, tipo: serie.tipo as 'hq' | 'manga' }))
  const faltantesExibidos = volumesFaltantes.slice(0, MAX_FALTANTES_EXIBIDOS)
  const faltantesOcultos = volumesFaltantes.length - faltantesExibidos.length

  return (
    <div className="flex flex-col gap-6">
      <ScrollRestore />
      <BackButton />
      <div className="flex gap-4 lg:gap-8">
        <div className="relative aspect-[2/3] w-[92px] shrink-0 overflow-hidden rounded-lg bg-card ring-1 ring-white/10 lg:w-[168px]">
          {capaHero && <Image unoptimized src={capaHero} alt="" fill sizes="168px" className="object-cover" />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <TipoBadge tipo={serie.tipo} />
            {serie.tem_numeracao && <span className="text-xs text-muted-foreground">numerada</span>}
            {!serie.em_publicacao && <Badge variant="secondary">encerrada</Badge>}
            {completa && <Badge variant="sucesso">completa</Badge>}
            {lida && <Badge variant="sucesso">série lida</Badge>}
          </div>
          <h1 className="font-heading text-[28px] leading-tight font-extrabold tracking-tight text-foreground lg:text-[44px]">
            {serie.nome}
          </h1>
          {(desejados > 0 || variantes > 0) && (
            <p className="text-sm text-muted-foreground">
              {/* O "tenho X de Y" fica na barra logo abaixo. Só os adquiridos contam lá, senão a conta não fecha
                  com os furos: um volume só desejado apareceria ao mesmo tempo como tido e faltante. */}
              {[
                desejados - aCaminho > 0 ? `${desejados - aCaminho} na lista de desejos` : null,
                aCaminho > 0 ? `${aCaminho} a caminho` : null,
                variantes > 0 ? `${variantes} ${variantes === 1 ? 'exemplar extra' : 'exemplares extras'} do mesmo volume (contam na estante, não no progresso)` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          <ProgressoDaSerieBarra progresso={progresso} />
          <SerieProgress lidos={lidos} naFila={naFila} faltando={volumesFaltantes.length} />
        </div>
      </div>

      {volumesFaltantes.length > 0 && (
        <div className="rounded-xl border border-warning/45 bg-warning/10 p-4">
          <p className="font-medium text-warning-text">
            {volumesFaltantes.length === 1 ? '1 furo na série' : `${volumesFaltantes.length} furos na série`}
          </p>
          <p className="text-sm text-warning-text">
            {volumesFaltantes.length === 1 ? 'Falta ' : 'Faltam '}
            {faltantesExibidos.map((n) => `#${n}`).join(', ')}
            {faltantesOcultos > 0 ? ` e mais ${faltantesOcultos}` : ''}
          </p>
        </div>
      )}

      {naFila > 0 && (
        <div>
        <MarcarSerieLidaDialog
          serieId={id}
          serieNome={serie.nome}
          resumo={resumoMarcacao}
          temNumeracao={Boolean(serie.tem_numeracao)}
          furos={volumesFaltantes}
          temFoto={Boolean(serie.critica_foto)}
          criticaPrivada={Boolean(serie.critica_privada)}
        />
        </div>
      )}

      {/* key: depois de salvar/marcar como lida, os campos recomeçam dos valores do banco
          (useState só lê a prop na montagem; sem isso a tela ficava com o valor antigo). */}
      <AvaliarSerie
        key={JSON.stringify([serie.nota, serie.critica, lidos, notasAvaliadas.length])}
        serieId={id}
        notaAtual={serie.nota === null ? null : Number(serie.nota)}
        criticaAtual={serie.critica}
        media={mediaVolumes}
        avaliados={notasAvaliadas.length}
        lidos={lidos}
        lidosSemCritica={principais.filter((i) => i.estado === 'lido' && !i.critica).length}
        lidosComCritica={principais.filter((i) => i.estado === 'lido' && i.critica).length}
      >
        {/* A foto é da leitura: aparece com volume lido (ou se já houver uma, para poder tirar). */}
        {(lidos > 0 || serie.critica_foto) && (
          <EditorDaFoto
            key={JSON.stringify([serie.critica_foto, serie.critica_foto_spoiler])}
            alvo={{ tipo: 'serie', id }}
            fotoAtual={urlDaFotoPropria(serie.critica_foto)}
            spoilerAtual={serie.critica_foto_spoiler === true}
            aviso={serie.critica_privada ? 'Crítica privada: a foto fica salva, mas não aparece no feed.' : null}
          />
        )}
      </AvaliarSerie>

      <AmigosDaObra avaliacoes={amigos} rotulo="série" />

      {/* O formulário só existe dentro do modal "Editar" e remonta a cada abertura, com os valores do banco. */}
      <SerieResumo serie={{ ...serie, tagIds }} allTags={allTags ?? []} />

      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-heading text-sm font-semibold text-foreground/90">Volumes</h2>
          <div className="flex flex-wrap items-center gap-2">
            <BuscarCapasFaltantes itens={semCapa} />
            <CriarVolumesDialog
              serieId={id}
              serieNome={serie.nome}
              temNumeracao={Boolean(serie.tem_numeracao)}
              numerosOcupados={numerosOcupados}
              faltantes={volumesFaltantes}
            />
            <AdicionarVolumesDialog
              serieId={id}
              serieNome={serie.nome}
              temNumeracao={Boolean(serie.tem_numeracao)}
              numerosOcupados={numerosOcupados}
              tags={allTags ?? []}
            />
          </div>
        </div>
        {itens.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhum volume desta série na sua coleção ainda. Use &ldquo;Criar volumes&rdquo; para
            registrar o que você comprou, ou &ldquo;Adicionar volumes&rdquo; para agrupar itens que
            já estão na coleção.
          </p>
        ) : (
          <VolumesGrid
            serieId={id}
            itens={itens}
            capas={Array.from(capaMap.entries())}
            faltantes={volumesFaltantes}
          />
        )}
      </div>
    </div>
  )
}
