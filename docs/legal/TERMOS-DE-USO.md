# Termos de Uso — GF Royal

> **Versão para revisão humana — 10 de setembro de 2026.** Este documento não deve ser publicado oficialmente antes da definição da política de reembolso e de revisão jurídica. A operação do site em produção não substitui essas etapas.

## 1. Identificação do responsável

- **Nome do projeto:** GF Royal
- **Domínio do portal em produção:** https://gfroyal.com
- **Razão Social:** Alisson Gomes de Santana
- **CNPJ:** 67.593.966/0001-50
- **Contato:** **gfroyal2@gmail.com**

## 2. Aceitação

Ao criar uma conta, acessar o portal ou utilizar o servidor GF Royal, o titular da conta declara que leu e aceita estes Termos e a Política de Privacidade. Se não concordar, não deverá continuar usando os serviços.

O cadastro exige a marcação de aceite no frontend e o backend valida `termsAccepted=true`. A data e hora do aceite são armazenadas em `termsAcceptedAt`, inclusive quando o cadastro passa pela verificação alternativa por e-mail. O código não registra a versão específica dos documentos aceitos; essa limitação permanece pendente de avaliação antes da publicação definitiva.

## 3. Natureza do serviço

O GF Royal é um servidor privado e independente de MMORPG, com portal, contas, comunidade, loja de créditos virtuais, recompensas e recursos de jogo.

O projeto não é afiliado, patrocinado, endossado ou operado pela publicadora ou pelos titulares oficiais de Grand Fantasia. Marcas, nomes, imagens e demais elementos de terceiros pertencem aos respectivos titulares. O usuário não deve interpretar o portal como serviço oficial da publicadora original.

## 4. Conta do site e conta do jogo

O nome de usuário informado no cadastro também é utilizado como login da conta do jogo. O titular deve:

- fornecer e manter informações corretas;
- utilizar endereço de e-mail ao qual tenha acesso legítimo;
- proteger sua senha e não compartilhá-la;
- comunicar ao suporte qualquer suspeita de acesso indevido;
- responder pelas ações realizadas com sua conta, salvo quando demonstrada falha não atribuível ao titular;
- não vender, ceder ou negociar a conta quando isso comprometer a segurança, a rastreabilidade ou as regras do servidor.

Não há verificação de idade no cadastro e estes Termos não estabelecem uma idade mínima específica. O titular da conta é responsável por possuir capacidade e autorização necessárias para utilizar o serviço e realizar compras. Quando aplicável, o responsável legal deverá acompanhar o uso.

## 5. Regras de conduta

É esperado que o usuário trate jogadores e equipe com respeito e utilize o serviço de boa-fé. É proibido, entre outras condutas:

- assediar, ameaçar, discriminar ou perseguir outras pessoas;
- publicar conteúdo ilícito, ofensivo ou que viole direitos de terceiros;
- praticar fraude, falsidade, chargeback abusivo ou exploração indevida do sistema de pagamentos;
- tentar invadir, testar sem autorização, interromper ou contornar medidas de segurança;
- explorar falhas, duplicar itens, créditos ou recompensas, ou deixar de comunicar vulnerabilidade usada em benefício próprio;
- utilizar bots, automações, macros ou softwares não autorizados para obter vantagem indevida;
- manipular rankings, convites, recompensas, Login Diário ou Passe de Batalha;
- personificar outro jogador, membro da equipe ou representante oficial;
- comercializar créditos, itens ou contas por dinheiro fora dos canais expressamente autorizados;
- interferir na experiência de outros jogadores ou na estabilidade do servidor.

Regras operacionais adicionais poderão ser divulgadas nos canais oficiais, desde que não contrariem estes Termos nem direitos legais do usuário.

## 6. Moderação, suspensão e banimento

O código atual permite bloquear contas do site com estados como `suspended` ou `deleted` e permite à administração banir ou desbanir contas do jogo. Contas bloqueadas deixam de acessar rotas protegidas e podem ficar impedidas de receber créditos ou resgatar recompensas.

