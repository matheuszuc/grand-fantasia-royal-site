# Política de Privacidade — GF Royal

> **Versão para revisão humana — 10 de setembro de 2026.** Este documento foi revisado a partir do código atual e ainda depende de revisão jurídica antes da publicação oficial. A operação do site em produção não substitui essa revisão.

## 1. Quem trata os dados

O GF Royal é o responsável pelas decisões sobre o tratamento de dados pessoais realizado pelo portal, pelo painel do jogador e pelos serviços associados ao servidor.

- **Nome do projeto:** GF Royal
- **Domínio do portal em produção:** https://gfroyal.com
- **Razão Social:** Alisson Gomes de Santana
- **CNPJ:** 67.593.966/0001-50
- **Contato de privacidade:** **gfroyal2@gmail.com**

## 2. A quem e a que esta política se aplica

Esta política se aplica ao portal GF Royal, à conta do site, à conta vinculada do jogo, à loja de Royal Coin, às recompensas, ao Passe de Batalha, ao Login Diário, aos convites, ao Hall da Fama e à integração opcional ou exigida pelo fluxo de cadastro com o Discord.

Ela não substitui as políticas próprias de fornecedores externos, como Woovi (OpenPix), Resend, Discord, Google ou YouTube. A Woovi é o único provedor de pagamentos ativo no código; registros históricos de provedores descontinuados podem continuar no histórico financeiro.

## 3. Dados tratados pelo GF Royal

### 3.1. Cadastro e conta

O cadastro utiliza e armazena:

- identificador interno da conta;
- nome de usuário, que atualmente também é usado como login da conta do jogo;
- e-mail original e sua versão normalizada;
- hash da senha do site;
- função da conta, como usuário ou administrador;
- situação da conta, como pendente, ativa, suspensa ou marcada como excluída;
- data de verificação do e-mail;
- data e hora do aceite dos Termos e da Política no cadastro (`termsAcceptedAt`); o código não registra uma versão específica dos documentos aceitos;
- contagem de falhas de login, bloqueio temporário e data do último login;
- datas de criação e atualização.

A senha do site é armazenada como hash **Argon2id**, e não em texto puro. Para compatibilidade com a infraestrutura legada do jogo, também é gerado um hash MD5 separado, gravado nos bancos do jogo. Antes da confirmação do e-mail, esse hash do jogo fica temporariamente cifrado com AES-256-GCM no banco do site e é removido dessa tabela temporária após a ativação bem-sucedida.

### 3.2. Verificação de e-mail e recuperação de senha

O sistema armazena somente hashes dos tokens e códigos de verificação ou recuperação, além de:

- conta e e-mail de destino;
- validade, uso e quantidade de tentativas do código;
- hash do endereço IP e, em alguns fluxos, hash do identificador do navegador;
- datas de criação e utilização.

Os links e códigos em formato legível são enviados ao e-mail e não são armazenados dessa forma nas tabelas de tokens.

### 3.3. Conta e atividade no jogo

O portal e os bancos do jogo tratam:

- login da conta do jogo e identificador interno dessa conta;
- estado e datas de vínculo e verificação;
- hashes de senha exigidos pela infraestrutura do jogo;
- nomes e identificadores de personagens;
- classe do personagem;
- experiência e ouro totais usados na medição de atividade de convites;
- participações, vitórias, derrotas, MVPs e pontuação de Arena;
- pontos de prestígio/fama;
- situação de banimento da conta do jogo;
- saldo/créditos e itens entregues no jogo.

Parte desses dados é lida diretamente dos bancos do jogo para exibir o Hall da Fama, calcular atividade, conceder progresso e realizar entregas. Nomes de personagens e estatísticas do Hall da Fama, incluindo Ranking Royal e Ascensão, são exibidos publicamente. Também são usados contadores de abandono e valores de referência por personagem para calcular a classificação da temporada sem alterar os contadores originais do jogo.

### 3.4. Discord

Quando uma conta Discord é vinculada por OAuth com o escopo `identify`, o GF Royal armazena:

