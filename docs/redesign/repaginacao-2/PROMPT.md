# Prompt para o Claude Code

Abra o Claude Code na raiz do `hq-colection` e envie:

```
Leia AGENTS.md, depois docs/redesign/HANDOFF.md (redesign anterior, para
contexto) e docs/redesign/repaginacao-2/REPAGINACAO-2.md, que é a spec
desta rodada. As referências visuais estão em
docs/redesign/repaginacao-2/screens/*.dc.html (HTML com estilos inline;
use os valores de cor, tamanho e espaçamento de lá, mapeando para os
tokens do globals.css).

Escopo: navegação nova (bottom nav com Perfil, sidebar enxuta), página
/perfil, abas Itens/Séries/Desejos na Coleção, filtros unificados (folha
no celular, barra com popovers no desktop, também nos Desejos), Início
novo, Feed novo (celular e desktop) e a foto na leitura (4:5, capa do
volume sempre visível, lote com fotos, spoiler e o formulário de marcar
como lido).

Regras:
- Não mude regras de negócio, rotas existentes nem os params de URL dos
  filtros (filtros-url.ts continua a fonte da verdade).
- Tudo marcado [dado novo] ou [opcional — confirmar] na spec: NÃO
  implemente sem me perguntar. Faça uma lista dessas perguntas logo no
  plano, com a sua recomendação para cada uma.
- Lógica isolável vai em src/lib/ com teste em src/lib/__tests__/.
- Siga a ordem de PRs da seção 8, uma branch e um commit por etapa.

Antes de codar, me mostre o plano da etapa 1 (arquivos que vai criar ou
alterar) e as perguntas. Em cada etapa: implemente, confira em 390px e
1440px, rode lint e vitest e me mostre o resultado antes de commitar.
```
