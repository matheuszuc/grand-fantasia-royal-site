# Termos de Uso — GF Royal

> **Versão para revisão humana — 16 de agosto de 2026.** Este documento não deve ser publicado antes do preenchimento dos campos pendentes, da definição da política de reembolso e de revisão jurídica.

## 1. Identificação do responsável

- **Nome do projeto:** GF Royal
- **Razão Social:** **[PENDENTE]**
- **CNPJ:** **[PENDENTE]**
- **Contato:** **contato@[dominio].com**

<!-- PENDENTE — preencher antes de producao, assim que o CNPJ/MEI estiver disponivel. -->

## 2. Aceitação

Ao criar uma conta, acessar o portal ou utilizar o servidor GF Royal, o titular da conta declara que leu e aceita estes Termos e a Política de Privacidade. Se não concordar, não deverá continuar usando os serviços.

O cadastro atual exige a marcação de aceite no frontend. O código auditado não mantém no backend um registro versionado da data e da versão específica dos Termos aceitos; essa limitação deverá ser considerada antes da publicação definitiva.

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

Quando a segurança permitir, o usuário poderá pedir esclarecimento ou revisão pelo contato **contato@[dominio].com**.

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

Para gerar uma cobrança, o usuário escolhe um pacote e informa o CPF solicitado pela tela. O backend cria um pedido, envia ao Banco Inter os dados necessários à cobrança e acompanha sua situação por identificadores e webhook.

O CPF em formato legível é usado pelo código do GF Royal apenas na requisição de criação da cobrança e não é armazenado no banco do site. O corpo completo do pedido, incluindo o CPF, participa de um digest SHA-256 de idempotência; somente esse digest não reversível é persistido para detectar reenvios divergentes. Os demais registros financeiros, como pedido, valor, `txid`, situação, datas e histórico de entrega, são conservados para executar e reconciliar a compra, prevenir duplicidade, prestar suporte e atender obrigações aplicáveis.

> **Revisão obrigatória:** não foi tecnicamente nem documentalmente confirmado que o Banco Central imponha CPF obrigatório para toda cobrança Pix. A interface do GF Royal o exige e o Banco Inter o recebe como `devedor.cpf`, mas a documentação oficial consultada apresenta esse campo como opcional. Qualquer justificativa de “obrigação regulatória” deverá ser confirmada com o Banco Inter ou por assessoria jurídica antes da publicação.

O pagamento somente será considerado concluído quando o backend confirmar o estado aprovado e o valor esperado. Comprovantes, QR Codes ou telas do navegador não substituem essa confirmação.

## 9. Entregas, recompensas e conteúdo virtual

O portal registra e entrega Royal Coin, itens, caixas, benefícios do Login Diário, Passe de Batalha e Escala de Recompensas. Algumas entregas podem permanecer pendentes enquanto a integração com os bancos do jogo estiver indisponível e ser tentadas novamente.

Itens, rankings, temporadas, missões, bônus e critérios de progressão poderão ser ajustados por razões de equilíbrio, correção de falhas, segurança ou evolução do serviço. Alterações não devem apagar arbitrariamente direitos de compra já confirmados nem afastar direitos assegurados por lei.

Tentativas de duplicar resgates, manipular eventos ou explorar falhas podem resultar em reversão técnica, correção de saldo e sanções de conta, após análise dos registros disponíveis.

## 10. Política de reembolso

**[PENDENTE — definir e inserir a política oficial de cancelamento e reembolso antes da publicação.]**

Até que uma política seja aprovada, nenhuma regra adicional deve ser inferida deste rascunho. A versão final deverá esclarecer, no mínimo, cancelamento antes da entrega, falha de entrega, duplicidade, arrependimento quando legalmente aplicável, fraude, chargeback, forma de solicitação, prazo de análise e destino de conteúdo virtual já consumido. Direitos obrigatórios previstos na legislação brasileira permanecem aplicáveis independentemente do texto escolhido.

## 11. Disponibilidade e manutenção

O GF Royal não oferece SLA comercial nem garante funcionamento contínuo ou livre de erros. O portal, o servidor do jogo, o Banco Inter, o Discord, o e-mail e outras integrações podem ficar temporariamente indisponíveis por manutenção, falha, atualização, ataque, caso fortuito ou evento fora do controle razoável do projeto.

O projeto poderá interromper ou modificar funcionalidades para corrigir falhas, preservar segurança, realizar manutenção ou cumprir obrigação legal. Isso não elimina responsabilidades que não possam ser afastadas pela legislação aplicável.

## 12. Segurança e uso indevido

O usuário não pode tentar obter acesso a contas, dados, áreas administrativas, APIs, bancos ou infraestrutura sem autorização. Credenciais, tokens e códigos recebidos são pessoais e não devem ser compartilhados.

Ao descobrir uma possível vulnerabilidade, o usuário deverá interromper qualquer exploração e comunicá-la de forma responsável a **contato@[dominio].com**.

## 13. Integrações e links externos

O serviço utiliza ou direciona para Banco Inter, Resend, Discord, Google reCAPTCHA, Google Fonts, YouTube, Google Drive, unpkg/Boxicons e outros recursos indicados na Política de Privacidade. Cada terceiro opera sob termos e políticas próprios.

O GF Royal não controla disponibilidade, conteúdo ou práticas de privacidade de páginas externas. Links externos não representam endosso irrestrito ao conteúdo do destino.

## 14. Privacidade

O tratamento de dados pessoais é descrito na Política de Privacidade. Ela integra estes Termos e deve ser lida antes do cadastro e de compras.

Atualmente não existe autoexclusão de conta no painel. Solicitações relacionadas a dados ou encerramento deverão ser feitas pelo contato informado, sujeitas à verificação de identidade e às hipóteses legais de conservação.

## 15. Alterações destes Termos

Estes Termos poderão ser atualizados para acompanhar mudanças técnicas, operacionais ou legais. A data e a versão deverão ser identificadas. Quando uma alteração for material, recomenda-se informar os usuários por meio adequado e, quando necessário, obter novo aceite.

## 16. Lei aplicável e contato

Aplicam-se as leis da República Federativa do Brasil, inclusive as normas obrigatórias de proteção de dados e de defesa do consumidor quando cabíveis.

Nenhum foro específico é definido neste rascunho. Essa escolha depende da futura Razão Social, endereço e revisão jurídica.

Para suporte, contestação de medida ou dúvida sobre estes Termos, utilize **contato@[dominio].com**.
