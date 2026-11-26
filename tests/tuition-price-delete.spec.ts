import { expect, test, type Page } from "@playwright/test";

const classId = "6a9c3a55b1285e2c15bbc741";
const initial = {
  id: "6a9c3a55b1285e2c15bbc742",
  regularPrice: 100000,
  makeupPrice: 150000,
  effectiveFrom: "2026-08-31T17:00:00.000Z",
};
const incorrect = {
  id: "6a9c3a55b1285e2c15bbc743",
  regularPrice: 200000,
  makeupPrice: 250000,
  effectiveFrom: "2026-10-08T17:00:00.000Z",
};

async function setup(page: Page, failure = { active: false }) {
  let versions = [incorrect, initial];
  const writes: { method: string; path: string; body?: unknown }[] = [];
  let classroom = {
    id: classId,
    teacherId: "teacher",
    name: "Lớp kiểm thử học phí",
    imageUrl: "/logo.png",
    colorIndex: 0,
    regularPrice: incorrect.regularPrice,
    makeupPrice: incorrect.makeupPrice,
    priceEffectiveFrom: incorrect.effectiveFrom,
    studentCount: 0,
    status: "active",
    latestFixedSchedule: null,
    students: [],
  };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const user = {
      id: "teacher",
      fullName: "Giáo viên kiểm thử",
      email: "tuition@example.test",
      role: "teacher",
      isEmailVerified: true,
    };
    if (path === "/api/auth/refresh")
      return route.fulfill({ json: { accessToken: "test-token", user } });
    if (path === "/api/auth/me") return route.fulfill({ json: user });
    if (path === `/api/classes/${classId}/price-history/${incorrect.id}`) {
      writes.push({ method: request.method(), path });
      if (failure.active)
        return route.fulfill({
          status: 409,
          json: { message: "Mức học phí đã thay đổi. Vui lòng tải lại." },
        });
      versions = [initial];
      classroom = {
        ...classroom,
        regularPrice: initial.regularPrice,
        makeupPrice: initial.makeupPrice,
        priceEffectiveFrom: initial.effectiveFrom,
      };
      return route.fulfill({ json: classroom });
    }
    if (path === `/api/classes/${classId}/price-history`)
      return route.fulfill({ json: versions });
    if (path === `/api/classes/${classId}`) {
      if (request.method() === "PATCH") {
        const body = request.postDataJSON() as {
          regularPrice: number;
          makeupPrice: number;
          priceEffectiveFrom: string;
        };
        writes.push({ method: request.method(), path, body });
        classroom = { ...classroom, ...body };
        versions = [
          {
            ...incorrect,
            regularPrice: body.regularPrice,
            makeupPrice: body.makeupPrice,
          },
          initial,
        ];
      }
      return route.fulfill({ json: classroom });
    }
    if (path.endsWith("/billing/overview"))
      return route.fulfill({
        json: {
          classId,
          students: [],
          totals: { unbilledLessonCount: 0, readyToIssueCount: 0 },
        },
      });
    return route.fulfill({ json: [] });
  });
  await page.goto(`/classes/${classId}`);
  await page.getByRole("button", { name: "Học phí", exact: true }).click();
  await openHistory(page);
  return writes;
}

async function openHistory(page: Page) {
  await page
    .locator("section")
    .filter({
      has: page.getByRole("heading", {
        name: "Cập nhật giá buổi học",
        exact: true,
      }),
    })
    .getByRole("button", { name: "Lịch sử học phí", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Lịch sử học phí", exact: true }),
  ).toBeVisible();
}

for (const width of [1440, 390]) {
  test(`deletes a mistaken price and allows entering a corrected price at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const writes = await setup(page);
    const history = page.getByRole("dialog").filter({
      has: page.getByRole("heading", {
        name: "Lịch sử học phí",
        exact: true,
      }),
    });
    await expect(
      history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }),
    ).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath("price-history.png") });
    await history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }).click();
    await expect(
      page.getByRole("heading", { name: "Xác nhận xóa mức học phí" }),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("price-delete-confirmation.png"),
    });
    expect(writes).toHaveLength(0);
    const confirm = page.getByRole("dialog").last();
    await confirm.getByRole("button", { name: "Hủy", exact: true }).click();
    expect(writes).toHaveLength(0);
    await history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }).click();
    await confirm
      .getByRole("button", { name: "Xóa mức giá", exact: true })
      .click();
    await expect(history.locator("article")).toHaveCount(1);
    await expect(
      history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }),
    ).toHaveCount(0);
    expect(writes).toEqual([
      {
        method: "DELETE",
        path: `/api/classes/${classId}/price-history/${incorrect.id}`,
      },
    ]);
    expect(
      await history.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("price-deleted.png") });
    await history.getByRole("button", { name: "Đóng", exact: true }).click();
    await expect(page.getByLabel(/^Giá buổi thường/)).toHaveValue("100.000");
    await expect(page.getByLabel(/^Giá học kèm 1:1/)).toHaveValue("150.000");
    await page.screenshot({ path: testInfo.outputPath("price-settings.png") });
    await openHistory(page);
    await expect(history.locator("article")).toHaveCount(1);
    await history.getByRole("button", { name: "Đóng", exact: true }).click();
    await page.getByLabel(/^Giá buổi thường/).fill("180000");
    await page.getByLabel(/^Giá học kèm 1:1/).fill("230000");
    await page.getByLabel("Ngày áp dụng", { exact: true }).fill("2026-10-09");
    await page
      .getByRole("button", { name: "Cập nhật giá", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .last()
      .getByRole("button", { name: "Cập nhật giá", exact: true })
      .click();
    await expect.poll(() => writes.length).toBe(2);
    await expect(
      page.getByRole("heading", { name: "Xác nhận cập nhật giá" }),
    ).toBeHidden();
    expect(writes[1]).toMatchObject({
      method: "PATCH",
      body: {
        regularPrice: 180000,
        makeupPrice: 230000,
        priceEffectiveFrom: "2026-10-09",
      },
    });
    await openHistory(page);
    await expect(history.locator("article")).toHaveCount(2);
    await expect(
      history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }),
    ).toHaveCount(1);
  });
}

test("keeps the price after a failed deletion and allows retrying", async ({
  page,
}) => {
  const failure = { active: true };
  const writes = await setup(page, failure);
  const history = page.getByRole("dialog").first();
  await history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }).click();
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: "Xóa mức giá", exact: true })
    .click();
  await expect(history.getByRole("alert")).toHaveText(
    "Mức học phí đã thay đổi. Vui lòng tải lại.",
  );
  await expect(history.locator("article")).toHaveCount(2);
  failure.active = false;
  await history.getByRole("button", { name: /^Xóa mức giá áp dụng/ }).click();
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: "Xóa mức giá", exact: true })
    .click();
  await expect(history.locator("article")).toHaveCount(1);
  expect(writes).toHaveLength(2);
});
