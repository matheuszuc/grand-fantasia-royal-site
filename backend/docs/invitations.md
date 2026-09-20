# Sistema de convites

- Cada usuario tem no maximo um codigo opaco aleatorio; o codigo nao incorpora nome, e-mail ou ID.
- Uma conta convidada so pode ter um vinculo de convite.
- O vinculo e preservado desde o cadastro, mas contagens, detalhes administrativos e snapshots consideram apenas convidados com `User.status = active`. Contas pendentes passam a aparecer automaticamente assim que o fluxo de confirmacao as ativa; nao ha reprocessamento nem alteracao no registro de convite.
- O cron roda por padrao as 00:05 em `America/Sao_Paulo` e fecha o dia anterior.
- XP e Gold sao somados entre todos os personagens ativos da conta. Aumento contra o snapshot do dia anterior conta como atividade.
- Missoes concluidas (detectadas via polling em `mission-state-cron.service.ts`) geram eventos deduplicados de atividade mesmo quando o Passe de Batalha nao concede XP.
- Cinco dias consecutivos marcam o convite como validado. Um dia inativo ou uma lacuna de snapshots zera o streak; a validacao ja atingida e permanente.
- Nenhuma recompensa, entrega ou notificacao e automatica.

## Limitacoes conhecidas

Nao foi encontrada no codigo ou nos artefatos locais uma tabela confiavel de conclusao de dungeon. O banco GF configurado para desenvolvimento estava offline durante a investigacao, portanto dungeon nao entra no criterio inicial; XP, Gold e missao entram.

A regra de Discord unico e o vinculo unico de conta do jogo impedem reutilizar a mesma identidade nesses dois sistemas. Ainda assim, uma pessoa com outro Discord e outra conta de jogo pode criar outra identidade; sem um identificador civil confiavel, bloquear isso automaticamente produziria falsos positivos. A consulta administrativa existe para revisao manual e nao ha recompensa automatica.
