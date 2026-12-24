# npm 发布调研报告：wodeagent CLI

> 调研日期：2026-12-24。目标：让用户 `npm install -g wodeagent` 之后，可在任意目录直接执行 `wodeagent` 命令。所有结论均标注一手来源（见文末来源列表，正文以 [S1] 等引用）。
>
> 后续更新（2026-12-24）：代码库已改用 Bun 管理依赖（`packageManager: bun@1.4.3`，提交 `bun.lock`，移除 `pnpm-lock.yaml`），CI 发布流程改为 `bun install --frozen-lockfile` + `bun pm pack --dry-run` + `bun publish --access public`，详见 `.github/workflows/publish.yml`。包名已改为 `@jevi/wodeagent`（`bin` 命令名仍是 `wodeagent`，安装命令为 `npm install -g @jevi/wodeagent`）。下方「本项目现状」表格保留调研当时的记录。

## 一、结论摘要

1. **本项目可以发布为 node 兼容的 npm 包**：`src/` 下没有任何 Bun 专有 API（无 `Bun.*` 调用、无 `bun:` 内建模块导入），只用 `child_process`、`process`、Ink/React、langchain 等 Node 生态库 [S9]。当前用 `bun run` 启动只是开发习惯，不是运行时绑定。
2. **发布前最关键的一步：加一个构建步骤，把 TSX 入口编译成带 shebang 的 JS 文件，并在 package.json 里声明 `bin` 字段。** Node 无法直接运行 `.tsx`（JSX 不被 type stripping 支持）[S7]，所以现在仓库里不存在任何「可直接执行的入口文件」；`main: "index.js"` 指向的文件也不存在 [S9]。
3. 备选路线 `bun build --compile`（单文件二进制）可行但不推荐作为首选：产物是平台相关的独立二进制（内嵌 Bun 运行时），经 npm 分发需要按平台出多个产物，bun 官方文档没有给出经 npm 分发的指引 [S8]。本项目代码 node 兼容，走「纯 JS + `#!/usr/bin/env node`」路线最简单、跨平台最好。
4. 包名 `wodeagent` 目前在 npm registry 上不存在（registry 返回 404，2026-12-24 查证）[S10]，可用；但注意 name+version 一旦发布即永久占用 [S4]。

## 二、本项目现状

| 项 | 现状 | 说明 |
|---|---|---|
| 包名 | `wodeagent` | registry 上未被占用 [S10] |
| 版本 | `1.0.0` | |
| 入口 | `src/main.tsx`（Ink TUI，含全屏/备用屏幕缓冲区逻辑） | `package.json` 的 `main: "index.js"` 指向不存在的文件 [S9] |
| 运行时判断 | **Node 兼容**。`src/` 内 grep 无 `Bun.`、无 `bun:` 导入；`start` 脚本为 `bun run -b src/main.tsx`，仅是开发期启动方式 [S9] | bun 1.4.3 与 node v24.16.0 均可用 |
| `bin` 字段 | 无 | 发布后用户得不到任何命令 |
| `files` 字段 | 无 | 缺省为 `["*"]`，全目录打包 [S1] |
| `engines` 字段 | 无 | 对 node 版本无任何声明 [S1] |
| 构建脚本 | 无（只有 `start` 和占位 `test`） | 无 tsconfig.json、无 typescript 依赖 |
| 模块系统 | `"type": "module"`（ESM） | |
| 包管理器 | pnpm（`packageManager: pnpm@12.30.1`，有 pnpm-lock.yaml） | lock 文件永不发布 [S1] |
| 文档约定 | 仓库无 docs/、notes/、README、任何 .md | 本报告为新建 docs/ 目录下的首份文档 |

## 三、发布所需改动

### 1. 构建入口（最关键）

TSX/JSX 必须先编译成 JS。Node 内置的 type stripping（v23.6.0 起默认开启，v24.12.0/v25.2.0 起 stable）**明确不支持 `.tsx`**：「`.tsx` files are unsupported」[S7]。可选方案：

- `bun build src/main.tsx --target=node --outfile=dist/cli.js`（bun bundler 支持 `--target=node` 产出 node 可跑的 JS [S6]）；
- 或 esbuild / tsc + JSX 转换。

