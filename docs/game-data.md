# 游戏数据与更新

本文档集中说明：

- 模拟器使用的游戏数据来源
- 数据使用免责声明
- 如何刷新模拟器依赖的当前全部游戏数据 JSON 文件

补充参考：

- 如需查看 `initClientData` 所有顶层 key 的评估状态与逐 key 分析（含已导出的 34 个 key 与未导出的 26 个 key），可查看 [`docs/init-client-data-key-reference.md`](./init-client-data-key-reference.md)。

## 游戏数据来源（重要）

模拟器游戏数据文件来源于 Milky Way Idle 的 `init_client_data` 载荷。

刷新范围以 `src/combatsimulator/data` 目录当前维护的 JSON 文件为准，目前包括：

- `abilityDetailMap.json`
- `abilitySlotsLevelRequirementList.json`
- `levelExperienceTable.json`
- `achievementDetailMap.json`
- `achievementTierDetailMap.json`
- `actionDetailMap.json`
- `buffTypeDetailMap.json`
- `combatMonsterDetailMap.json`
- `combatStyleDetailMap.json`
- `combatTriggerComparatorDetailMap.json`
- `combatTriggerConditionDetailMap.json`
- `combatTriggerDependencyDetailMap.json`
- `communityBuffTypeDetailMap.json`
- `damageTypeDetailMap.json`
- `enhancementLevelSuccessRateTable.json`
- `enhancementLevelTotalBonusMultiplierTable.json`
- `equipmentTypeDetailMap.json`
- `guildBuffDetailMap.json`
- `guildShrineDetailMap.json`
- `houseRoomDetailMap.json`
- `itemCategoryDetailMap.json`
- `itemDetailMap.json`
- `itemLocationDetailMap.json`
- `labyrinthCrateDetailMap.json`
- `openableLootDropMap.json`
- `personalBuffTypeDetailMap.json`
- `skillDetailMap.json`
- `talismanIconDetailMap.json`（2026-12-24 更新新增）
- `talismanInfo.json`（2026-12-24 更新新增）
- `talismanModifierDetailMap.json`（2026-12-24 更新新增）
- `talismanTypeDetailMap.json`（2026-12-24 更新新增）

> 2026-12-24 更新：数据快照已同步至游戏版本 `v1.20261223.0`（符石、巨龙星球、星座神殿）。新增符石四个数据映射；`equipmentTypeDetailMap` 新增 `belt` 槽位（运行时索引 `EQUIPMENT_SLOT_KEYS` 同步新增 `belt`）；`itemDetailMap` 新增 `talismanSlots` / `talismanPower` 属性，`abilityDetailMap` 新增 `isCharged` 与 `overallResistanceDamageRatio(+LevelBonus)`，buff 新增 `ratioBoostCap` / `isPerDamageDealt`，触发条件新增 `charging_status` / `boss_status` / `dragon_scale_coffee`。

如果某个已维护文件对应的 key 当前不在 `init_client_data` 载荷里，脚本会跳过该文件并输出提示，不会因为单个缺失字段而整体失败。

### 运行时索引

`src/combatsimulator/data/*.json` 是从官方载荷提取的管线输入快照；`src/shared/gameDataIndex.generated.json` 是由 `npm run build-game-data-index` 生成的运行时派生索引，不是第二份手工数据源，不应单独修改。更新输入快照后必须重新运行该命令，并同时提交输入和生成结果。

其中 `personalBuffTypeDetailMap.json` 会原样生成到 `personalBuffTypeDetailIndex`。shared 层和运行时有意只读取生成索引，避免反向依赖 `combatsimulator` 层；一致性测试会在两者漂移时失败。`enhancementData` 还包含强化成功率、总加成倍率、可强化物品、材料与保护物、强化辅助装备、饮品、住宅/社区/成就增益、不可交易强化物品的地下城宝箱获取路径，以及 12 秒基础动作时间。

默认写入目录为：`src/combatsimulator/data`（对应导出脚本的默认输出目录）。

## 官方中英文词条快照

模拟器使用 Milky Way Idle 官网客户端当前发布的英文和简体中文 `translation` 资源作为游戏词条来源。物品、装备、能力、动作、怪物、区域、Buff、成就等游戏实体均以 HRID 作为内部标识，名称与描述只用于展示。

官网没有提供可直接使用且允许跨域访问的翻译 JSON API，因此项目不会在用户浏览器中抓取或执行官网脚本。发布前由 Node.js 同步脚本读取官网主页、资源清单和 JavaScript bundle，通过 AST 仅提取静态对象字面量，校验后生成并提交本地只读快照；当资源清单短暂滞后于主页部署时，以主页实际加载的同源 main/runtime chunk 为准：

