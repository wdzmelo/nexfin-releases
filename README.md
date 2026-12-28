# NexFin - versões

Instaladores do NexFin. As atualizações do aplicativo (Configurações > Buscar atualização) vêm da aba Releases.

## Como lançar uma versão

1. Atualize `version` no `package.json` e faça commit.
2. Envie a tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. A aba **Actions** compila o instalador no Windows e cria a release com `NexFin-Setup-X.Y.Z.exe` e o `.sha256`.
