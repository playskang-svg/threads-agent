import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
const browser = await chromium.launch({ headless: true });
const results = [];
mkdirSync("docs/screenshots", { recursive: true });
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(process.env.UI_BASE_URL || "http://127.0.0.1:3100", {
      waitUntil: "networkidle",
    });
    if (await page.getByRole("heading", { name: "운영실에 로그인" }).count())
      throw new Error("Login gate is visible");
    await page
      .getByRole("heading", { name: "운영 현황", exact: true })
      .waitFor();
    await page.screenshot({
      path: `docs/screenshots/overview-${width}.png`,
      fullPage: true,
    });
    for (const label of [
      "계정 관리",
      "콘텐츠 소스",
      "콘텐츠 큐",
      "실행 기록",
      "운영 설정",
    ]) {
      await page
        .getByRole("navigation")
        .getByRole("button", { name: label })
        .click();
      await page.getByRole("heading", { name: label, exact: true }).waitFor();
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        throw new Error(`Horizontal overflow: ${width} ${label}`);
    }
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "계정 관리" })
      .click();
    await page.getByRole("button", { name: "계정 추가", exact: true }).click();
    await page.getByRole("dialog").waitFor();
    await page.screenshot({
      path: `docs/screenshots/account-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "닫기", exact: true }).click();
    await page.reload({ waitUntil: "networkidle" });
    await page
      .getByRole("heading", { name: "운영 현황", exact: true })
      .waitFor();
    if (errors.length) throw new Error(errors.join("\n"));
    results.push({
      width,
      routes: 6,
      dialog: true,
      directEntry: true,
      reload: true,
      errors: 0,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
writeFileSync(
  "docs/ui-test-results.json",
  JSON.stringify(results, null, 2) + "\n",
);
console.log(JSON.stringify(results));