- ID da conta Discord;
- nome de usuário;
- nome global de exibição;
- identificador do avatar;
- data do vínculo.

O GF Royal não armazena no banco os tokens de acesso ou renovação recebidos durante o OAuth. O usuário pode desconectar o Discord pelo painel; essa ação limpa os campos acima. A equipe administrativa também possui uma função de desvínculo.

Separadamente, o bot editorial replica conteúdo de canais configurados do Discord. Para notícias, são armazenados ID da mensagem, categoria, idioma, título, descrição, imagem, link da mensagem e data de publicação. Para vídeos, são armazenados ID da mensagem, URL do YouTube, descrição, link da mensagem e data. Esses registros não possuem relação com a conta de usuário do site, embora o conteúdo publicado no canal possa conter informações escolhidas por seus autores.

### 3.5. CPF ainda solicitado pela interface

A tela atual da Loja ainda exige um CPF de 11 dígitos: ele fica temporariamente no formulário do navegador e é enviado ao backend em `cpfCnpj`. A API aceita esse campo de forma opcional, por compatibilidade, inclusive CNPJ de 14 dígitos quando informado por um cliente da API.

**A integração atual não repassa CPF, nome ou e-mail à Woovi na criação da cobrança Pix simples.** O corpo enviado ao provedor contém somente o valor em centavos e o identificador do pedido (`value` e `correlationID`). A integração ativa não envia dados ao Banco Inter.

Não foi encontrado armazenamento do CPF em formato legível nas colunas, JSONs ou pontos explícitos de log auditados. Quando fornecido, ele integra o corpo usado no hash SHA-256 da requisição, persistido para detectar reenvios divergentes por idempotência. Esse hash não deve ser apresentado como garantia de anonimização do dado. A revisão do código não permite garantir o conteúdo de logs externos da infraestrutura.

> **Pendência antes da publicação oficial:** a exigência de CPF na interface permanece, embora o campo não seja utilizado pela cobrança simples da Woovi. A necessidade e a finalidade dessa coleta residual devem ser revistas pela equipe e pelo responsável jurídico; este documento não a atribui a obrigação do Banco Central nem a exigência da Woovi. Esta revisão documental não removeu o campo do formulário.

### 3.6. Pedidos, pagamentos e movimentações

Para operar a loja e as recompensas, são armazenados:

- número e identificador do pedido;
- pacote, quantidade de Royal Coin, preço, moeda, situação e datas;
- identificadores e situação da cobrança na Woovi (OpenPix), incluindo o vínculo ao pedido por `correlationID`;
- `txid`, identificador de localização e identificador de evento do provedor;
- código Pix copia e cola e dados do QR Code;
- valor, moeda, vencimento, aprovação, falha, estorno ou contestação;
- motivo de falha e hash do payload do provedor;
- lançamentos da carteira virtual, descrições e referências de origem;
- entregas de saldo, itens e recompensas no jogo, tentativas, falhas e datas;
- chaves de idempotência, hashes da requisição e respostas necessárias para impedir duplicidade.

O histórico também abrange progresso e resgates da Escala de Recompensas, Login Diário, Passe de Batalha e respectivas entregas.

No Passe de Batalha são mantidos temporada, nível, XP, eventos e referências de crédito, acesso Premium e resgates. Quando a integração está habilitada, o sistema consulta periodicamente o estado de missões do jogo por `mission_get` e registra usuário, personagem, missão, último valor/resultado observado, quantidade de conclusões creditadas e datas de consulta (`mission_state_baselines`). Também guarda referências mensais de vitórias de Arena e blocos de progresso já concedidos. Esses registros evitam crédito duplicado; ocultar uma temporada não equivale a apagar os dados de progresso.

### 3.7. Convites e atividade

O sistema registra:

- código de convite;
- vínculo entre quem convidou e quem foi convidado;
- sequência de dias de atividade e data de validação;
- data da atividade, experiência total, ouro total e nome de personagem de referência;
- conclusão de missões e referências técnicas usadas para impedir duplicidade.

