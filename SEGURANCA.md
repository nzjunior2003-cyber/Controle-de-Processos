# Segurança — Sistema de Controle de Processos (CBMPA)

Documento vivo. Status: **Fase 1 implementada na branch, aguardando aprovação da matriz de permissões e publicação**. Marcações `[a confirmar]` dependem de decisão ou acesso do responsável.

## 0. Resumo da auditoria (situação atual)

| Item | Problema | Situação |
|---|---|---|
| I4 | Código-fonte do servidor baixável (`/server.cjs`, `.map`) | **Corrigido** (404) |
| B2/D5/D7/B12 | Escrita em `processos` aberta a 7 perfis | **Corrigido**: só master/apoio; contratos só os campos do fluxo |
| L1 | Dependências vulneráveis | **Parcial**: produção 18 → 8 (críticas 0). Restam Firebase e nodemailer (salto de versão) |
| I3 | Lista de usuários legível por conta não aprovada | **Corrigido** (exceção: masters ativos; sai após o B3) |
| M1 | Sem registro de recusas | **Corrigido** (log `acesso_recusado`) |
| F4 | Senha mínima de 6 | **Corrigido na tela** (8, letra e número); falta a política do projeto no Firebase |
| B3 | `matriculas` legível sem login | **Em andamento**: rota do servidor no ar; falta a credencial na VPS, testar e fechar a regra |
| B3 | `busca_publica` pública | **Mantida de propósito** (transparência), por decisão do responsável |
| F3 | Sem e-mail verificado | Pendente (pode travar usuários antigos) |
| K1 | CSP só em modo relatório | Pendente (observar relatórios antes de tornar obrigatória) |
| G3/F5 | Sem App Check nem MFA | Pendente |
| N1/N2 | Política de privacidade e exclusão de conta | Pendente (definição jurídica) |

### O que depende do responsável (fora do código)
1. **B3**: criar conta de serviço só de leitura do Firestore, colocar `FIREBASE_SERVICE_ACCOUNT_JSON` no `.env` da VPS, reiniciar, testar login por matrícula e avisar (aí as Rules de `matriculas` fecham).
2. **Console do Firebase**: ativar a política de senha (F4/F6/F7) e conferir os métodos de login e domínios autorizados.
3. **Chaves**: restringir as chaves de API no Google Cloud (por domínio/API); **rotacionar** `TOKEN_ROBO` e a senha de app do SMTP quando publicar o novo Apps Script.
4. **GitHub**: separar os segredos por finalidade e revisar quem tem acesso (G1/K3).
5. **Alertas (M2)**: definir quem recebe os avisos do log `acesso_recusado`.
6. Publicar o novo Apps Script do robô e conferir robô/planilhas **antes** de começar a Fase 2 (backup cifrado e leitura das planilhas pelo servidor).

### Como publicar com segurança
Mudanças vão por Pull Request; o CI roda tipos, lint, testes do app, testes das Rules (emulador) e build; o merge em `main` publica as Rules e faz o deploy. Regras de Firestore podem ser revertidas por novo PR.

## 1. O que foi corrigido (Fase 1)

| Área | Mudança |
|---|---|
| Servidor (`server.ts`, `server/seguranca.ts`) | Middleware único: ID token válido **+ usuário ativo + perfil permitido por rota**; validação de entrada com zod; limite de corpo (512 KB) e de upload (50 MB, 1 arquivo); `helmet` (HSTS, nosniff, frame-ancestors, CSP em modo *report-only*); rate limit por IP (geral, envios e pedido de acesso); CORS fechado (só a própria origem); erros genéricos; `x-powered-by` desligado. |
| E-mail | Destinatário só entre **usuários ativos cadastrados** ou domínios em `EMAIL_DOMINIOS_PERMITIDOS`; HTML recebido é sanitizado; textos de formulários são escapados nos e-mails (cliente). |
| Pedido de acesso | O aviso aos masters passou para `POST /api/acesso/notificar`: o servidor monta a mensagem a partir do cadastro (não do corpo da requisição). |
| Drive | Upload só de PDF/imagem/Word/Excel; nome de arquivo/pasta saneado; **sem link público** — leitura por `GET /api/drive/arquivo/:id` (autenticada, restrita à pasta "Documentos de Contratos"). |
| Push | Só endpoints oficiais de push dos navegadores (anti-SSRF), payload validado e limitado. |
| Planilhas | Texto gravado em planilha ganha proteção contra injeção de fórmula. |
| Links | Só `http(s)` é aberto, sempre com `noopener,noreferrer`. |
| Firestore Rules | Autocadastro só como `fiscal` **inativo**, com o próprio e-mail e só campos do formulário; usuário não muda perfil/ativo/e-mail/MF/unidade; `matriculas` só por `get` (sem listar); `processos` com exclusão lógica; auditoria só em nome de si mesmo e só por ativo; limites nos logs; nega por padrão. **1270 testes no emulador** (`npm run test:rules`), rodando no CI antes da publicação. |
| Processos | Exclusão **lógica** (`excluido`, `excluido_em`, `excluido_por`), só master/contratos/apoio; apagar de vez só o master (pelo console). Diagnóstico/limpeza também passou a ser lógico (reversível). |

