# DMA ADM no navegador

Mesmo painel do app DMA ADM (módulo `:admin`), em HTML e JavaScript puros, sem
dependências. Publicado no GitHub Pages a partir de um repositório público só
com esta pasta.

- `config.js`: endereço e chave pública do Supabase (a mesma que vai no app; não é segredo).
- Todo o acesso passa pelas funções `adm_*` do banco, que conferem o papel de quem chama:
  MASTER e ADM leem; só MASTER altera. Sem login de Master ou ADM, nada aparece.
