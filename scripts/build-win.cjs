// Gera o instalador do Windows (NSIS) a partir do Linux/macOS sem precisar do Wine.
// O electron-builder só roda o stub do instalador (via Wine) para extrair o desinstalador;
// no macOS ele usa um leitor binário puro em JS. Aqui forçamos esse mesmo caminho.
const macos = require("app-builder-lib/out/util/macosVersion");
macos.isMacOsCatalina = () => true;
process.argv.splice(2, 0, "--win", "nsis", "--x64", "--publish", "never");
require("electron-builder/out/cli/cli");
