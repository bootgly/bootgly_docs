---
desc: Demo ao vivo em PHP WebAssembly do componente base Separator da CLI do Bootgly — linhas divisórias com título em largura total.
---

# Separator

A demo oficial do Separator roda ao vivo abaixo — código real do framework em PHP 8.4 WebAssembly, no seu navegador. Use o botão de código-fonte no terminal para ler o arquivo PHP exato sendo executado.

## Linhas de largura total com título

A demo desenha uma linha simples de ponta a ponta do terminal, depois títulos à esquerda, ao centro e à direita, os glifos `Double`, `Heavy` e de padrão com suas próprias cores, e uma linha fixa de 32 colunas cujos títulos longos e largos são cortados para caber.

<d-block-terminal engine="bootgly-cli" title="Separator — demo ao vivo" command="demo 63" height="360">
Toda linha termina na última coluna: títulos são medidos pelas colunas que mostram, e um título largo demais para a linha é cortado com `…`, nunca quebrado.
</d-block-terminal>

Em saída não interativa (pipes, CI) as mesmas linhas são renderizadas com zero códigos de escape.

O componente está documentado no [overview do Separator](/manual/CLI/UI/Base/Separator/overview/).
