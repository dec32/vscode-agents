mac_code := "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"
code := env("VSCODE_BIN", if path_exists(mac_code) == 'true' { mac_code } else { "code" })

# 查看开发命令
default:
    @just --list

# 在新的扩展开发宿主中运行，可指定测试项目目录
dev folder=".":
    npm run build
    "{{code}}" --new-window --extensionDevelopmentPath="$PWD" "{{folder}}"

# 运行单元测试
test:
    @if [ ! -x node_modules/.bin/svelte-check ] || [ package-lock.json -nt node_modules/.package-lock.json ] || [ package.json -nt node_modules/.package-lock.json ]; then just deps; fi
    npm test

# 从锁文件重新安装打包工具
deps:
    npm ci --prefer-offline --no-audit --no-fund --ignore-scripts

# 测试后生成 VSIX
package: test
    mkdir -p dist
    node_modules/.bin/vsce package --no-dependencies --allow-missing-repository --skip-license --out dist/vscode-agents.vsix

# 打包并安装到本机 VS Code，支持覆盖同版本
install: package
    "{{code}}" --install-extension "$PWD/dist/vscode-agents.vsix" --force
