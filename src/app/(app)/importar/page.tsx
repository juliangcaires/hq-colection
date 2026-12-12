import { ExportarColecao } from '@/components/importar/exportar-colecao'
import { ImportarUploader } from '@/components/importar/importar-uploader'
import { ScrollRestore } from '@/components/ui/scroll-restore'

export default function ImportarPage() {
  return (
    <div className="flex flex-col gap-6">
      <ScrollRestore />
      <div>
        <h1 className="font-heading text-[28px] font-extrabold tracking-tight text-foreground">Importar e exportar</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Suba um CSV já revisado (vindo do Notion ou de fotos das prateleiras analisadas por IA).
          Colunas aceitas: <code>titulo, serie, numero_volume, tipo, estado, editora, universo,
          personagem, selo, autor, isbn, tags_extra, critica, nota, lido_em, pedido_em, previsao_chegada, capa_variante, id</code>. Rodar o mesmo arquivo duas
          vezes não duplica nada — itens com a mesma série+número (ou mesmo título avulso) são
          ignorados na segunda vez. Linha com <code>id</code> (ou ISBN de um item seu) atualiza esse item.
          <code>isbn</code> é validado (dígito verificador) e guardado como ISBN-13. <code>tipo</code>: hq ou manga (aceita &quot;Mangá&quot;);{' '}
          <code>estado</code>: desejo, comprado ou lido (vazio = comprado); um desejo com <code>pedido_em</code> está
          &quot;a caminho&quot; (comprado, ainda não chegou), com <code>previsao_chegada</code> opcional; <code>numero_volume</code>
          aceita vírgula (1,5); <code>capa_variante</code>: &quot;sim&quot; ou o nome da capa (ex.: Capa Jim Lee) marca, &quot;não&quot;
          desmarca, vazio não mexe. Linhas com valor desconhecido são recusadas e listadas no resumo, em
          vez de importadas com um palpite.
        </p>
      </div>
      <ExportarColecao />
      <ImportarUploader />
    </div>
  )
}
