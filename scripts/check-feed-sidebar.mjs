// Read-only acceptance check for the populated local library.
import { chromium, webkit, expect } from "@playwright/test";

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({
      baseURL: "http://localhost:3127",
      viewport: { width: 1512, height: 940 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.name));
    await page.goto("/feed");
    const tabs = page.getByRole("navigation", { name: "Feed view" });
    for (const name of ["Latest", "For you", "Trending", "Latest"]) {
      const tab = tabs.getByRole("link", { name, exact: true });
      if ((await tab.getAttribute("aria-current")) !== "page") await tab.click();
      await expect(tab).toHaveAttribute("aria-current", "page");
      if (name === "Trending") {
        await expect(page.getByText("Nothing's trending yet.", { exact: true })).toBeVisible();
        continue;
      }
      const posts = page.locator("main article[data-post]");
      await expect(posts.first()).toBeVisible();
      const sidebar = page.locator('aside[aria-label="Discover"]');
      await expect(sidebar).toBeVisible();
      await expect(sidebar.locator("section h2").first()).toBeVisible();
      await expect
        .poll(() =>
          sidebar.evaluate((el) => {
            const main = new Set(
              Array.from(
                document.querySelectorAll("main article[data-post]"),
                (post) => "/posts/" + post.dataset.post,
              ),
            );
            return Array.from(el.querySelectorAll('a[href^="/posts/"]')).filter((link) =>
              main.has(link.pathname),
            ).length;
          }),
        )
        .toBe(0);
    }
    await page.goto("/feed?view=unanswered");
    const questions=page.locator("main article[data-post]");
    await expect(questions.first()).toBeVisible();
    await expect(questions.getByRole("link",{name:/^\d+ repl(y|ies)$/})).toHaveCount(0);
    await expect(questions.getByRole("link",{name:"Reply",exact:true})).toHaveCount(await questions.count());
    for(const [path,width] of [["/",320],["/clubs/kernel",600]]){
      const narrow=await browser.newPage({baseURL:"http://localhost:3127",isMobile:true,hasTouch:true,viewport:{width,height:844}});
      narrow.on("pageerror",error=>errors.push(error.name));
      await narrow.goto(path);
      await expect(narrow.getByRole("combobox",{name:"Theme"})).toBeEnabled();
      await narrow.addStyleTag({content:"html { font-size: 200% !important }"});
      await narrow.evaluate(()=>document.fonts.ready);
      expect(await narrow.evaluate(()=>getComputedStyle(document.documentElement).fontSize)).toBe("32px");
      expect(await narrow.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await narrow.close();
    }
    expect(errors).toEqual([]);
    console.log(engine.name(), "Feed sidebar passed");
  } finally {
    await browser.close();
  }
}
