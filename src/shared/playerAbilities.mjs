// 玩家配置允许保留未知技能以兼容新版本，仅排除已确认的怪物专用技能。
export function isMonsterOnlyAbility(hrid) {
  return hrid === '/abilities/dragonbreath' || hrid === '/abilities/meteor_shower';
}
