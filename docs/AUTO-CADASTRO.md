# Auto-cadastro com aprovação ("Solicitar acesso")

Funciona desde o primeiro pedido, mesmo sem moradores nem fracções cadastrados.

## Percurso

1. **Portal → "Área restrita de moradores"** abre `/login` com duas opções: **Entrar** (por omissão: login e
   recuperação da palavra-passe) e **Solicitar acesso** (também em `/login?modo=solicitar-acesso`).
2. **Pedido**: nome completo, e-mail, telefone, bloco e número da fracção (sugestões do cadastro — só bloco e
   número; se não existir, escreve-se o número), vínculo ("Proprietário residente" ou "Inquilino") e observação.
   O servidor valida e guarda como **Pendente**; a resposta é sempre a mesma e não revela contas existentes.
   O pedido não cria conta nem dá acesso a nada.
3. **Gestão → Pedidos de acesso** (Gestor Operacional e Administrador — permissão `access.requests`, verificada
   no servidor): rever/corrigir os dados, associar a fracção (ou criá-la em *Blocos e apartamentos* e retomar),
   confirmar reaproveitamentos (cadastro, titular, conta existentes), **Aprovar** ou **Rejeitar** (com motivo).
4. **Aprovação** (uma transacção): cadastro do morador, ocupação, titular (proprietário/inquilino) e conta de
   Morador "pendente de activação". Se algo falhar, nada fica a meio e o pedido continua pendente com o erro.
   Aprovações simultâneas ou repetidas devolvem o mesmo resultado (uma conta, um vínculo).
5. **Convite**: ligação de activação de utilização única (72 h), enviada para o e-mail **aprovado**. Se o envio
   falhar ou o SMTP não estiver configurado, a aprovação mantém-se e a ficha mostra "activação pendente" com
   **Reenviar convite** e **Gerar ligação para entrega presencial**.
6. **Activação**: o morador define a palavra-passe e passa a ver apenas a sua fracção (quotas, pagamentos e
   recibos da fracção — as regras existentes para proprietários e inquilinos mantêm-se).

Protecções: pedido pendente único por e-mail + fracção (base de dados), chave do envio contra duplo clique,
limite de 5 envios por IP em 15 min (20/dia) e 3 por e-mail/dia, campo-armadilha para robôs, histórico e
auditoria de quem tratou cada pedido.

## Configurar a activação por e-mail

No `.env` do servidor (ver `.env.example`):

```
APP_URL="https://residenciallaguna.ao"      # base das ligações de activação
SMTP_HOST="mail.residenciallaguna.ao"
SMTP_PORT=587
SMTP_SECURE=false                          # true para a porta 465
SMTP_USER="no-reply@residenciallaguna.ao"
SMTP_PASSWORD="…"
SMTP_FROM="Portal Residencial Laguna <no-reply@residenciallaguna.ao>"
```

Reiniciar a aplicação. Verificação: aprovar um pedido de teste com um e-mail controlado pela administração →
a ficha deve mostrar "Convite enviado — activação pendente" e a mensagem deve chegar com a ligação
`…/activar?token=…`. Sem SMTP, a ficha mostra "E-mail por configurar"; os convites podem ser reenviados
depois de configurar, ou entregues presencialmente com "Gerar ligação para entrega presencial".

## Guião de validação para o gestor (dados fictícios)

1. No portal, carregar em **Área restrita de moradores** → confirmar as opções **Entrar** e **Solicitar acesso**.
2. Em **Solicitar acesso**, pedir acesso para uma fracção que ainda não exista (ex.: Bloco 08 · 399) com um e-mail
   de teste → confirmar a mensagem "O seu pedido foi recebido…". Tentar entrar com esse e-mail → recusado.
3. Entrar como Gestor Operacional → **Pedidos de acesso** → abrir o pedido (Pendente).
4. Corrigir um dado (ex.: telefone) e guardar; carregar em **Criar fracção e retomar este pedido** → gravar a
   fracção → o pedido reabre com a fracção associada.
5. **Aprovar e criar a conta** → confirmar o estado do convite. Se houver cadastro/conta parecidos, a ficha pede
   que escolha reaproveitar ou criar novo.
6. Se o e-mail não estiver configurado: **Gerar ligação para entrega presencial** → abrir a ligação noutro
   navegador, definir a palavra-passe → entrar → confirmar que aparece só a fracção aprovada.
7. Submeter outro pedido e **Rejeitar** com motivo → confirmar que não é possível entrar.
8. Com o perfil Gestor Financeiro ou Morador, abrir `/painel/pedidos-acesso` → "Acesso não disponível".

## Testes

- `BASE_URL=… DATABASE_URL=<base vazia> SMTP_TEST_PORT=2526 npm run test:acessos` — 59 verificações numa base
  sem moradores (servidor com `SMTP_HOST=127.0.0.1 SMTP_PORT=2526`; o teste liga/desliga um SMTP falso).
