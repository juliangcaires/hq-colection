# Repaginação 2 — Início, Coleção/filtros, Perfil e Feed

Continuação do redesign de `docs/redesign/HANDOFF.md`. As referências visuais estão em `docs/redesign/repaginacao-2/screens/*.dc.html` (mesmo formato das telas anteriores: HTML com os estilos inline, valores exatos de cor, tamanho e espaçamento). Os dados nas telas (títulos, números, amigos) são de exemplo.

> Antes de escrever código: leia `AGENTS.md` (Next 16.4; a doc da versão instalada está em `node_modules/next/dist/docs/`).

## 0. Regras

- Mesmas regras do HANDOFF anterior: tokens de `globals.css`, componentes de `src/components/ui`, ícones `lucide-react`, Bricolage (`font-heading`) + IBM Plex (`font-sans`), mobile-first, capas `aspect-[2/3]`, alvos de toque ≥ 44px, texto escuro sobre violeta/âmbar/verde.
- **Não mudar regras de negócio** sem pedido. Onde a tela pede dado ou comportamento que não existe, está marcado **[dado novo]** ou **[opcional — confirmar]**: pergunte antes de implementar.
- Lógica nova que dá para isolar (agrupamento, contagens, textos) vai em `src/lib/` com teste em `src/lib/__tests__/`.

## 1. Navegação (todas as telas)

Referências: barra de baixo em todas as telas de celular; sidebar em `DesktopColecao.dc.html` / `DesktopFeed.dc.html`.

- **Bottom nav (< lg)**: Início · Coleção · [+] · Feed · Perfil. A aba Perfil mostra o avatar 26px. **Séries e Desejos saem da barra** e viram abas dentro da Coleção (item 3).
- **Header mobile**: o avatar/AccountSheet some (o Perfil assume esse papel). Ficam busca e sino.
- **Sidebar (≥ lg)**: logo, "+ Adicionar item", grupo principal (Início, Feed com contador, Coleção, Notificações), grupo "Você" (Perfil, Diário, Estatísticas, Listas, Amigos), rodapé com avatar + nome + "Ver perfil e ajustes" → `/perfil`. Ranking, Empréstimos, Tags, Importar e Configurações passam a ser acessados pelo Perfil.
- `src/lib/nav.ts`: manter `estaAtivo`; `/series`, `/serie/*` e `/desejos` acendem **Coleção**; `/perfil` (e as páginas que saem do Perfil: diário, estatísticas, ranking, listas, amigos, empréstimos, tags, importar, configurações) acendem **Perfil** na bottom nav.
- `AccountSheet` deixa de ser usado; pode ser removido depois que o Perfil estiver no ar.

## 2. Início — `(app)/page.tsx` (`Main.dc.html`)

- Header: "Boa tarde," (saudação pela hora no `FUSO_DO_APP`) + nome (`nome_exibicao`, senão apelido) em `font-heading`; à direita busca e sino.
- **Card "Próxima leitura"**: o primeiro item de `listarFilaDeLeitura` em destaque (capa 96px, título, "Na fila há N dias · Editora"), botão "Li hoje" (verde, abre o fluxo atual de marcar como lido para esse item) e botão quadrado de dado que abre o **"Não sei o que ler"** existente. O botão grande atual do "Não sei o que ler" sai da tela.
  - "Na fila há N dias" usa a data de aquisição se existir; se não houver dado confiável, mostrar só a editora. **[dado novo — confirmar]**
- **Card de resumo único**: na estante / lidos (verde) / desejos (âmbar) em 3 colunas com divisória + barra de progresso e legenda "57% lido · 106 na fila". Substitui os `StatTile` + seção "Progresso de leitura". Cada número é link (coleção filtrada).
- **Avisos como pílulas** em uma linha com scroll: empréstimos atrasados (âmbar) e "Seu ANO em HQ está pronto". Mesmas condições de hoje.
- "Na fila de leitura": carrossel horizontal (cards 112px) a partir do 2º item da fila.
- **"Seus amigos"** — card com as 3 últimas atividades do feed (avatar, "Ana leu Sandman #3 · ★ 4,5", tempo, miniatura da capa) + link "Abrir feed". Reaproveitar `carregarFeed(supabase, null, 3)`. Só aparece se houver posts.
- **"Furos nas séries"**: cards horizontais 168px com borda tracejada âmbar, nome, mini-régua de 5 slots (cheio = tem, tracejado = falta) e o texto atual de `textoFuros`.
- "Chegaram agora": grade de 4 capas (igual hoje).

## 3. Coleção com abas — `(app)/colecao`, `series`, `desejos` (`Colecao.dc.html`)

