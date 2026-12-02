# Design

## 触发方式

属性面板只由右键图元后的径向菜单「查看属性」打开。左键仍只负责选中图元，不弹面板。

## 锚点与约束

面板锚点沿用 `anchorPropertyPanel`：贴在选中图元的屏幕矩形旁，钳在视口内，不平移镜头，不占顶栏单槽。标题栏拖动与切换图元重新锚定行为不变。

## 规格影响

`@req:r179` 的规则文案与场景标题改为右键触发；场景 GWT 步骤保持原样，因为步骤只验证锚点几何，与触发方式无关。

## 测试

`tests/e2e/studio/run.ts` 与 `tests/e2e/studio/conflict-run.ts` 已按右键径向菜单断言属性面板；`tests/bdd/steps/studio-web.ts` 的锚点步骤无需改动。
