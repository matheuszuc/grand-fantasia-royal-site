# Corre??es de seguran?a ? 23/09/2026

Escopo autorizado: **SEC-01 a SEC-10 e SEC-13**. Os IDs **SEC-11 e SEC-12 foram preservados**, conforme solicitado.

## Resultado por ID

| ID | Corre??o aplicada | Evid?ncia/arquivo principal |
| --- | --- | --- |
| SEC-01 | A API emite `Cache-Control: private, no-store` e `Pragma: no-cache`, inclusive em erros. | `backend/src/app.ts` |
| SEC-02 | O serializador dos logs de requisi??o omite a query string e os cabe?alhos sens?veis. O tratamento de 404 tamb?m evita registrar a URL completa. | `backend/src/app.ts` |
| SEC-03 | IPs e identificadores de requisi??o passam a usar HMAC-SHA256, com chave de seguran?a e separa??o de dom?nio. Tokens aleat?rios continuam usando SHA-256. | `backend/src/modules/security/token.service.ts` |
| SEC-04 | Reservas de login expiram em 48 horas. Cadastro novo pode recuperar um nome expirado; retomada exige a senha correta e respeita reservas de outras contas. A reten??o remove at? 500 reservas vencidas por execu??o. Recupera??o de senha continua dispon?vel ap?s essa remo??o. | `password-synchronization.service.ts`, `auth.service.ts`, `data-retention.service.ts` |
| SEC-05 | Resumos financeiros s?o agregados no PostgreSQL; transa??es usam LIMIT/OFFSET e contagem separada. Relat?rios de pacotes limitam a resposta a 1.000 produtos, rejeitando excesso sem apresentar totais parciais. Not?cias, v?deos e p?ginas de ranking t?m teto de 1.000 p?ginas. O ranking busca apenas os baselines relevantes, compartilha leituras simult?neas, limita-as a quatro e usa cache de 10 segundos com at? 100 entradas. | `finance.service.ts`, m?dulos `discord-content` e `ranking` |
| SEC-06 | Cadastro novo, e-mail existente, nome indispon?vel e falha no envio de confirma??o recebem o mesmo status, corpo e comportamento de cookies. A autoriza??o tempor?ria do Discord ? emitida somente ap?s prova de posse do e-mail; o frontend acompanha a nova ordem. | `auth.controller.ts`, `auth.service.ts`, `VerifyEmail.tsx`, `RegisterDiscord.tsx` |
| SEC-07 | A satura??o dos 10.000 contadores n?o expulsa restri??es vigentes: novas identidades s?o recusadas at? haver espa?o. Contadores s? expiram ao final da pr?pria janela. | `rate-limit.ts` |
| SEC-08 | A cota hor?ria considera todos os tokens emitidos, inclusive os usados, substitu?dos ou invalidados por falha de entrega. Consulta e emiss?o s?o serializadas por usu?rio numa transa??o; retomada do cadastro n?o ignora a cota. | `auth.service.ts` |
| SEC-09 | A sincroniza??o mant?m o bloqueio do usu?rio durante o COMMIT do site e eventual compensa??o do jogo. Em erro de confirma??o do COMMIT, consulta a senha persistida antes de decidir restaurar o jogo, evitando desfazer uma altera??o j? confirmada. | `password-synchronization.service.ts` |
| SEC-10 | Emiss?o da sess?o e atualiza??o do ?ltimo login s?o transacionais e usam o mesmo bloqueio da troca de senha. O hash autenticado ? comparado novamente com o hash atual antes de emitir a sess?o. | `auth.service.ts`, m?dulos `sessions` |
| SEC-11 | **Sem altera??o:** compatibilidade de senha MD5 do jogo. | `game-account.service.ts` permanece sem diff. |
| SEC-12 | **Sem altera??o:** pol?tica de Premium ap?s estorno. | `orders.service.ts` permanece sem diff. |
| SEC-13 | ACLs de `.env`, `backend/.env` e `discord-content-bot/.env` protegidas contra heran?a ampla; removidos acessos dos grupos Everyone, Authenticated Users e Users. Preservados propriet?rio, administradores, SYSTEM e permiss?es espec?ficas existentes do ambiente. | `scripts/protect-local-secrets.ps1` e verifica??o local das ACLs |

Os nomes de arquivo abreviados na tabela est?o em `backend/src/modules/`, salvo os componentes de frontend em `src/pages/`.

## Valida??o executada

- **Backend: 364/364 testes** aprovados na su?te completa, com PostgreSQL tempor?rio exclusivo de testes.
- **Regress?es finais: 16/16** aprovadas ap?s a ?ltima revis?o, incluindo expira??o e disputa de reservas, pagina??o financeira, preserva??o do filtro BRL, concorr?ncia de envio de e-mail, satura??o do rate limit, COMMIT recusado/confirmado com resposta perdida e login com hash antigo.
- **Frontend: 56/56 testes** aprovados.
- Checagens TypeScript do frontend e backend aprovadas.
- Build de produ??o do frontend aprovado.
- `git diff --check` sem erros.
- ACLs dos dois arquivos do achado SEC-13 verificadas: heran?a protegida e **zero regras Allow** para os tr?s grupos amplos acima.
- Ajustados os testes antigos que ainda esperavam reCAPTCHA v3 ou o cabe?alho anterior de cache. A implementa??o do reCAPTCHA n?o foi modificada.

O PostgreSQL de teste foi criado em diret?rio tempor?rio e escutou apenas em `127.0.0.1:55432`, com as credenciais exclusivas de `.env.test`. Ao final, o servidor foi encerrado e seus diret?rios e scripts tempor?rios foram removidos. Nenhum banco de produ??o ou do jogo foi usado para testes. Os cen?rios do jogo foram simulados. A falha de COMMIT foi injetada no limite da transa??o, sem interromper bancos reais.

Para executar somente as novas regress?es em PowerShell, com o banco de testes dispon?vel:

```powershell
$env:ROYAL_TEST_FILTER = 'audit-2026-09-23'
npm.cmd test --prefix backend
Remove-Item Env:ROYAL_TEST_FILTER
```

## Alcance das mudan?as

- O c?digo est? no workspace; **n?o houve deploy**. N?o h? migration nova de esquema a aplicar. As ACLs s?o uma corre??o local do Windows e n?o s?o transportadas pelo Git; o script permite reaplic?-las onde necess?rio.
- O `.env.test`, pertencente ? conta do ambiente restrito, n?o teve a ACL modificada. Ele n?o era um dos dois arquivos do achado SEC-13.
- Logs antigos e hashes de IP j? persistidos n?o foram reescritos nem apagados. As novas grava??es usam a prote??o corrigida; dados hist?ricos seguem a reten??o existente.
- O rate limit em mem?ria mant?m a premissa j? documentada de uma inst?ncia. Escala horizontal requer armazenamento compartilhado dos contadores.
- A corre??o SEC-09 cobre falhas no COMMIT e sua confirma??o enquanto o processo consegue reconciliar o estado. N?o transforma bancos independentes em uma transa??o distribu?da: perda total de conectividade ou encerramento do processo durante uma escrita externa ainda requer recupera??o operacional. O fluxo usa duas conex?es Prisma simult?neas; a configura??o local usa o limite padr?o do pool.
- A uniformiza??o SEC-06 foi validada para status, corpo e cookies; n?o constitui demonstra??o de indistinguibilidade temporal sob todas as condi??es de rede e entrega de e-mail.

A auditoria original em `SECURITY-AUDIT-2026-09-23.md` foi preservada como registro do estado anterior.
