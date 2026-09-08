# Visibilidade pública da Wiki

`WIKI_PUBLIC_ENABLED=false` é o padrão do backend, usando o mesmo parser booleano
das flags da Escala e do Passe Premium. Para reativar, definir `true` no ambiente e
reiniciar o backend; não é necessário alterar código ou reconstruir o frontend.
O navegador consulta `GET /api/codex/status` ao carregar a aplicação. Recarregue
a página depois de mudar a configuração. Falhas na consulta mantêm a Wiki oculta.

Com a flag desligada:

- Os menus compartilhado e do painel ocultam o link da Wiki.
- `/wiki`, `/wiki/:id` e o alias `/codex` redirecionam para `/`.
- `GET /api/codex/items` (incluindo busca e filtros) e
  `GET /api/codex/items/:id` retornam 404 antes de consultar o catálogo, salvo
  quando `X-Admin-Api-Key` contém uma chave administrativa ativa de um ADMIN ativo.
- Qualquer escopo de chave administrativa pode ler esses metadados compartilhados;
  os escopos das operações administrativas de escrita continuam inalterados.
- Respostas do catálogo usam `Cache-Control: private, no-store`; o status usa
  `no-store`. A presença de cookie de jogador não libera acesso.

Nenhuma tabela, importação, serviço de catálogo ou componente da Wiki foi removido.

## Investigação da Life Admin Tool Royal

As cópias locais inspecionadas usam autocomplete local, não a API pública da Wiki:

- Electron (`C:/life-admin-toolv2/life-admin-toolv2/main.js`): `item:search`
  consulta `itemMap`; `preload.js` expõe `searchItems` ao renderer.
- Python (`C:/life-admin-tool-python/web/python-bridge.js`): `searchItems`,
  `lookupItem` e `itemExists` consultam `window.ITEM_MAP`.
- Chamadas de configuração usam `X-Admin-Api-Key`. Permanecem intactas as rotas
  `/api/admin/battle-pass/*`, `/admin/battle-pass/*` e `/admin/rewards/*`, incluindo
  `/admin/rewards/tier-items`. As duas rotas GET de catálogo do Passe
  (`/api/admin/battle-pass/catalog` e `/admin/battle-pass/catalog`) são testadas
  com autenticação válida nos dois estados da flag.

Não foi identificada nessas cópias uma busca administrativa remota de itens para
Login Diário. A confirmação da versão efetivamente utilizada deve ser manual.
Clientes que consultem `/api/codex/items` podem continuar usando essa URL com sua
API key administrativa; nenhuma migração para uma nova rota é necessária.

## Validação manual após publicação

1. Com a flag ausente ou `false`, abrir `/wiki`, `/wiki/1` e `/codex`; verificar o
   redirecionamento e a ausência do link nos menus, inclusive autenticado como jogador.
2. Verificar busca de itens na Life Admin Tool Royal ao configurar Passe, Escala e
   Login Diário na versão em uso.
3. Se desejar validar a reativação, definir `true`, reiniciar o backend e recarregar
   o navegador; a Wiki e as consultas públicas voltam a responder.