## 2. Matriz de permissões (Firestore Rules)

Fonte: `firestore-tests/matriz.ts` (os testes são gerados dela). Perfis: master, contratos, apoio, gestao, fiscal, bm4, financeiro, dga, dal, df, dca, demandante. "todos ativos" = qualquer usuário aprovado. Usuário inativo/anônimo: nada (exceto `busca_publica` e `get` de `matriculas`).

| Coleção | Ler | Criar | Editar | Apagar |
|---|---|---|---|---|
| processos | todos ativos | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master |
| movimentacoes | todos ativos | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante |
| estadas_processo | todos ativos | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante |
| alertas | todos ativos | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante |
| pareceres | todos ativos | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante | master, contratos, apoio, gestao, fiscal, financeiro, demandante |
| pcas | todos ativos | master, bm4 | master, bm4 | master, bm4 |
| contratos | todos ativos | master, contratos, gestao | master, contratos, gestao | master |
| execucoes | todos ativos | master, contratos, gestao | master, contratos, gestao | master, contratos, gestao |
| ocorrencias | todos ativos | master, contratos, gestao | master, contratos, gestao | master, contratos, gestao |
| aditivos | todos ativos | master, contratos, gestao | master, contratos, gestao | master, contratos, gestao |
| procedimentos | todos ativos | master, contratos | master, contratos | master, contratos |
| sancionatorios | todos ativos | master, contratos | master, contratos | master, contratos |
| portarias | todos ativos | master, contratos | master, contratos | master, contratos |
| irps | todos ativos | master, bm4 | master, bm4 | master, bm4 |
| sincronizacoes | master, apoio, contratos, gestao | master, apoio, contratos, gestao | master, apoio, contratos, gestao | master, apoio, contratos, gestao |
| pagamentos | todos ativos | master, financeiro | master, financeiro | master, financeiro |
| empenhos | todos ativos | master, financeiro | master, financeiro | master, financeiro |
| dotacoes | todos ativos | master, financeiro | master, financeiro | master, financeiro |
| aditivos_arp | todos ativos | master, contratos | master, contratos | master, contratos |
| apostilamentos | todos ativos | master, contratos, gestao | master, contratos, gestao | master, contratos, gestao |
| ajustes_rito | todos ativos | master | master | master |
| catalogo_orcamentario | todos ativos | master, financeiro, apoio, contratos, gestao | master, financeiro, apoio, contratos, gestao | master, financeiro |
| usuarios | todos ativos | master | master | master |
| logs_acesso | master | — | — | — |
| logs_auditoria | master | — | — | — |

Casos especiais (testados): `setores_personalizados` (setores novos criados ao cadastrar/editar usuário): leitura por todo ativo; só o **master** cria (id `p_` + sigla normalizada, sem duplicar) e altera/apaga. `unidades_demandantes` (unidades novas digitadas em processo, IRP ou usuário Demandante): leitura por todo ativo; **master, apoio e bm4** criam (id = nome normalizado, sem duplicar); só o master altera/apaga. `prds` (PRDs registrados): leitura por todo ativo; criação só master/apoio/financeiro, com o **id do documento igual a número + fonte** (`10/2026` + TESOURO → `10-2026-tesouro`), o que impede inserir o mesmo PRD duas vezes na mesma fonte (o mesmo número em fontes diferentes é permitido); número, fonte e exercício não mudam; só o master apaga. fiscal do contrato altera só campos de saldo e cria execução/ocorrência do **próprio** contrato; financeiro altera só saldo/dotação do contrato; demandante responde só IRP da própria unidade e só campos de resposta; `notificacoes` e `push_subscriptions` só do dono; processos: marcar como excluído só master/contratos/apoio. Campos do fluxo de compras em `processos` (etapa atual, rito do fluxo e as 5 decisões): só master/apoio/contratos; `etapaConfirmadaPor` = uid de quem grava; etapa E01–E35, origem auto/manual, rito e decisões validados. `historicoEtapas` (linha do tempo das etapas, Fase D) em `processos`: mesmo controle dos demais campos do fluxo (só master/apoio/contratos), aceito só como lista de até 80 itens (o Firestore não valida item a item). `config_fluxo/prazos` (prazos do fluxo de compras): leitura para todo usuário ativo; escrita só Master e perfil `dal`, só o documento `prazos`, chaves E01–E35/ritos válidos, números de 0 a 365 e `atualizado_por` = uid de quem grava.

## 3. Pendente / decisão do responsável