- Cabeçalho: "Coleção" + contagem ("132 de 248"); abaixo, **abas Itens · Séries · Desejos** (links, sublinhado violeta na ativa; Desejos com contagem âmbar). As rotas `/colecao`, `/series` e `/desejos` continuam; as abas são só navegação compartilhada (layout ou componente `AbasDaColecao`).
- Mobile: busca (h-46, `bg-surface-2`) + **botão quadrado de filtros** com badge do número de filtros ativos → abre a folha de filtros (item 4).
- Abaixo, **só os filtros ativos** como chips removíveis ("Estado Comprado ✕", "Editora Panini, JBC ✕", "Mangá ✕").
- Linha com **ordenação** ("Mais recentes", abre menu) e o toggle **Grade / Agrupar por série** (substitui o botão "Agrupar por série"). **A Coleção hoje não tem ordenação**: as opções e a mudança em `listarItensPagina` são **[opcional — confirmar]**; até lá, mostrar só o toggle.
- "Li hoje" continua acessível (pode ir para o menu da ordenação ou ficar ao lado do título).

## 4. Filtros

### Celular — folha (`Filtros.dc.html`)
Bottom sheet (componente `Sheet` existente), título "Filtros" + "Limpar tudo":
- **Tipo**: segmented Todos / HQ / Mangá.
- **Estado**: chips multi-seleção (Desejo tracejado âmbar, A caminho, Comprado, Lido); selecionado = `bg-primary` com ✓.
- **Editora**: as 5 mais usadas como chips + "Ver as N" (abre a lista completa com busca, o `Command` do `OpcaoFilter`).
- **Mais filtros**: linhas 46px com valor atual à direita e chevron — Série, Autor, Personagem, "Arco, selo e universo", Outras tags, "Sem capa / sem ISBN". Cada uma abre a seleção correspondente (com o modo "qualquer/todas" que já existe).
- Rodapé fixo: botão "Ver N itens".
- **A URL continua sendo a fonte da verdade** (`filtros-url.ts`, mesmos params). A folha pode aplicar na hora (como hoje) ou só no "Ver N itens"; se for no botão, o "N" precisa de uma contagem prévia **[confirmar]** — a opção simples é aplicar na hora e o botão só fechar.

### Desktop — barra (`DesktopColecao.dc.html`)
- Linha 1: busca (420px) + segmented de tipo; à direita ordenação + Grade/Por série.
- Linha 2: **um botão por filtro** (Estado, Editora, Série, Autor, "+ Mais filtros"). Ativo: borda/fundo violeta e rótulo com valor ("Estado: Comprado", "Editora: 2"). Clique abre **popover** com busca, checkboxes com **contagem por opção** e "Limpar / Aplicar". Depois: "132 de 248 itens" e "Limpar filtros".
- Contagem por opção no popover é **[dado novo — opcional]**.
- Grade passa a 8 colunas (`repeat(auto-fill,minmax(120px,1fr))` serve).
- **Desejos** usa o mesmo padrão (hoje tem o próprio popover em `desejos-filtros.tsx`): unificar num componente só de barra/folha de filtros reaproveitado por Coleção e Desejos.

## 5. Perfil — nova rota `/perfil` (`Perfil.dc.html`)

Página do próprio usuário, no lugar do menu da conta:
- Faixa decorativa de capas no topo (6 capas reais recentes, girada, opacidade .45, `aria-hidden`); botões redondos Compartilhar (link público de `configuracao-link`) e Configurações.
- Avatar 84px, nome, "@apelido · coleciona desde AAAA" (ano do primeiro item **[dado novo]**).
- Botões "Editar perfil" (abre `ConfiguracaoPerfil` — pode ser `/configuracoes#perfil`) e **"Ver como amigo"** (mostra a vitrine como os amigos veem, reaproveitando os componentes de `vitrine/` com o escopo do próprio usuário) **[opcional — confirmar]**.
- Números: itens · lidos · séries · amigos.
- **Favoritos**: `FaixaFavoritos` com o link "Trocar" → configuração de favoritos.
- **Card "Seu ANO em HQ"**: total de leituras do ano, mês mais ativo, série mais lida e mini-gráfico de barras por mês → `/estatisticas/ano`. Reaproveitar `lib/estatisticas*`.
- **Lidos recentemente**: carrossel com as últimas leituras e estrelas → link "Diário".
- **Atalhos** (grade 3×2): Diário, Estatísticas, Ranking, Listas, Amigos, Empréstimos.
- Lista: Tags, Importar e exportar, Configurações, "Sair da conta" (form `signOut`).

## 6. Feed — `(app)/feed` (`Feed.dc.html`, `DesktopFeed.dc.html`)

