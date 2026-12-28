# MWICombatSimulator

一个用于 **Milky Way Idle** 的非官方战斗模拟器、刷图推荐器与生活技能规划工具（纯前端，Vue 3 + Vite + Tailwind）。

## 项目简介

MWICombatSimulator 用于在本地运行战斗模拟与收益评估，帮助你对比配装、技能、触发器与战斗目标的收益与稳定性。

> 与游戏数据相关的来源说明、免责声明以及数据刷新流程，统一收录在 [`docs/game-data.md`](docs/game-data.md)。

## 主要功能

- **Home**：配置角色/目标/难度/时长并运行模拟，查看关键指标与构建快照
- **Queue**：基于“基线 + 多个变体”的多轮评分与排名，对比收益增量与波动
- **Advisor**：刷图推荐器，批量扫描 Solo/Group Zones 与 Labyrinth，输出目标排行
- **Enhancement**：比较不同保护阈值的期望成本，评估贤者之镜、分解价值、成本分位与预算成功率
- **Dungeon Calculator**：按期望值核算五个地下城与各难度档的宝箱和通关直接奖励收益，含税费、门票/宝箱钥匙成本（市场/自制）、宝箱钥匙 2% 回收与社区掉落加成，支持手动改价；「地牢总览」融合表可编辑每轮分钟（按「地牢 × 档位」独立设置），右侧成本列按「购买 / 制作」双口径分列、格内上行每日成本、下行每日收益（工具箱 574037 式排版），末尾给出利润差价（制作 − 购买），可排序、点击行切换当前组合，并支持用导入队伍一键模拟全部 15 个组合（默认 3 轮 × 24 小时，按组合平均每轮分别写回）
- **Skilling**：结合当前角色经验、背包/穿戴装备、Buff 与市场价格，按最低净成本/经验、均衡（可配置成本容忍度，以有限增加净成本换取更短耗时）或速度优先模式规划采摘、酿造、奶酪锻造、烹饪、制作和裁缝的逐级路线
- **Multi Results**：汇总多轮结果并支持导出 Excel
- **Import/Export**：支持导入导出；可配合 Tampermonkey 脚本从主站一键导入战斗、强化或生活技能所需的当前角色数据，支持 `milkywayidle.com` 与 `milkywayidlecn.com`；强化与生活技能导入的当前角色数据仅保留在当前页面会话，刷新后需重新导入；导入载荷附带官方估算市场价值快照（主站 WS 全量快照与 localStorage 官方估算优先、`marketplace.json` 合成中价兜底），驱动全局顶栏（Home/Queue/Advisor 等页面均可见）的资产分（Gear Score）徽章展示，Home 页角色与导入目标下拉另附分数后缀；载荷来源为合成中价时，资产分 tooltip / 明细与导入反馈均如实标注「合成中价」（与脚本状态栏一致），详见 [`scripts/mwi-main-site-import.README.md`](scripts/mwi-main-site-import.README.md)
- **官方中英游戏词条 + Web Workers**：发布前同步官网词条快照，运行时离线加载；worker 并行计算提升批量模拟速度
- **Parallel Worker Limit**：Settings 中保存的并行 worker 上限也会应用到 Home 页的批量 Zone / Labyrinth 模拟

## 符石词条

在首页装备腰带后，展开「战斗符石」选择词条和等级。选「无」可移除一行。符石腰带、巨龙腰带、猎户腰带分别提供 1、2、3 个槽位。换成槽位更少的腰带时，超出容量的符石会保留，换回后重新生效。

- 每枚符石最多 4 个不同词条，等级为 G1～G6。显示值已计入腰带强化后的符石威力。不同符石上的同名普通词条累加，带 ✦ 的同名特殊词条只取最高等级。
- 主站导入读取已装备符石，忽略背包里的符石和未确认的洗练结果。套用配装会一起替换腰带和符石。玩家配置和队列模板可保存符石，单独调整词条也可以加入队列比较。
- 战斗模拟支持 48 个战斗词条。首页预览显示静态属性，触发效果由 WASM 引擎在战斗中结算。
- 生活规划只计算采摘、酿造、奶酪锻造、烹饪、制作和裁缝适用的词条。导入角色后可调整「生活符石」。强化页可在「强化装备」里选择腰带和词条。两页的调整各自独立，刷新后需重新导入。当前不模拟挤奶、伐木、炼金、迷宫生活房间或符石制作与洗练。