O GF Royal poderá advertir, limitar, suspender ou banir contas em caso de violação destes Termos, fraude, risco à segurança, obrigação legal ou necessidade de proteger o serviço e outros usuários. A medida deverá ser proporcional às circunstâncias, sem prejuízo de obrigações legais e direitos do consumidor.

Quando a segurança permitir, o usuário poderá pedir esclarecimento ou revisão pelo contato **gfroyal2@gmail.com**.

## 7. Royal Coin

O código confirma que Royal Coin é um crédito virtual adquirido em pacotes e entregue ao saldo/conta do jogo. O sistema registra compras, créditos e entregas, mas não possui rota ou mecanismo de saque, conversão ou resgate em dinheiro.

Por isso:

- Royal Coin destina-se exclusivamente ao uso nos recursos disponibilizados pelo GF Royal;
- Royal Coin não é moeda de curso legal, investimento, depósito bancário, ativo financeiro ou criptoativo;
- não existe conversão garantida de Royal Coin em reais ou em qualquer outra moeda;
- o usuário não adquire participação no projeto ou direito a rendimentos;
- pacotes, bônus e usos disponíveis podem mudar para manter o equilíbrio do servidor, respeitados direitos já constituídos e a legislação aplicável.

A compra é realizada em reais por Pix. O backend usa preço, pacote e quantidade definidos pelo servidor; o frontend não decide o saldo efetivamente creditado.

## 8. Pagamentos Pix

O usuário escolhe um pacote e o backend cria um pedido. **Woovi (OpenPix) é o único provedor ativo de pagamentos.** Na criação da cobrança Pix simples, o código envia somente valor em centavos e identificador do pedido, e acompanha o pagamento por consultas e webhook. Banco Inter e Asaas não são integrações ativas; registros históricos podem permanecer para consulta e auditoria.

A interface da Loja ainda solicita CPF e o envia ao backend em `cpfCnpj`, embora a API aceite esse campo como opcional por compatibilidade. **O CPF não é repassado à Woovi nessa criação de cobrança**, assim como nome e e-mail não integram esse envio. Não foi encontrado armazenamento legível do CPF nos campos e pontos de log auditados; quando informado, ele participa do hash SHA-256 da requisição usado para idempotência. Isso não constitui garantia de anonimização nem de ausência em logs externos à aplicação.

> **Revisão obrigatória:** a coleta residual de CPF na interface precisa ter sua necessidade e finalidade revistas pela equipe e pelo responsável jurídico. Não deve ser apresentada como obrigação do Banco Central ou exigência da Woovi. A revisão destes documentos não remove o campo do fluxo atual.

Pedidos, valores, identificadores da cobrança, situação, datas e histórico de entrega são conservados para executar e reconciliar a compra, prevenir duplicidade, prestar suporte e atender obrigações aplicáveis.

O pagamento somente será considerado concluído quando o backend confirmar o estado aprovado e o valor esperado. Comprovantes, QR Codes ou telas do navegador não substituem essa confirmação.

## 9. Entregas, recompensas e conteúdo virtual

O portal registra e entrega Royal Coin, itens, caixas, benefícios do Login Diário, Passe de Batalha e Escala de Recompensas. Algumas entregas podem permanecer pendentes enquanto a integração com os bancos do jogo estiver indisponível e ser tentadas novamente.

O Passe de Batalha possui temporadas com visibilidade controlada pela administração. Quando habilitado, o progresso por missões usa consultas periódicas de estado no jogo e referências de conclusões já creditadas; ocultar uma temporada não significa apagar seu histórico. Convites são vinculados a contas e validados por registros de atividade e missões, sujeitos às regras disponíveis no serviço.

O Hall da Fama apresenta Ranking Royal e Ascensão. O código mantém referências de início e históricos de fechamento de temporadas e permite operações administrativas de snapshot/reset. Essas operações não equivalem a redefinir os contadores originais do jogo nem a excluir contas. A disponibilidade pública da Wiki depende da configuração do serviço; com a Wiki pública desativada, o catálogo fica restrito ao acesso administrativo autorizado.

