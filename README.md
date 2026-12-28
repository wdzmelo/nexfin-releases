# NexFin - versões

Instaladores do NexFin. As atualizações do aplicativo (Configurações > Buscar atualização) vêm da aba Releases.

## Como lançar uma versão

1. Atualize `version` no `package.json` e envie para a `main`.
2. Se a release `vX.Y.Z` ainda não existir, a aba **Actions** compila o instalador no Windows e cria a release com `NexFin-Setup-X.Y.Z.exe` e o `.sha256` (a tag é criada junto).
