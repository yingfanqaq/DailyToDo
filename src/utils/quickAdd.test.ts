import { describe, expect, it } from "vitest";
import type { Section } from "../types";
import { parseQuickAdd } from "./quickAdd";

const sections = [{ id: "s1", name: "科研" }, { id: "s2", name: "English" }] as Section[];

describe("parseQuickAdd", () => {
  it("leaves ordinary messages to the agent", () => {
    expect(parseQuickAdd("我完成了 45 分钟听力", sections)).toBeNull();
  });
  it("reads duration, section, day and priority in any order", () => {
    expect(parseQuickAdd("+ 读 Mip-NeRF 45分钟 #科研 明天 !", sections)).toEqual({
      title: "读 Mip-NeRF", estMinutes: 45, section: sections[0], core: true, tomorrow: true
    });
    expect(parseQuickAdd("＋1小时30分钟 shadowing #english", sections)).toMatchObject({ title: "shadowing", estMinutes: 90, section: sections[1] });
    expect(parseQuickAdd("+ 散步半小时", sections)).toMatchObject({ title: "散步", estMinutes: 30 });
  });
  it("does not eat text that only looks like a marker", () => {
    expect(parseQuickAdd("+ 复现 LGM3 Model #不存在", sections)).toMatchObject({ title: "复现 LGM3 Model #不存在", estMinutes: null, section: null });
    expect(parseQuickAdd("+ 写明天的发言稿", sections)).toMatchObject({ title: "写明天的发言稿", tomorrow: false });
  });
});