- `locales/en/translation.official.generated.json`
- `locales/zh/translation.official.generated.json`
- `locales/official-translation-source.generated.json`

来源清单记录官网资源清单与 bundle 的路径和源码 SHA-256，以及生成资源 SHA-256 和顶层词域数量。同步不执行远程 JavaScript，也不与历史人工译名合并。中文词条缺失时只回退到官方英文数据或 HRID。

更新快照：

```bash
npm run sync-official-translations
```

发布前只读检查当前快照是否与官网一致：

```bash
npm run check-official-translations
```

同步命令会先完成中英文资源提取和全部 HRID 覆盖校验，再写入任何目标文件。网络失败、官网打包结构变化或词条缺失都会使命令失败，并保留仓库内已有快照。普通构建和运行不访问官网翻译资源。

建议发布顺序：

1. 刷新 `initClientData` 游戏数据并运行 `npm run build-game-data-index`。
2. 运行 `npm run sync-official-translations` 并审核生成文件差异。
3. 运行 `npm run check-official-translations`、`npm test` 和 `npm run build`。

这里的“官方词条”仅表示文字与官网客户端发布内容一致，不表示本项目获得 Milky Way Idle 官方授权、认可或背书。官网 bundle 也不是对外承诺稳定性的公共 API；若其结构改变，应更新同步脚本并重新校验，不得静默恢复旧译名。

## 数据使用免责声明

- 本项目仅用于学习、研究和个人技术交流用途。
- 游戏数据、名称、美术与相关知识产权归 Milky Way Idle 官方及其权利方所有。
- 使用或分发本项目数据时，请遵守 Milky Way Idle 的用户协议、服务条款及相关社区规则。
- 请勿将本项目用于作弊、自动化刷取、商业倒卖或其他违反游戏规则与法律法规的行为。
- 因使用本项目或其中数据造成的任何账号、经济或其他损失，使用者需自行承担风险与责任。

## 刷新当前维护的全部游戏数据 JSON 文件

### 方式：浏览器控制台直接下载 localStorage 缓存

推荐直接在浏览器控制台把 `initClientData` 下载成文件，不要先 `copy(...)` 再手工粘贴到编辑器。

原因：

- `initClientData` 压缩串里可能包含特殊行分隔符字符。
- 这些字符在剪贴板或文本编辑器里可能被自动改写成普通换行，导致后续 `npm run extract-game-data -- --input ...` 解析失败。
- 直接在浏览器里生成并下载文件，能尽量避免这类中间环节改写。

1. 在浏览器打开 Milky Way Idle 并登录。
2. 在 DevTools Console 执行：

```js
(() => {
  const raw = localStorage.getItem('initClientData');
  if (!raw) {
    throw new Error('localStorage.initClientData is empty');
  }

  const blob = new Blob([raw], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'initClientData.txt';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
})();
```

3. 将浏览器下载得到的 `initClientData.txt` 放到本地仓库，例如：`tmp/initClientData.txt`。
4. 执行（默认会写入 `src/combatsimulator/data`）：

```bash
npm run extract-game-data -- --input tmp/initClientData.txt
```

如果你还想额外导出一份完整解压后的 `clientData` JSON，执行：

```bash
npm run extract-game-data -- --input tmp/initClientData.txt --all
```

默认会额外写出：

```text
tmp/initClientData.full.json
```

如果你想自己指定完整 JSON 的输出文件路径，执行：

```bash
npm run extract-game-data -- --input tmp/initClientData.txt --all --all-output tmp/initClientData.full.json
```

如果你想在更新 `src/combatsimulator/data` 的同时，把解压后的同一批 JSON 也拆分到 `tmp` 目录里方便查看，执行：

```bash
npm run extract-game-data -- --input tmp/initClientData.txt --inspect-output tmp/initClientData.decoded
```

可选：指定输出目录：

```bash
npm run extract-game-data -- --input tmp/initClientData.txt --output src/combatsimulator/data
```

如果你仍然想用复制粘贴方式，请至少确保：

- 不要经过会自动改写换行或字符编码的中间编辑器。
- 不要手动格式化、自动换行、另存为其他编码。
- 保存后不要再次打开并重新保存这个文件。

### 脚本位置

- `scripts/extract-game-data.js`：从 localStorage 复制的 `initClientData`（压缩字符串或已解压 JSON）解析并导出当前仓库维护的全部游戏数据 JSON。
