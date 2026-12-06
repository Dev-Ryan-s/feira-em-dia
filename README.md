# Feira em Dia

Aplicacao web para planejar compras, guardar feiras no PostgreSQL e comparar produtos e valores ao longo do tempo. O backend serve o frontend e a API no mesmo dominio.

## Requisitos

- Node.js 20 ou superior e npm.
- Uma instancia PostgreSQL. O projeto funciona com PostgreSQL local ou com Neon.

## Instalar Node.js

Baixe a versao LTS em [nodejs.org](https://nodejs.org/) e instale-a. Depois, abra um terminal novo e confira:

```powershell
node --version
npm --version
```

## Instalar dependencias

Na pasta do projeto:

```powershell
npm.cmd install
```

## Configurar PostgreSQL localmente

Crie um banco vazio chamado `feira_em_dia` no PostgreSQL. A aplicacao cria as tabelas na primeira inicializacao e preserva os dados em reinicializacoes.

## Configurar o Neon

1. Crie uma conta em [neon.tech](https://neon.tech/) e um projeto PostgreSQL.
2. No painel do projeto, abra **Connect** e copie a connection string PostgreSQL. Use a URL do banco (de preferencia a URL pooled do Neon) e mantenha o SSL habilitado.
3. Configure essa URL na variavel `DATABASE_URL`. O servidor reconhece o host `*.neon.tech` e conecta usando TLS.

## Arquivo `.env`

Copie o modelo e preencha as variaveis:

```powershell
Copy-Item .env.example .env
```

Exemplo de `.env` local:

```env
PORT=3000
DATABASE_URL=postgresql://usuario:senha@localhost:5432/feira_em_dia
JWT_SECRET=cole-aqui-um-segredo-aleatorio-com-pelo-menos-32-caracteres
NODE_ENV=development
RESEND_API_KEY=re_...
EMAIL_FROM=Feira em Dia <conta@seudominio.com>
APP_URL=http://localhost:3000
EMAIL_MODE=console
```

Gere um segredo imprevisivel com:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Nunca envie `.env` ou credenciais ao GitHub. O `.gitignore` ja exclui esse arquivo.

## Iniciar localmente

Modo normal:

```powershell
npm.cmd start
```

Modo de desenvolvimento com reinicio automatico:

```powershell
npm.cmd run dev
```

Abra <http://localhost:3000>. O endpoint `/api/health` informa quando o servidor e o banco estao acessiveis.

## APK Android

O botao **Baixar APK** antes do login baixa o aplicativo Android independente. A interface e incluida no APK, entao e possivel criar e salvar feiras, gerenciar categorias, consultar o historico e comparar precos sem internet. Na primeira abertura offline, toque em **Continuar sem internet**; o rascunho e os dados ficam salvos no aparelho. O rascunho atual permanece local ate a feira ser salva.

Login, cadastro, confirmacao de e-mail e recuperacao de senha precisam de internet. Quando estiver conectado, entre na conta desejada para sincronizar feiras salvas e categorias; se a conexao cair durante o envio, o aplicativo pode repetir a sincronizacao sem duplicar feiras. Dados locais pendentes ficam associados a conta usada na sincronizacao. Limpar os dados do aplicativo ou desinstala-lo remove os dados que ainda nao foram sincronizados. No Android, permita a instalacao desta origem se solicitado e abra o APK baixado para instalar. APK nao pode ser instalado em iPhone/iPad.

Para gerar e publicar outra versao:

1. Instale o Android SDK e JDK 17 ou superior.
2. Crie um keystore PKCS12 em `android/signing/feira-em-dia-release.p12` com `keytool -genkeypair -v -keystore android\signing\feira-em-dia-release.p12 -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 10000 -alias feira-em-dia-release` e configure `android/signing.properties` com `storeFile=signing/feira-em-dia-release.p12`, `storePassword`, `keyAlias=feira-em-dia-release` e `keyPassword`.
3. Execute `android\gradlew.bat -p android :app:copyReleaseApk` no Windows ou `./android/gradlew -p android :app:copyReleaseApk` no macOS/Linux.
4. Publique a nova versao do site junto com `public/downloads/feira-em-dia.apk`. Preserve o keystore e as senhas para que futuras atualizacoes possam ser instaladas sobre a versao existente.

## Testes

Os testes de integracao exercitam cadastro, login, autenticacao, isolamento de dados, salvamento, historico, comparacao, categorias e exclusao. Eles usam o banco apontado por `DATABASE_URL`; portanto, configure um banco de teste antes de executar:

```powershell
npm.cmd test
```

Os testes criam e removem suas contas de teste. Use um banco separado de producao.

## Enviar ao GitHub

Crie um repositorio vazio no GitHub e, a partir da pasta do projeto:

```powershell
git init
git add .
git commit -m "Criar Feira em Dia"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git
git push -u origin main
```

Confirme que `.env` nao aparece entre os arquivos preparados antes de enviar.

## Publicar no Render

1. Envie o projeto ao GitHub.
2. No Render, crie um **Web Service** conectado ao repositorio.
3. Escolha um ambiente Node e configure:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. Em **Environment**, crie `DATABASE_URL` com a connection string do Neon e `JWT_SECRET` com pelo menos 32 caracteres, e defina `NODE_ENV=production`. O Render fornece `PORT`.
5. Publique o servico e abra a URL gerada. Verifique `/api/health`.

O cadastro exige confirmacao por e-mail. Nao sao necessarias credenciais Resend para o servidor iniciar, mas sem um provedor de e-mail configurado o cadastro retorna indisponibilidade, em vez de criar uma conta que nao pode ser confirmada. A integracao existente suporta Resend: para usa-la em producao, configure `EMAIL_MODE=api`, `RESEND_API_KEY` e `EMAIL_FROM` com credenciais validas de um remetente verificado. Nao use `EMAIL_MODE=console` em producao; esse modo apenas simula o envio fora de producao. `APP_URL` e opcional; quando definido, deve apontar para a URL publica do servico e e usado nos links de redefinicao de senha.

O deploy nao foi executado por este projeto; e necessario configurar suas contas e credenciais no GitHub, Neon e Render.

## Privacidade e persistencia

- Senhas sao armazenadas como hash bcrypt.
- A sessao usa JWT em cookie `HttpOnly`, `SameSite=Strict` e `Secure` em producao.
- Consultas de feiras, comparacoes e categorias sempre filtram pelo usuario autenticado.
- O salvamento da feira e dos itens acontece em uma transacao PostgreSQL.
- Cada feira salva e um registro historico independente. Criar uma nova lista nao apaga feiras anteriores.
- Contas novas exigem confirmacao por codigo de seis digitos.
- O login usa e-mail e senha, mantendo a confirmacao de e-mail e a recuperacao de senha.
- Codigos e tokens sensiveis sao armazenados por hash ou criptografia; sessoes sao persistidas no PostgreSQL e podem ser revogadas.
- A recuperacao de senha usa links aleatorios armazenados por hash, com validade de 15 minutos e revogacao das sessoes apos a redefinicao.