Os registros diários distinguem atividade detectada e missão concluída. A consulta administrativa autorizada apresenta convidador, convidados, identificadores, nomes de usuário, personagem de referência, sequência de atividade e situação de validação. Os vínculos de convite são preservados separadamente dos snapshots operacionais.

### 3.8. Sessão, segurança e auditoria

O GF Royal trata:

- token opaco de sessão, armazenado no banco somente como hash;
- token CSRF, armazenado somente como hash;
- hashes de IP e navegador associados à sessão;
- datas de criação, último uso, expiração e revogação da sessão;
- tipo e data de eventos de segurança;
- endereço IP em hash em eventos de segurança, mas IP em formato legível em logs de auditoria de pagamentos e de administração;
- identificador do navegador, em hash em alguns fluxos e em formato legível em eventos e auditorias;
- IDs de usuário, pedido, pagamento, requisição e entidades afetadas;
- ação, sucesso, motivo e metadados contextuais de segurança ou auditoria;
- chaves administrativas somente em hash, com prefixo, escopo, proprietário, emissor, validade, uso e revogação.

Os logs normais do servidor também podem registrar dados técnicos da requisição, como método, caminho, identificador da requisição, endereço remoto, horário e resultado. O corpo contendo o CPF não é incluído pelos pontos de log explícitos auditados.

### 3.9. reCAPTCHA e verificação alternativa

O Google reCAPTCHA produz um token de verificação no navegador. O backend envia esse token ao Google e recebe informações como sucesso, pontuação, ação, hostname, horário do desafio e códigos de erro. O token bruto não é registrado pelo código.

Quando a pontuação fica na faixa intermediária, o GF Royal cria um desafio temporário por e-mail e armazena:

- e-mail, finalidade, pontuação e estado do desafio;
- hashes do token, código, IP e navegador;
- tentativas e validade;
- dados necessários para concluir login ou cadastro, incluindo identificadores e, no cadastro, hashes de senha — nunca a senha em texto puro.

### 3.10. Preferências e dados públicos

O idioma escolhido é salvo no `localStorage` do navegador. Não é usado para autenticação.

O Hall da Fama publica nome e classe do personagem, participações, vitórias, derrotas, MVPs e pontuação/classificação, nas apresentações Ranking Royal e Ascensão. O site mantém snapshots mensais, registros de campeões, referências dos contadores no início da temporada e históricos de fechamento com a classificação daquele instante, período, origem da operação e identificador de quem iniciou a ação quando disponível. Operações manuais de snapshot/reset também são auditadas.

O catálogo Wiki contém informações do jogo. Com `WIKI_PUBLIC_ENABLED=false`, sua consulta pública é desativada; o backend restringe a consulta a chaves administrativas ativas com escopo adequado. A flag controla acesso ao catálogo, não a eliminação de dados de contas ou históricos.

## 4. Para que os dados são usados

Os dados são tratados para:

- criar, autenticar, proteger e recuperar contas;
- criar e sincronizar a conta do jogo;
- vincular o Discord e liberar recursos que dependem desse vínculo;
- gerar e reconciliar cobranças Pix;
- creditar Royal Coin, entregar itens e registrar recompensas;
- manter históricos, impedir duplicidade e prestar suporte;
- operar convites, Login Diário, Passe de Batalha, rankings e Hall da Fama;
- prevenir fraude, abuso, automação indevida e acesso não autorizado;
- cumprir obrigações legais ou regulatórias aplicáveis e atender autoridades quando houver fundamento válido.

As bases legais aplicáveis podem incluir execução de contrato ou de procedimentos solicitados pelo usuário, legítimo interesse na segurança e prevenção de fraude e cumprimento de obrigação legal ou regulatória. A definição final dessas bases deve ser confirmada pelo responsável jurídico antes da publicação.

## 5. Compartilhamento e serviços externos

O GF Royal não vende dados pessoais. O código atual realiza os seguintes compartilhamentos ou carregamentos externos:

| Destinatário | Dados envolvidos | Motivo |
|---|---|---|
| **Woovi (OpenPix)** | Valor em centavos e ID do pedido na criação; identificadores, situação e dados da cobrança na consulta e reconciliação. O código não envia CPF, nome ou e-mail na criação simples | Criar e reconciliar a cobrança Pix; quando o QR Code é uma URL remota retornada pelo provedor, o navegador também requisita essa imagem |
| **Resend** | E-mail e conteúdo da mensagem, incluindo código ou link de verificação/recuperação | Enviar mensagens transacionais |
| **Discord** | Código OAuth, dados técnicos do fluxo e solicitação do perfil no escopo `identify` | Vincular a conta Discord; o GF Royal recebe ID, nomes e avatar |
| **Google reCAPTCHA** | Token do desafio, chave do site, ação e dados técnicos produzidos pelo navegador | Verificação contra abuso e automação |
| **Google Fonts / Google Static** | Requisição do navegador, que normalmente inclui IP e dados técnicos | Carregar fontes visuais do site |
| **YouTube (`youtube-nocookie.com`)** | Requisição do navegador e interação com o vídeo | Exibir vídeos incorporados na Home |
| **Discord CDN e links de mensagens** | Requisição do navegador ao carregar imagem remota ou abrir o link | Exibir imagens e permitir leitura da publicação original |

Esses fornecedores podem tratar IP, navegador, referenciador e cookies conforme suas próprias políticas. O código do GF Royal não permite confirmar a lista exata de cookies que cada terceiro poderá definir.

Boxicons é empacotado e servido pelo próprio site, sem carregamento atual por unpkg. Os botões de download do cliente estão desabilitados e não contêm links ativos para Google Drive. A hospedagem e eventuais proxies também podem processar requisições e logs técnicos; a identificação dos operadores e suas condições de retenção deve ser confirmada na implantação antes da publicação oficial, sem presumir um fornecedor a partir do código.

Os bancos do próprio jogo também recebem login, hash de senha compatível, saldo e entregas necessárias à operação do servidor.

## 6. Cookies e tecnologias semelhantes

O GF Royal usa cookies próprios essenciais:

- **cookie de sessão:** contém um token opaco; é `httpOnly`, usa `Secure` em produção e `SameSite=Lax` ou `SameSite=None` conforme a implantação; os padrões são 12 horas sem “manter conectado” e 7 dias com essa opção, sujeitos também à expiração por inatividade;
- **cookies de estado OAuth do Discord:** `httpOnly`, com validade de 10 minutos;
- **cookie temporário da etapa Discord no cadastro:** `httpOnly`, com validade de 30 minutos.

O token CSRF não é um cookie separado. Ele é solicitado ao backend, devolvido ao cliente e enviado no cabeçalho `X-CSRF-Token`; somente seu hash fica associado à sessão no banco.

O site também usa `localStorage` apenas para conservar a preferência de idioma. Serviços externos carregados na página, especialmente Google reCAPTCHA, Google Fonts e YouTube, podem empregar cookies ou tecnologias próprias.

## 7. Proteção dos dados

As medidas confirmadas no código incluem:

- hash Argon2id para a senha do site;
- hash separado exigido pelos bancos legados do jogo;
- tokens opacos e armazenamento apenas de hashes de sessão, CSRF, verificação e recuperação;
- cookies de sessão `httpOnly` e seguros em produção;
- validação CSRF em alterações autenticadas;
- cifragem AES-256-GCM do hash temporário da senha do jogo;
- limites de tentativas, bloqueio temporário, reCAPTCHA e rate limiting;
- validação de origem, HTTPS exigido para integrações em produção e timeouts externos;
- auditoria e idempotência de pagamentos e entregas.

Nenhum sistema é totalmente imune a incidentes. Estas medidas não constituem promessa de segurança absoluta.

A conexão aos bancos do jogo tem configuração SSL própria. Como exceção operacional temporária, SSL desativado para host não reconhecido como privado/loopback gera aviso de segurança, mas não bloqueia o startup. Portanto, não se garante criptografia nesse trecho: o suporte SSL e a configuração efetiva precisam ser confirmados com o administrador da infraestrutura.

