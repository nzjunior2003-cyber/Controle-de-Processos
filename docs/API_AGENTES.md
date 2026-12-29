# API e MCP para agentes (Rosinha)

O agente fala com o sistema por um token próprio, sem login de usuário. Consultar e gravar usam credenciais separadas.

## O que o agente pode fazer

| Ferramenta | O que faz |
|---|---|
| `consultar_processo`, `saldo_contrato`, `vigencias`, `valores_pagos` | Só consulta |
| `registrar_andamento` | Troca o texto do andamento |
| `mover_etapa` | Muda a etapa do fluxo. A próxima etapa é aceita direto; pular ou voltar exige `motivo` |
| `marcar_checklist` | Marca itens do checklist do rito. Não desmarca |
| `preencher_campos_vazios` | Preenche o que falta no processo. Nunca troca um valor existente |
| `atualizar_contrato` | Troca contatos, portaria, fonte, natureza, categoria, dotação, DOE e dados dos fiscais. CNPJ, PAE, PRD, empenho, vigência e nome dos fiscais só são preenchidos se estiverem vazios (a planilha de contratos os regrava) |
| `lancar_pagamento` | Lança uma fatura, sempre "em tramitação", e desconta do saldo. Recusa PAE ou NF repetidos e valor acima do saldo |
| `cadastrar_arp` | Cadastra ata como gerenciador ou adesão. Recusa ata repetida |
| `cadastrar_participe` | Cadastra ata em que o CBMPA é partícipe. Recusa ata repetida |

As gravações aceitam `"simular": true`, que mostra o antes e o depois sem gravar. Não há como excluir nada, criar ou concluir processo, criar contrato, mudar valor ou digitar saldo, dar pagamento como pago, prorrogar vigência, trocar e-mail de fiscal nem anexar PDF: isso continua nas telas.

Pagamento lançado pelo agente não envia aviso ao fiscal.

Toda gravação entra na Auditoria com o nome do agente (ex.: "Rosinha (agente)"). Limite: 300 gravações por hora por agente.

## Como ligar

Nunca envie chaves ou tokens por chat ou e-mail.

1. **Conta de leitura.** No Google Cloud, no projeto do Firebase: IAM e administrador → Contas de serviço → Criar. Nome `agente-leitura`, papel **Leitor do Cloud Datastore**. Em Chaves, crie uma chave JSON.
2. **Conta de escrita.** Repita com o nome `agente-escrita` e o papel **Usuário do Cloud Datastore**.
3. **Token.** Na pasta do sistema na VPS, com o Node instalado: `node scripts/gerar-token-agente.mjs rosinha --escrita-tudo`. Guarde o token; ele não aparece de novo. Para liberar só uma parte, troque por `--escrita-processos`, `--escrita-contratos`, `--escrita-pagamentos` ou `--escrita-arps` (pode juntar). Sem nenhuma, o token só consulta.
4. **`.env` da VPS.** Preencha e reinicie o sistema:
   - `FIREBASE_LEITURA_JSON`: a chave do passo 1, em base64 (`base64 -w0 arquivo.json`)
   - `FIREBASE_ESCRITA_AGENTE_JSON`: a chave do passo 2, em base64
   - `AGENTES_API_TOKENS`: a lista mostrada no passo 3
5. **Apague** os arquivos JSON baixados.
6. **No agente**, cadastre o servidor MCP: endereço `https://<endereço do sistema>/mcp`, cabeçalho `Authorization: Bearer <token>`.

Para desligar só as gravações, apague `FIREBASE_ESCRITA_AGENTE_JSON` e reinicie. Para cortar um agente, tire o item dele de `AGENTES_API_TOKENS` e reinicie.

A conta de escrita, por si, alcança o banco inteiro: a limitação do que pode ser gravado está no código do servidor. Por isso a chave só pode existir no `.env` da VPS.

## Uso por REST

`POST /api/agente/<ferramenta>` com o mesmo cabeçalho e os parâmetros em JSON. Exemplo para `registrar_andamento`:

```json
{ "pae": "2026/1234567", "andamento": "Enviado ao jurídico", "simular": true }
```

Pedido recusado volta com código 422, `"gravado": false` e o motivo em `erro`.
