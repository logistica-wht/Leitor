# Entrada de Paletes — versão ajustada para etiqueta Wheaton

- Câmera traseira priorizada; moldura vertical para enquadrar a etiqueta inteira.
- OCR recorta quase toda a imagem para não perder cabeçalho, códigos ou dados do rodapé.
- Campos ampliados para código, produto, EAN, OP, pallet, medidas, pesos e fabricação.
- Exportação Excel inclui os novos campos.
- Credenciais Supabase ficam em `config.js`.

## Atualizar banco existente
No Supabase SQL Editor, execute `supabase/atualizar_campos_etiqueta.sql` para adicionar as novas colunas sem apagar os dados antigos.

## Publicar
Substitua os arquivos do repositório pelos desta pasta e publique novamente no GitHub Pages. Use o celular na vertical, permita a câmera traseira, afaste o aparelho até a etiqueta inteira caber na moldura e toque para focar. A conferência manual continua obrigatória antes de gravar.