产物 `dist/cli.js` 第一行加 shebang：`#!/usr/bin/env node`。npm 官方文档明确要求：「make sure that your file(s) referenced in `bin` starts with `#!/usr/bin/env node`; otherwise, the scripts are started without the node executable!」[S1]

shebang 行长注意：Linux 内核解析 shebang 的缓冲区为 `BINPRM_BUF_SIZE = 256` 字节（`include/uapi/linux/binfmts.h`），解释器路径被截断时 `load_script` 返回 `-ENOEXEC`，脚本直接无法执行（`fs/binfmt_script.c`）[S5]。所以 shebang 保持一行、极短，不要把参数塞进去。

### 2. package.json 改动

```jsonc
{
  "bin": { "wodeagent": "./dist/cli.js" },   // map 写法：命令名 -> 文件路径 [S1]
  "main": "./dist/cli.js",                    // 修掉指向不存在的 index.js
  "files": ["dist"],                          // 只发布构建产物 [S1]
  "engines": { "node": ">=22.18" },           // 按实际测试过的最低版本写 [S1]
  "scripts": {
    "build": "bun build src/main.tsx --target=node --outfile=dist/cli.js",
    "prepublishOnly": "npm run build"
  }
}
```

- `bin` 两种写法：map（`{"命令名": "文件"}`）或单 executable 时直接给路径字符串（命令名默认取包名）[S1]。
- `files` 缺省为 `["*"]`；`package.json`、`README`、`LICENSE`、`main` 指向的文件、`bin` 里的文件**无论是否列出都会包含**；`node_modules`、`pnpm-lock.yaml`、`.git` 等永远排除且无法用 files 找回 [S1]。
- `engines` 默认只是建议：「Unless the user has set the `engine-strict` config flag, this field is advisory only」[S1]。

### 3. 发布前验证

- `npm pack --dry-run` 预览将打包的文件 [S4]。
- `npm link`（或 `npm install -g .`）本地验证全局命令可用 [S1][S3]。

### 4. 发布流程

- 前置：`npm login`（或 `npm adduser`）[S4]。
- 非 scoped 包（如 `wodeagent`）默认即 public；scoped 包（`@scope/name`）默认 restricted，公开需 `--access public`：「Unscoped packages cannot be set to `restricted`」，新包默认 public [S4]。
- 同名同版本不能重复发布，且「that specific name and version combination can never be used again, even if it is removed with npm unpublish」——发坏了只能递增版本号 [S4]。
- 可选 `--provenance`：仅在受支持的云 CI/CD 上可用，把包公开关联到构建来源 [S4]。

## 四、`npm install -g` 后的执行机制

1. **包落盘位置**：全局安装时包进 `{prefix}/lib/node_modules/wodeagent`（Windows 无 lib 层，为 `{prefix}/node_modules`）；`prefix` 默认是 node 安装位置（多数系统 `/usr/local`，Windows 为 `%AppData%\npm`）[S3]。
2. **命令链接**：「When in global mode, executables are linked into `{prefix}/bin` on Unix, or directly into `{prefix}` on Windows」[S3]。Unix 上是在 `{prefix}/bin/wodeagent` 建符号链接指向包内 `dist/cli.js`；Windows 上 npm 生成一个 cmd 包装文件（`wodeagent.cmd`）来执行该脚本 [S1]。
3. **任意目录可执行的前提**：`{prefix}/bin`（Windows 为 `{prefix}`）在 PATH 里——npm 文档原话「Ensure that path is in your terminal's `PATH` environment to run them」[S3]。用 `npm prefix -g` 可查前缀位置。
4. **解释器选择**：Unix 上内核读 shebang 决定用哪个解释器（`#!/usr/bin/env node` → 找 PATH 里的 node）[S1][S5]；Windows 上由 npm 生成的 .cmd shim 负责调 node。
5. **npx 替代路径**：未全局安装时 `npx wodeagent` 会把包装进 npm cache 临时目录并加入 PATH 执行；包的 bin 字段只有单一条目时 npx 直接推断该命令 [S2]。

## 五、风险与注意事项