- Título "Feed" + sino.
- **Fileira de amigos** (avatares 60px): anel violeta em quem tem post novo desde a última visita; tocar filtra o feed por aquela pessoa. "Você" primeiro. **[dado novo]**: "última visita ao feed" por usuário (coluna em `perfis` ou tabela pequena) para o anel; o filtro por amigo também é novo.
- Segmented **Tudo / Com crítica / Só eu** — filtro do feed **[novo — pode ser no cliente sobre a página carregada ou um param no `feed_listar`; confirmar]**.
- **"Sua semana"** compacto: duas linhas ("Você leu 4 volumes. Seus amigos, 11." + destaque) com 3 capas sobrepostas. Mesmo dado de `carregarResumoSemanal`.
- Posts **agrupados por dia** ("Hoje", "Ontem", data).
- **Post de leitura**: capa 104px com a nota num selo dourado (`--melhor-da-serie`) sobreposto no canto; avatar 28px + "Ana leu · 2 h"; título; crítica em citação; rodapé com a reação principal + contagem, pílulas das outras reações mais usadas (ex.: "POW 2") e "N comentários". Reaproveitar `Reacoes`/`InteracaoDoItem` — muda só a apresentação. "Tirar do feed" continua no post próprio (pode ir para um menu "⋯").
- **Post de lote**: capas em leque (até 5, giradas −10° a 10°), "Berserk #6 a #10", "5 volumes · média ★ 4,6", "Ver notas de cada volume" (expande a lista que já existe em `LoteDoFeed`).
- **Lista nova de amigo** como card tracejado pequeno **[dado novo — hoje o feed só tem leituras; confirmar]**.
- **Desktop**: coluna do feed com 640px + coluna lateral de 320px com "Sua semana" (seus × amigos com barra), "Melhores da semana" (top 3 notas dos amigos na semana) e "Na sua fila e no feed" (itens da sua fila que amigos leram) **[dados novos — os dois últimos; confirmar]**, e o link "O que meus amigos veem de mim". Comentários podem abrir dentro do card.

## 7. Foto na leitura (`FeedFoto.dc.html`, `DesktopFeedFoto.dc.html`, `AnexarFoto.dc.html`)

Complementa o que já existe (0043/0044/0048: `FotoDaCritica`, `CampoFotoDaCritica`, `foto-critica*.ts`).

- **Proporção**: hoje a foto é exibida e prevista em `aspect-[4/3]`, o que corta fotos em pé (capas). Passar a **4:5** no feed e no campo do formulário (`object-cover`). Não muda o processamento/limites em `foto-critica.ts`.
- **Post com foto (celular)**: a foto ocupa a largura toda do post (4:5), com "Toque para ampliar" (abre em tela cheia — **[novo]**, um `Dialog` com a imagem inteira, `object-contain`). **A capa oficial do volume continua aparecendo**: miniatura 76×114 sobreposta à borda inferior da foto (`-mt-12`, anel da cor do card), com título e "Capa do volume · foto da Ana acima" ao lado. Nota no selo dourado no header.
- **Post com foto (desktop)**: card em duas colunas — foto 320×400 à esquerda com botão "Ampliar"; à direita autor, capa 56×84 + título + estrelas, crítica e rodapé de reações.
- **Lote com fotos**: fileira com as capas de todos os volumes (#6…#10) + "N fotos"; abaixo as fotos de cada volume com o selo do número. Celular: carrossel com scroll-snap e indicador de pontos. Desktop: grade de 2 colunas.
- **Spoiler**: a capa do volume fica visível; a foto aparece como bloco borrado com "Foto com spoiler"; a crítica fica oculta; um único botão "Ver crítica e foto" revela as duas. O autor vê normal (regra atual).
- **Marcar como lido** (`marcar-lido-dialog.tsx` e o fluxo do "Li hoje"): ordem Nota → Crítica → Foto → opções. Bloco da foto: prévia 4:5 com ✕ para remover, "Trocar foto", "Ajustar corte" **[opcional — confirmar; hoje não existe recorte]** e a legenda "Sai no feed em pé (4:5), do jeito que está aqui". Opções como linhas com checkbox: "Tem spoiler — Crítica e foto ficam borradas para os amigos" e "Leitura antiga — Não publicar no feed" (0047). Botão verde "Marcar como lido e publicar" (vira "Marcar como lido" quando "Leitura antiga" está marcado).

## 8. Ordem sugerida de PRs

1. Navegação nova (bottom nav, sidebar, `nav.ts`) + rota `/perfil` (só com o que já tem dado).
2. Abas da Coleção + barra/folha de filtros unificada (Coleção e Desejos).
3. Início.
4. Feed (visual + agrupamento por dia), depois os itens **[dado novo]** aprovados.
5. Foto na leitura (4:5, capa junto, lote, spoiler, formulário).
