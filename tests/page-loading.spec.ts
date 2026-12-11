import { expect, test, type Page, type Route } from "@playwright/test";

const user = {
  id: "loading-teacher",
  fullName: "Giáo viên kiểm thử tải trang",
  email: "loading@example.test",
  role: "teacher",
  isEmailVerified: true,
};
const students = Array.from({ length: 235 }, (_, index) => ({
  id: (index + 1).toString(16).padStart(24, "0"),
  teacherId: user.id,
  fullName: `Học sinh ${String(index + 1).padStart(3, "0")}`,
  studentCode: `HS${String(index + 1).padStart(3, "0")}`,
  gender: "male",
  status: "active",
  gradeLevel: "5",
}));

async function setup(page: Page) {
  await page.addInitScript((profile) => {
    const payload = btoa(JSON.stringify({ sub: profile.id, exp: 4102444800 }));
    localStorage.setItem("edutrack.accessToken", `header.${payload}.signature`);
    localStorage.setItem("edutrack.user", JSON.stringify(profile));
  }, user);
  const state: {
    queries: URL[];
    failMore: boolean;
    holdMore: boolean;
    pending?: Route;
  } = { queries: [], failMore: false, holdMore: false };
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/students") {
      state.queries.push(url);
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 20);
      if (offset && state.failMore) {
        state.failMore = false;
        return route.fulfill({
          status: 503,
          json: { message: "Tạm thời chưa thể tải thêm." },
        });
      }
      if (offset && state.holdMore) {
        state.pending = route;
        return;
      }
      const search = (url.searchParams.get("search") ?? "").toLowerCase();
      return route.fulfill({
        json: students
          .filter((student) => student.fullName.toLowerCase().includes(search))
          .slice(offset, offset + limit),
      });
    }
    if (url.pathname === "/api/auth/me") return route.fulfill({ json: user });
    return route.fulfill({ json: [] });
  });
  await page.goto("/students");
  await expect(
    page.getByRole("checkbox", { name: /^Chọn Học sinh/ }),
  ).toHaveCount(50);
  return state;
}

test("the directory loads 50 students at a time, retries pages and continues past 200", async ({
  page,
}) => {
  const state = await setup(page);
  const boxes = page.getByRole("checkbox", { name: /^Chọn Học sinh/ });
  const more = page.getByRole("button", {
    name: "Xem thêm học sinh",
    exact: true,
  });
  expect(state.queries[0].searchParams.get("limit")).toBe("51");
  await boxes.first().check();
  state.failMore = true;
  await more.click();
  await expect(
    page.getByText("Tạm thời chưa thể tải thêm.", { exact: true }),
  ).toBeVisible();
  await expect(more).toBeEnabled();
  await expect(boxes).toHaveCount(50);
  await expect(boxes.first()).toBeChecked();
  for (const count of [100, 150, 200, 235]) {
    await more.click();
    await expect(boxes).toHaveCount(count);
  }
  await expect(more).toHaveCount(0);
  expect(state.queries.map((url) => url.searchParams.get("offset"))).toEqual([
    "0",
    "50",
    "50",
    "100",
    "150",
    "200",
  ]);
  expect(
    state.queries.every((url) => url.searchParams.get("limit") === "51"),
  ).toBe(true);
});

test("a late previous page cannot overwrite a new directory search", async ({
  page,
}) => {
  const state = await setup(page);
  await page
    .getByRole("checkbox", { name: /^Chọn Học sinh/ })
    .first()
    .check();
  state.holdMore = true;
  await page
    .getByRole("button", { name: "Xem thêm học sinh", exact: true })
    .click();
  await expect.poll(() => Boolean(state.pending)).toBe(true);
  await page.getByPlaceholder("Tên, mã, số điện thoại...").fill("119");
  const boxes = page.getByRole("checkbox", { name: /^Chọn Học sinh/ });
  await expect(boxes).toHaveCount(1);
  await expect(
    page.getByRole("checkbox", { name: "Chọn Học sinh 119", exact: true }),
  ).not.toBeChecked();
  const response = page.waitForResponse(
    (item) => new URL(item.url()).searchParams.get("offset") === "50",
  );
  await state.pending!.fulfill({ json: students.slice(50, 101) });
  await (await response).finished();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await expect(boxes).toHaveCount(1);
  await expect(
    page.getByRole("checkbox", { name: "Chọn Học sinh 119", exact: true }),
  ).toBeVisible();
  expect(state.queries.at(-1)?.searchParams.get("offset")).toBe("0");
});