- `usuarios`: leitura só por usuário **ativo**; conta não aprovada lê o próprio documento e os masters ativos (necessário ao aviso de pedido de acesso; sai quando o servidor usar a credencial de serviço). `[a confirmar]` Exigir e-mail verificado, App Check, porta 3001 — **não aplicados** (podem travar usuários); só com aviso.
- Leitura de `push_subscriptions` por qualquer ativo (necessária hoje para o disparo de push) — Fase 2: mover o disparo para o servidor.
- `logs_acesso` continua com criação pública (necessário para registrar logins falhos); limitado por formato/tamanho.
- Fase 2: backup cifrado diário no Drive (todas as coleções; retenção 7/4/6; teste de restauração), dependências/Dependabot/`npm audit`, CI/CD (pin de Actions, permissões mínimas), Docker/VPS (usuário não-root, healthcheck, ufw/fail2ban/SSH por chave).
- Fase 3: App Check, CSP obrigatória, 2FA, monitoramento, LGPD.

- **Log de recusas (M1):** toda resposta 401/403 do servidor grava uma linha JSON (`evento: acesso_recusado`, motivo, rota, uid, IP; sem token, e-mail ou corpo). Ver com `docker logs <contêiner> | grep acesso_recusado`.

- **Senha nova (F4):** autocadastro e usuário criado pelo master exigem 8+ caracteres com letra e número (só validação de tela; contas antigas não mudam). `[a confirmar]` política de senha do projeto no Console do Firebase (vale também para a redefinição por e-mail e para chamadas diretas à API).

## 4. Variáveis novas (`.env` do servidor)

- `EMAIL_DOMINIOS_PERMITIDOS` — **deixar VAZIO** (decisão: a equipe usa Gmail/Hotmail etc.). Vazio = só recebem e-mail do sistema **usuários ATIVOS cadastrados** (a comparação ignora maiúsculas/minúsculas e espaços); nunca significa "qualquer destinatário" (coberto por teste). Fiscal sem cadastro ativo **não recebe** e-mail: a tela mostra "Destinatário sem cadastro ativo no sistema: <e-mail>…", e a aba "Fiscais e Suplentes" de Gestão de Contratos lista os contratos cujo fiscal não tem cadastro ativo.
- `ACESSO_NOTIFICAR_EMAILS` — quem recebe o aviso de novo pedido de acesso (vazio = masters ativos).

## 5. Dependência das planilhas públicas

Se o compartilhamento das planilhas for restringido, **quebram** (leitura direta do navegador, via link público): sincronização de processos, status do robô, etapas dos ritos, busca de militares no cadastro/login, sincronização do PCA e o diagnóstico. **Não dependem** do link público: o robô (usa a URL do Apps Script), gravações dos usuários (OAuth do próprio usuário) e o servidor (OAuth institucional). Por isso: só restrinja o compartilhamento depois de a leitura passar pelo servidor (próximo passo).

## 5.1 Pendências da Fase 2 — escopo de escrita em processos

Perfis que escrevem em `processos`, `movimentacoes`, `estadas_processo`, `alertas` e `pareceres` (todos menos dga, dal, df, dca e bm4): **master, contratos, apoio, gestao, fiscal, financeiro e demandante** (7 de 12).

- As Rules **não** limitam por unidade nem por perfil além dessa lista: um `fiscal` ou `demandante` ativo consegue, chamando o Firestore diretamente (fora da tela), **editar processos de outras unidades**. A tela só oferece edição a master/apoio, mas isso é só interface.
- Todos os perfis ativos também **leem** todos os processos de todas as unidades.
- Fase 2: restringir `fiscal`/`demandante`/`financeiro` a leitura (ou a campos específicos) e, para `demandante`, limitar por `unidade_demandante`; testar no emulador antes de publicar. `[a confirmar]` o desenho com o responsável (alguns fluxos, como notificações e dotação, escrevem nessas coleções hoje).

## 6. Apps Script do robô `[a confirmar]`

O robô (código no repositório) agora envia o `TOKEN_ROBO` em **todas** as chamadas (antes faltava na leitura da lista, nas gravações de setor, no status e no e-mail do relatório). O trecho do Apps Script que exige o token em toda entrada, com falha fechada, está em `robo/apps_script_guarda_token.gs` — publicar junto com o robô novo. Resumo:

O script não está no repositório. Em **toda** ação do `doPost`/`doGet`, exija o token e falhe fechado:

```javascript
function tokenValido_(token) {
  var esperado = PropertiesService.getScriptProperties().getProperty('TOKEN_ROBO');
  return !!esperado && token === esperado; // sem TOKEN_ROBO definido => nega tudo
}
// no início de doPost: if (!tokenValido_(dados.token)) return saida_({status:'error', erro:'não autorizado'});
```

## 7. Documentos do Drive já enviados

Link público antigo continua funcionando até você rodar `scripts/revogar-permissao-publica-drive.mjs` (dry-run por padrão). Depois de revogar, só abrem pelo sistema os documentos novos/reenviados.

## 8. Incidente e checklist trimestral

Rascunho — será completado na entrega final (Fase 2/3): rotacionar segredos, revogar sessões, restaurar backup, revisar usuários ativos e perfis, rodar `npm audit` e `npm run test:rules`.