## 8. Retenção e exclusão

O código define alguns prazos operacionais:

- sessão: validade curta de 12 horas sem “manter conectado” ou 7 dias com essa opção; registros expirados/revogados são removidos após 90 dias;
- estado OAuth Discord: 10 minutos;
- concessão temporária do cadastro Discord: 30 minutos;
- verificação de e-mail: prazos configuráveis, atualmente com referências de 30 minutos e 24 horas conforme o tipo de fluxo;
- recuperação de senha: 30 minutos;
- desafio alternativo do reCAPTCHA: 10 minutos;
- pedido pendente: referência de 30 minutos no site; a validade efetiva da cobrança Pix também depende do vencimento retornado pelo provedor;
- tokens de verificação, recuperação, desafios reCAPTCHA e idempotência expirados: remoção após 30 dias;
- buckets técnicos de limitação de eventos: remoção após 2 dias;
- snapshots e eventos operacionais de convites: remoção após 400 dias;
- IP e user-agent em eventos de segurança: anonimização após 180 dias; auditoria administrativa: após 1 ano; auditoria financeira: após 5 anos.

Pedidos, pagamentos, entregas, resgates, vínculos permanentes de convite e o conteúdo não pessoal das trilhas de auditoria não são apagados automaticamente, pois podem sustentar saldo, reconciliação, prevenção de fraude, defesa de direitos e obrigações legais ou regulatórias. Uma solicitação de exclusão desses registros exige análise individual.

A rotina de retenção auditada não estabelece limpeza por idade para o timestamp de aceite, referências de missões/Arena, snapshots e campeões mensais nem para os históricos de temporada do ranking. A antiga afirmação de limpeza de snapshots após 13 meses não foi confirmada no código atual. Reset de temporada e ocultação de recursos não equivalem a exclusão da conta. Os prazos operacionais dependem da execução das rotinas na implantação e não substituem uma política de retenção aprovada juridicamente.

Também não existe hoje uma função de **autoexclusão da conta** no painel. O estado técnico `deleted` bloqueia a conta, mas não equivale, por si só, à eliminação física de todos os registros relacionados.

Enquanto não houver um fluxo automatizado, pedidos de acesso, correção, anonimização, bloqueio ou exclusão dependerão do canal oficial de privacidade: **gfroyal2@gmail.com**.

## 9. Direitos do titular

Nos termos da LGPD, o titular pode solicitar, conforme aplicável:

- confirmação da existência de tratamento;
- acesso aos dados;
- correção de dados incompletos, inexatos ou desatualizados;
- informação sobre compartilhamentos;
- anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade;
- portabilidade, quando regulamentada e tecnicamente aplicável;
- eliminação de dados tratados com consentimento, ressalvadas as hipóteses legais de conservação;
- informação sobre a possibilidade de negar consentimento e suas consequências;
- revogação do consentimento;
- oposição e revisão de decisões automatizadas, quando aplicável;
- peticionamento perante a Autoridade Nacional de Proteção de Dados e órgãos de defesa do consumidor.

O exercício desses direitos não significa que todo registro possa ser apagado imediatamente. Dados poderão ser conservados quando necessários ao cumprimento de obrigação legal ou regulatória, à prevenção de fraude, ao exercício de direitos ou a outras hipóteses permitidas pela LGPD.

## 10. Alterações e contato

Esta política poderá ser atualizada para refletir mudanças técnicas, operacionais ou legais. A versão e a data de revisão deverão ser atualizadas junto com o texto.

Para dúvidas ou solicitações de privacidade, utilize **gfroyal2@gmail.com**.

## Referências legais consultadas

- [Lei Geral de Proteção de Dados Pessoais — Lei nº 13.709/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)
- [Direitos dos titulares — ANPD](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados-1/direito-dos-titulares)
- [Normas e manuais do Pix — Banco Central do Brasil](https://www.bcb.gov.br/estabilidadefinanceira/pix-normas)