Itens, rankings, temporadas, missões, bônus e critérios de progressão poderão ser ajustados por razões de equilíbrio, correção de falhas, segurança ou evolução do serviço. Alterações não devem apagar arbitrariamente direitos de compra já confirmados nem afastar direitos assegurados por lei.

Tentativas de duplicar resgates, manipular eventos ou explorar falhas podem resultar em reversão técnica, correção de saldo e sanções de conta, após análise dos registros disponíveis.

## 10. Política de reembolso

**[PENDENTE — definir e inserir a política oficial de cancelamento e reembolso antes da publicação.]**

Até que uma política seja aprovada, nenhuma regra adicional deve ser inferida deste rascunho. A versão final deverá esclarecer, no mínimo, cancelamento antes da entrega, falha de entrega, duplicidade, arrependimento quando legalmente aplicável, fraude, chargeback, forma de solicitação, prazo de análise e destino de conteúdo virtual já consumido. Direitos obrigatórios previstos na legislação brasileira permanecem aplicáveis independentemente do texto escolhido.

## 11. Disponibilidade e manutenção

O GF Royal não oferece SLA comercial nem garante funcionamento contínuo ou livre de erros. O portal, o servidor do jogo, a Woovi (OpenPix), o Discord, o e-mail e outras integrações podem ficar temporariamente indisponíveis por manutenção, falha, atualização, ataque, caso fortuito ou evento fora do controle razoável do projeto.

O projeto poderá interromper ou modificar funcionalidades para corrigir falhas, preservar segurança, realizar manutenção ou cumprir obrigação legal. Isso não elimina responsabilidades que não possam ser afastadas pela legislação aplicável.

## 12. Segurança e uso indevido

O usuário não pode tentar obter acesso a contas, dados, áreas administrativas, APIs, bancos ou infraestrutura sem autorização. Credenciais, tokens e códigos recebidos são pessoais e não devem ser compartilhados.

Ao descobrir uma possível vulnerabilidade, o usuário deverá interromper qualquer exploração e comunicá-la de forma responsável a **gfroyal2@gmail.com**.

## 13. Integrações e links externos

O serviço utiliza ou direciona para Woovi (OpenPix), Resend, Discord e sua CDN, Google reCAPTCHA, Google Fonts/Google Static e YouTube, conforme descrito na Política de Privacidade. Cada terceiro opera sob termos e políticas próprios. Boxicons é servido pelo próprio site; os botões de download estão desabilitados, sem links ativos para Google Drive.

O GF Royal não controla disponibilidade, conteúdo ou práticas de privacidade de páginas externas. Links externos não representam endosso irrestrito ao conteúdo do destino.

## 14. Privacidade

O tratamento de dados pessoais é descrito na Política de Privacidade. Ela integra estes Termos e deve ser lida antes do cadastro e de compras.

Atualmente não existe autoexclusão de conta no painel. Solicitações relacionadas a dados ou encerramento deverão ser feitas pelo contato informado, sujeitas à verificação de identidade e às hipóteses legais de conservação.

## 15. Alterações destes Termos

Estes Termos poderão ser atualizados para acompanhar mudanças técnicas, operacionais ou legais. A data e a versão deverão ser identificadas. Quando uma alteração for material, recomenda-se informar os usuários por meio adequado e, quando necessário, obter novo aceite.

## 16. Lei aplicável e contato

Aplicam-se as leis da República Federativa do Brasil, inclusive as normas obrigatórias de proteção de dados e de defesa do consumidor quando cabíveis.

Nenhum foro específico é definido neste rascunho. Essa escolha depende do endereço aplicável e de revisão jurídica.

Para suporte, contestação de medida ou dúvida sobre estes Termos, utilize **gfroyal2@gmail.com**.
