# API e MCP para agentes (Rosinha)

O agente fala com o sistema por um token próprio, sem login de usuário. Consultar e gravar usam credenciais separadas.

## O que o agente pode fazer

| Ferramenta | O que faz |
|---|---|
| `consultar_processo`, `saldo_contrato`, `vigencias`, `valores_pagos` | Só consulta |
| `registrar_andamento` | Troca o texto do andamento |
| `mover_etapa` | Muda a etapa do fluxo. A próxima etapa é aceita direto; pular ou voltar exige `motivo` |
| `marcar_checklist` | Marca itens do checklist do rito. Não desmarca |
| `preencher_campos_vazios` | Preenche o que falta. Nunca troca um valor existente |

As gravações aceitam `"simular": true`, que mostra o antes e o depois sem gravar. Não há como criar, excluir ou concluir processo.

Toda gravação entra na Auditoria com o nome do agente (ex.: "Rosinha (agente)"). Limite: 300 gravações por hora por agente.

## Como ligar

Nunca envie chaves ou tokens por chat ou e-mail.

1. **Conta de leitura.** No Google Cloud, no projeto do Firebase: IAM e administrador → Contas de serviço → Criar. Nome `agente-leitura`, papel **Leitor do Cloud Datastore**. Em Chaves, crie uma chave JSON.
2. **Conta de escrita.** Repita com o nome `agente-escrita` e o papel **Usuário do Cloud Datastore**.
3. **Token.** Na pasta do sistema na VPS, com o Node instalado: `node scripts/gerar-token-agente.mjs rosinha --escrita-processos`. Guarde o token; ele não aparece de novo. Sem `--escrita-processos`, o token só consulta.
4. **`.env` da VPS.** Preencha e reinicie o sistema:
   - `FIREBASE_LEITURA_JSON`: a chave do passo 1, em base64 (`base64 -w0 arquivo.json`)
   - `FIREBASE_ESCRITA_AGENTE_JSON`: a chave do passo 2, em base64
   - `AGENTES_API_TOKENS`: a lista mostrada no passo 3
5. **Apague** os arquivos JSON baixados.
6. **No agente**, cadastre o servidor MCP: endereço `https://<endereço do sistema>/mcp`, cabeçalho `Authorization: Bearer <token>`.

Para desligar só as gravações, apague `FIREBASE_ESCRITA_AGENTE_JSON` e reinicie. Para cortar um agente, tire o item dele de `AGENTES_API_TOKENS` e reinicie.

A conta de escrita, por si, alcança o banco inteiro: a limitação aos processos está no código do servidor. Por isso a chave só pode existir no `.env` da VPS.

## Uso por REST

`POST /api/agente/<ferramenta>` com o mesmo cabeçalho e os parâmetros em JSON. Exemplo para `registrar_andamento`:

```json
{ "pae": "2026/1234567", "andamento": "Enviado ao jurídico", "simular": true }
```

Pedido recusado volta com código 422, `"gravado": false` e o motivo em `erro`.
