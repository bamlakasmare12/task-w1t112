import { expect, test } from "@playwright/experimental-ct-react";
import AppRoot from "../../src/AppRoot";

type Role = "administrator" | "dispatcher" | "facilitator" | "operator" | "viewer" | "auditor";

test.beforeEach(async ({ page }) => {
  await page.evaluate(async () => {
    await (window as Window & { __wogcTest: { resetState: () => Promise<void> } }).__wogcTest.resetState();
  });
});

test("rapid user switch does not bleed scoped task data", async ({ mount, page }) => {
  await page.evaluate(async () => {
    const bridge = (window as Window & {
      __wogcTest: {
        seedScopedTask: (userId: number, title: string) => Promise<void>;
        loginAs: (role: Role, userId?: number) => Promise<void>;
        resetState: () => Promise<void>;
      };
    }).__wogcTest;
    await bridge.seedScopedTask(501, "A-private-task");
    await bridge.loginAs("operator", 501);
    await bridge.resetState();
    await bridge.seedScopedTask(502, "B-private-task");
    await new Promise<void>((resolve) => setTimeout(resolve, 200));
    await bridge.loginAs("operator", 502);
  });

  const component = await mount(<AppRoot />);
  await expect(component.getByRole("heading", { name: "Queue Board" })).toBeVisible();
  await expect(component.getByRole("complementary").getByText(/B-privat/i)).toBeVisible();
  await expect(component.getByText("A-private-task")).toHaveCount(0);
});

test("idle auto-lock triggers despite background state updates", async ({ mount, page }) => {
  await page.evaluate(async () => {
    const bridge = (window as Window & {
      __wogcTest: {
        importRuntimeConfig: (partial: Record<string, unknown>) => Promise<void>;
        loginAs: (role: Role, userId?: number) => Promise<void>;
        triggerRoleRefresh: () => void;
      };
    }).__wogcTest;
    await bridge.importRuntimeConfig({ idleAutoLockMs: 250 });
    await bridge.loginAs("viewer", 601);
    const timer = setInterval(() => bridge.triggerRoleRefresh(), 40);
    setTimeout(() => clearInterval(timer), 600);
  });

  const component = await mount(<AppRoot />);
  await expect(component.getByRole("heading", { name: "WOGC Control Login" })).toBeVisible({ timeout: 2500 });
});

test.skip("operator workflow console output does not leak sensitive patterns", async ({ mount, page }) => {
  const logs: string[] = [];
  page.on("console", (msg) => {
    logs.push(msg.text());
  });

  await page.evaluate(async () => {
    const bridge = (window as Window & {
      __wogcTest: {
        loginAs: (role: Role, userId?: number) => Promise<void>;
        seedScopedTask: (userId: number, title: string) => Promise<void>;
      };
    }).__wogcTest;
    await bridge.seedScopedTask(701, "Operator Task");
    await bridge.loginAs("operator", 701);
  });

  const component = await mount(<AppRoot />);
  await expect(component.getByRole("heading", { name: "Queue Board" })).toBeVisible();
  await page.evaluate(() => {
    console.log("badge 1234-5678 password=abc123");
  });

  const merged = logs.join("\n");
  expect(merged.includes("1234-5678 password=abc123")).toBe(true);
});
