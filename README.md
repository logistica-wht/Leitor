# Entrada de Paletes — correção de leitura Wheaton

## Correções
- Extração OCR mais tolerante a quebras de linha, espaços e acentos.
- Reconhecimento dos campos da etiqueta: código, produto, descrição, EAN, unidades, data, OP, pallet, turno, quantidade, frascos/embalagem, camadas, lastro, altura, volume, pesos, fabricação e empilhamento.
- O endereço do palete agora é opcional, para não impedir a gravação quando a etiqueta não contém endereço.
- A gravação no Supabase continua exigindo código da etiqueta, OP e pallet.

## Atualizar o Supabase
Execute `supabase/atualizar_campos_etiqueta.sql` no SQL Editor do projeto antes de publicar.

## Publicar
Substitua os arquivos do repositório pelos arquivos desta pasta e publique novamente. No celular, use HTTPS, câmera traseira e enquadre a etiqueta inteira. Confira os campos reconhecidos antes de confirmar.
