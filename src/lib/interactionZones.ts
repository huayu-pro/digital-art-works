/**
 * 全局交互区域语义契约（单点事实源）：
 * 同时服务于 useHoldToBreathe（长按空白区破茧）与 OpticalCursor（光学透镜光标状态感知），
 * 确保光标显示 HOLD 的每一寸空白处皆可真实响应长按破茧。
 */

export const HOLD_EXCLUSION_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [role="slider"], [data-no-ignite="true"], [data-physics-body="true"], [data-physics-interactive="true"], [data-memory-plate="true"], [data-cursor="soothe"]';

export type CursorSemanticMode =
  | 'hold'
  | 'develop'
  | 'physics-field'
  | 'physics-grab'
  | 'soothe'
  | 'interactive';

/**
 * 依据当前指针命中的 DOM 节点解析光学透镜光标的语义形态：
 * 1. 显式按钮 / 链接 / 滑块 / 交互微件 -> interactive（精准微环，不显示 HOLD）
 * 2. 第二幕暗房记忆切片画幅 -> develop（柔光显影圈）
 * 3. 第三幕物理场刚体 / 画布 -> physics-grab / physics-field（可拖拽星芒十字准星）
 * 4. 第四幕敏感裂纹擦拭卡 -> soothe（温柔扩散光晕）
 * 5. 其他不可破茧的 HUD/仪器表面 -> interactive
 * 6. 空白叙事呼吸区 -> hold（环内浮现极小 HOLD 字样）
 */
export function resolveCursorMode(target: EventTarget | null): CursorSemanticMode {
  if (!(target instanceof Element)) {
    return 'hold';
  }

  if (
    target.closest(
      'button, a, input, textarea, select, [role="slider"], [data-cursor="interactive"]',
    )
  ) {
    return 'interactive';
  }

  if (target.closest('[data-cursor="develop"], [data-memory-plate="true"]')) {
    return 'develop';
  }

  if (target.closest('[data-cursor="physics-grab"]')) {
    return 'physics-grab';
  }

  if (
    target.closest(
      '[data-cursor="physics-field"], [data-physics-body="true"], [data-physics-interactive="true"]',
    )
  ) {
    return 'physics-field';
  }

  if (target.closest('[data-cursor="soothe"]')) {
    return 'soothe';
  }

  if (target.closest(HOLD_EXCLUSION_SELECTOR)) {
    return 'interactive';
  }

  return 'hold';
}
