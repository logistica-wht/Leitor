# Entrada de Paletes — GitHub Pages + Supabase

Aplicação web instalável (PWA) para leitura contínua de etiquetas pela câmera, reconhecimento OCR no navegador, conferência dos campos e gravação no Supabase. A imagem da câmera **não é fotografada, armazenada nem enviada**: o OCR processa quadros temporários no próprio navegador.

## Arquivos

- `index.html`: tela principal.
- `style.css`: aparência responsiva.
- `app.js`: câmera, OCR, validação, armazenamento local e sincronização.
- `config.js`: credenciais públicas do Supabase (preencher antes de publicar).
- `manifest.webmanifest`: configuração PWA.
- `sw.js`: cache básico para instalação/offline.
- `icons/`: ícones gerados a partir da imagem enviada.
- `supabase/schema.sql`: criação da tabela e política inicial.

## 1. Configurar o Supabase

1. Crie um projeto no Supabase.
2. Abra **SQL Editor** e execute `supabase/schema.sql`.
3. Em **Project Settings > API**, copie a Project URL e a chave `anon`/`public`.
4. Edite `config.js` e substitua os dois valores de exemplo.
5. Nunca use a chave `service_role` no navegador ou no GitHub.

A tabela criada é `public.entrada_paletes`, com documento, ordem de produção, pallet, endereço e data/hora.

### Segurança

O SQL incluído permite INSERT público pela chave anon para facilitar o primeiro teste. Isso significa que qualquer pessoa que acesse o site pode tentar enviar registros. Para uso corporativo real, configure Supabase Auth, restrinja a política para `authenticated` e implemente login antes de divulgar o endereço do site. A chave anon é pública por definição; a segurança depende das políticas RLS.

## 2. Publicar no GitHub Pages

1. Crie um repositório GitHub, por exemplo `entrada-paletes`.
2. Envie todos os arquivos e pastas deste pacote para a raiz do repositório.
3. No GitHub, abra **Settings > Pages**.
4. Em **Build and deployment**, escolha **Deploy from a branch**.
5. Selecione `main` e `/ (root)` e salve.
6. Aguarde a publicação e abra a URL HTTPS apresentada pelo GitHub.

A câmera exige HTTPS (ou localhost). No Android, abra o endereço publicado no Chrome, permita a câmera e use o menu **Adicionar à tela inicial** para instalar.

## 3. Como usar

1. Abra o app e toque em **Abrir câmera e ler**.
2. Permita o acesso à câmera traseira.
3. Centralize a etiqueta na moldura e mantenha-a nítida.
4. Confira documento, OP, pallet e endereço preenchidos.
5. Toque em **Confirmar e incluir palete**.
6. Os dados ficam salvos no aparelho e são enviados ao Supabase quando configurado/conectado.
7. Use **Baixar Excel** para exportar os registros locais.

## 4. Ajuste do OCR à etiqueta real

O reconhecimento é feito por Tesseract.js em português/inglês. O parser inicial procura rótulos como DOCUMENTO/NF, ORDEM/OP, PALLET/PLT e ENDEREÇO/LOCALIZAÇÃO. Se a etiqueta da empresa usar outros nomes, ajuste as expressões regulares na função `extractFields()` em `app.js`.

**Observação:** a imagem enviada nesta solicitação foi usada como ícone do aplicativo; ela é uma ilustração de câmera, não uma etiqueta de palete. Para automatizar a extração com alta precisão, será necessário testar o OCR com uma etiqueta real e adaptar os rótulos e posições.

## 5. Limitações importantes

- O navegador precisa de permissão de câmera e conexão inicial para carregar as bibliotecas CDN.
- A leitura depende de iluminação, foco, qualidade de impressão e orientação.
- OCR pode confundir 0/O, 1/I, 5/S. A conferência antes de gravar evita registros incorretos.
- O cache PWA é básico; a primeira abertura precisa de internet para carregar bibliotecas externas.
- Os registros locais ficam no armazenamento do navegador daquele aparelho. Para sincronização entre usuários, configure corretamente o Supabase.
