# Entrada de Paletes — leitura por câmera ou foto

## O que foi ajustado
- Mantida a leitura contínua da etiqueta pela câmera do aparelho.
- Adicionadas as opções **Tirar foto** (câmera traseira) e **Escolher da galeria** (imagem existente).
- A imagem é exibida para conferência. Ao tocar em **Ler foto**, o OCR reconhece o texto e preenche os mesmos campos da leitura ao vivo.
- A imagem e o OCR são processados no navegador, sem enviar a foto ao Supabase. Os campos reconhecidos continuam editáveis e devem ser conferidos antes de gravar.
- Atualizada a versão do cache offline para distribuir os arquivos novos.

## Atualizar o Supabase
Execute `supabase/atualizar_campos_etiqueta.sql` no SQL Editor do projeto antes de publicar, caso ainda não tenha feito.

## Publicar e usar
Substitua os arquivos do repositório pelos arquivos desta pasta e publique novamente. No celular, abra o sistema por HTTPS. Para foto, toque em **Tirar foto** ou **Escolher da galeria**, confira a etiqueta e toque em **Ler foto**. Revise os campos reconhecidos antes de confirmar a inclusão.