### 模拟假设

以下细节尚未用游戏服务器实战数据校准。坚守在受到攻击时叠加并刷新 5 秒持续时间，最多 3 层。过量伤害按比例向下取整，等下次直接攻击命中首个目标时以真实伤害结算。回响每次施法判定一次，以一半强度重复伤害或治疗，不额外扣蓝。

生活规划按期望值估算丰饶的额外产出、招财的金币和顿悟的额外经验。振奋按触发概率折算当次行动的饮料加成，饮料消耗量和持续时间不变。强化按概率分别计算节用保留保护物品和顿悟获得双倍经验的情况，节用不影响贤者之镜。

## 采摘加工

采摘规划会比较使用加工茶和不使用加工茶的净收益，并计入已导入的加工增益。棉花、亚麻、竹子、蚕茧、光辉纤维和空灵纤维按对应布料配方转换。触发时消耗该种原料的整次普通掉落，每 2 份制成 1 份布料，余下的单份有 50% 概率制成 1 份布料。产物明细按期望值分别列出剩余原料与布料。精华和稀有掉落单独估值，暂不参与加工。

## 在线地址 / 部署地址

- Cloudflare Pages（全球地址）：`https://mwi-combatsi-mulator.pages.dev/`
- GitHub Pages：`https://azhu949.github.io/MWICombatSimulator/`

> 安装 Tampermonkey「主站一键导入」脚本后，在主站侧边栏点击 `战斗模拟器 / Combat Simulator` 会弹窗选择上述镜像地址。

## 快速开始（本地开发）

安装依赖：

```bash
npm install
```

启动开发环境（Vite）：

```bash
npm run dev
```

生产构建：

```bash
npm run build
```

> `npm run dev` / `npm run build` / `npm start` 会先执行 `node scripts/sync-userscript-to-public.mjs`，
> 把 `scripts/mwi-main-site-import.user.js` 同步到 `public/userscript/`（站点分发副本 + 版本与校验值元数据），
> 因此改完主站导入脚本后重新构建/启动即可，无需手动拷贝；站点侧副本的内容、校验值与信任边界见
> [`scripts/mwi-main-site-import.README.md`](scripts/mwi-main-site-import.README.md)。

主站导入脚本链接可通过构建变量 `VITE_MAIN_SITE_IMPORT_SCRIPT_URL` 覆盖；未定义时优先使用站点自身托管的副本（国内可直接访问），GreasyFork 作为海外备用来源。侧栏检测到「导入脚本待更新 / 可更新」时会先弹出渠道选择，由用户决定从站点还是 GreasyFork 更新。设置为空字符串会禁用安装按钮并显示待配置提示；无效或非 HTTP(S) 地址（例如 `false`）同样按禁用处理。

本地预览构建产物：

```bash
npm run preview
```

运行测试：

```bash
npm test
```

## 提交流程

为保持可读的提交历史，请遵循以下规范：

1. **格式化与逻辑分开提交**：先执行 `npm run format:fix`（或 `npx prettier --write .`）确认格式化基线一致，再添加逻辑改动。`npm run format:check` 可在提交前检查未格式化的文件。
2. **小步提交**：每个提交围绕一个功能/修复点，避免将不相关改动打包在同一提交中。
3. **提交信息**：使用 `feat:` / `fix:` / `refactor:` / `chore:` 前缀（如 `feat: 添加战斗卷轴续费逻辑`）。

## 常用文档

- [`docs/game-data.md`](docs/game-data.md)：游戏数据与官方中英文词条来源、同步/发布流程、使用免责声明，以及刷新当前维护数据的方法
- [`docs/user-guide.md`](docs/user-guide.md) / [`docs/user-guide.en.md`](docs/user-guide.en.md)：中英文图文使用教程，涵盖数据导入、战斗模拟、队列比较和专项工具
- [`docs/init-client-data-key-reference.md`](docs/init-client-data-key-reference.md)：`initClientData` 当前 48 个顶层 key 的作用、接入状态和导出情况对照表
- [`scripts/mwi-main-site-import.README.md`](scripts/mwi-main-site-import.README.md)：Tampermonkey「主站一键导入」脚本说明

## Fork 来源

本项目 fork 自 [shykai/MWICombatSimulatorTest](https://github.com/shykai/MWICombatSimulatorTest)。

## 开源协议

本项目以 MIT License 开源，详见 [LICENSE](LICENSE)。