1. **Bun 依赖风险（当前为零，但要守住）**：现在 `src/` 无 Bun 专有 API [S9]。若未来引入 `Bun.file`、`bun:sqlite` 等，shebang 就得改成 `#!/usr/bin/env bun`，等于强制用户全局装 bun——对 CLI 分发是重大门槛。bun 的 `--compile` 路线虽能产出「不装 Node/Bun 即可运行」的单文件（内嵌 Bun 运行时副本）[S8]，但产物按 6 组 target（linux/windows/darwin × x64/arm64，Linux 还分 glibc/musl）区分 [S8]，且 bun 官方文档未提供经 npm 分发的指引 [S8]；Linux 产物仍依赖目标机的 libc [S8]。经 npm 分发原生二进制通常要走「平台专属 optionalDependencies」模式，复杂度显著上升。
2. **名字冲突**：包名 `wodeagent` 全局唯一，registry 已验证未被占用（2026-12-24，404）[S10]，但要尽快占住；name+version 发布后永久占用 [S4]。另外 **bin 命令名**（`wodeagent`）与别的包重名时，npm 官方文档未描述冲突处理（package.json 文档只讲链接机制 [S1]）；实际行为（后装者覆盖先装者的链接）未经一手来源证实，此点存疑，建议保持命令名足够独特。
3. **Windows**：npm 生成 .cmd shim [S1]；Ink TUI 在 Windows Terminal 下可用，但全屏备用屏幕序列（`\x1b[?1049h`）在旧版 conhost 下表现未知，建议 CI 或真机验证。
4. **engines 不匹配**：默认只警告不拦截（除非用户开 `engine-strict`）[S1]；声明过低会放用户进不来，声明过高会误伤。以实际跑过的最低 node 版本为准（本机 node v24.16.0 可作基线）。
5. **shebang 截断**：Linux 上 shebang 解析缓冲仅 256 字节 [S5]，别写长 shebang。
6. **`main` 字段现指向不存在的 `index.js`** [S9]，发布前应修正（虽然 files 规则保证 bin 文件必被打包 [S1]，但 main 错误会影响别人 `import` 此包）。
7. **运行时外部依赖**：`src/main-agent/mainAgent.ts` 用 `ChatOpenAI`（@langchain/openai）与 deepagents，运行时需要 API key 等环境变量——文档里要写清，否则用户装完即报错。
8. **lock 文件**：pnpm-lock.yaml 属永远不发布清单 [S1]，无需处理。

## 六、来源列表

- [S1] npm package.json 文档（bin / files / engines / shebang 要求）：https://docs.npmjs.com/cli/v11/configuring-npm/package-json
- [S2] npm npx 文档：https://docs.npmjs.com/cli/v11/commands/npx
- [S3] npm folders 文档（全局 prefix、bin 链接位置、PATH）：https://docs.npmjs.com/cli/v11/configuring-npm/folders
- [S4] npm publish 文档：https://docs.npmjs.com/cli/v11/commands/npm-publish
- [S5] Linux 内核源码：https://raw.githubusercontent.com/torvalds/linux/master/include/uapi/linux/binfmts.h （`BINPRM_BUF_SIZE 256`）；https://raw.githubusercontent.com/torvalds/linux/master/fs/binfmt_script.c （shebang 解析与 `-ENOEXEC`）
- [S6] Bun bundler 文档（`--target=node`、bun shebang 默认 target）：https://bun.com/docs/bundler
- [S7] Node.js TypeScript 支持文档（type stripping 版本史、`.tsx` 不支持）：https://nodejs.org/api/typescript.html
- [S8] Bun standalone executables 文档（`--compile`、内嵌运行时、target 矩阵、libc 依赖）：https://bun.com/docs/compiler/executables
- [S9] 本项目仓库实测：`package.json`、`src/main.tsx`、`src/main-agent/mainAgent.ts`、`src/tui/App.tsx`；grep 全 `src/` 无 `Bun.`/`bun:` 引用；根目录无 tsconfig、无 README、无 docs/
- [S10] npm registry 查证：https://registry.npmjs.org/wodeagent → HTTP 404（2026-12-24）